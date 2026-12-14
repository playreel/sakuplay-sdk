import { Unzip, UnzipInflate, zipSync } from 'fflate';
import type { UnzipFile } from 'fflate';
import { limits } from './limits.js';
import type { PackageFile, PackageReview } from './package.js';
import { checkPackageSize, reviewPackage } from './package.js';
import type { Problem } from './problem.js';
import { problem } from './problem.js';

const fixedTime = new Date('2000-01-01T00:00:00Z');
const feedBytes = 4096;

export function zipPackage(files: readonly PackageFile[]): Uint8Array<ArrayBuffer> {
  const zip = zipSync(Object.fromEntries(files.map((file) => [file.path, file.bytes])), {
    level: 6,
    mtime: fixedTime,
  });
  return new Uint8Array(zip.buffer as ArrayBuffer, zip.byteOffset, zip.byteLength);
}

function concat(chunks: readonly Uint8Array[]): Uint8Array {
  const out = new Uint8Array(chunks.reduce((sum, chunk) => sum + chunk.byteLength, 0));
  let at = 0;
  for (const chunk of chunks) {
    out.set(chunk, at);
    at += chunk.byteLength;
  }
  return out;
}

type Inflated = { ok: true; files: PackageFile[] } | { ok: false; problems: Problem[] };

const invalidZip: Inflated = {
  ok: false,
  problems: [problem('package_invalid_zip', 'The uploaded Game Package is not a readable zip.')],
};

export function inflatePackage(zip: Uint8Array): Inflated {
  const files: PackageFile[] = [];
  const open: UnzipFile[] = [];
  const state = { total: 0, count: 0, failed: false, oversize: [] as Problem[] };

  const unzip = new Unzip((file) => {
    if (file.name.endsWith('/') || state.oversize.length > 0) return;
    state.count += 1;
    if (state.count > limits.packageFiles) {
      state.oversize = checkPackageSize(0, state.count);
      return;
    }
    const chunks: Uint8Array[] = [];
    open.push(file);
    file.ondata = (error, chunk, final) => {
      if (error) {
        state.failed = true;
        return;
      }
      state.total += chunk.byteLength;
      if (state.total > limits.packageBytes) {
        state.oversize = checkPackageSize(state.total, 0);
        for (const each of open) each.terminate();
        return;
      }
      chunks.push(chunk);
      if (final) files.push({ path: file.name, bytes: concat(chunks) });
    };
    file.start();
  });
  unzip.register(UnzipInflate);

  try {
    for (
      let at = 0;
      at < zip.byteLength && state.oversize.length === 0 && !state.failed;
      at += feedBytes
    ) {
      unzip.push(zip.subarray(at, at + feedBytes), at + feedBytes >= zip.byteLength);
    }
  } catch {
    return invalidZip;
  }
  if (state.oversize.length > 0) return { ok: false, problems: state.oversize };
  if (state.failed || state.count === 0 || files.length !== state.count) return invalidZip;
  return { ok: true, files };
}

export function reviewPackageZip(zip: Uint8Array): PackageReview {
  if (zip.byteLength > limits.packageBytes) {
    return { ok: false, problems: checkPackageSize(zip.byteLength, 0), warnings: [] };
  }
  const inflated = inflatePackage(zip);
  if (!inflated.ok) return { ...inflated, warnings: [] };
  return reviewPackage(inflated.files);
}
