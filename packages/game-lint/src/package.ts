import { findCspErrors } from './csp-markup.js';
import { findCspWarnings } from './csp-scripts.js';
import { findExternalUrls, scansForExternalUrls } from './external-urls.js';
import { formatBytes, limits } from './limits.js';
import type { Manifest } from './manifest.js';
import { manifestPath, parseManifest } from './manifest.js';
import { isSafePackagePath } from './path-safety.js';
import { findMissingScripts } from './missing-scripts.js';
import { matchesPreload, preloadDirectory } from './preload.js';
import type { Problem } from './problem.js';
import { problem } from './problem.js';
import { findStaleSdk } from './sdk-stamp.js';
import { warnBlockingStartup } from './blocking-startup.js';

export interface PackageFile {
  path: string;
  bytes: Uint8Array;
}

export const indexPath = 'index.html';

export type PackageReview =
  | { ok: true; manifest: Manifest; files: PackageFile[]; warnings: Problem[] }
  | { ok: false; problems: Problem[]; warnings: Problem[] };

export function checkPackageSize(bytes: number, files: number): Problem[] {
  const found: Problem[] = [];
  if (bytes > limits.packageBytes) {
    found.push(
      problem(
        'package_too_large',
        `The Game Package is ${formatBytes(bytes)}; the limit is ${formatBytes(limits.packageBytes)}.`,
      ),
    );
  }
  if (files > limits.packageFiles) {
    found.push(
      problem(
        'package_too_many_files',
        `The Game Package has ${files} files; the limit is ${limits.packageFiles}.`,
      ),
    );
  }
  return found;
}

const decoder = new TextDecoder();

function manifestOf(files: readonly PackageFile[]) {
  const file = files.find((candidate) => candidate.path === manifestPath);
  if (!file) {
    return {
      ok: false as const,
      problems: [
        problem('manifest_missing', `The Game Package needs ${manifestPath} at its root.`),
      ],
    };
  }
  return parseManifest(decoder.decode(file.bytes));
}

export function reviewPackage(files: readonly PackageFile[]): PackageReview {
  const total = files.reduce((sum, file) => sum + file.bytes.byteLength, 0);
  const problems = checkPackageSize(total, files.length);
  for (const file of files) {
    if (!isSafePackagePath(file.path) || file.path.split('/')[0] === preloadDirectory) {
      problems.push(
        problem('package_invalid_path', `The path ${JSON.stringify(file.path)} is not allowed.`, {
          path: file.path,
        }),
      );
    }
  }
  if (!files.some((file) => file.path === indexPath)) {
    problems.push(
      problem('index_html_missing', `The Game Package needs ${indexPath} at its root.`),
    );
  }
  problems.push(...findMissingScripts(files, indexPath));
  const manifest = manifestOf(files);
  if (!manifest.ok) problems.push(...manifest.problems);
  if (manifest.ok) {
    for (const pattern of manifest.manifest.preload ?? []) {
      if (!files.some(({ path }) => matchesPreload(pattern, path))) {
        problems.push(
          problem('manifest_invalid', 'preload pattern matches no files: ' + pattern, {
            path: manifestPath,
          }),
        );
      }
    }
  }
  const startup = warnBlockingStartup(files, indexPath);
  const warnings: Problem[] = startup ? [startup] : [];
  for (const file of files) {
    if (!scansForExternalUrls(file.path)) continue;
    const text = decoder.decode(file.bytes);
    problems.push(...findExternalUrls(file.path, text), ...findCspErrors(file.path, text));
    warnings.push(...findCspWarnings(file.path, text), ...findStaleSdk(file.path, text));
  }
  if (problems.length > 0 || !manifest.ok) return { ok: false, problems, warnings };
  return { ok: true, manifest: manifest.manifest, files: [...files], warnings };
}
