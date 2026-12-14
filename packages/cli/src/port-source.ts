import { lstat, readFile, realpath } from 'node:fs/promises';
import { basename, extname, isAbsolute, relative, resolve, sep } from 'node:path';
import { buffer } from 'node:stream/consumers';
import {
  checkPackageSize,
  indexPath,
  isSafePackagePath,
  limits,
  type PackageFile,
} from '@sakuplay/game-lint';
import { fromBufferPromise, type Entry, type ZipFile } from 'yauzl';
import { readPackageDir } from './package-dir.js';
import { CliRefusal } from './refusal.js';

const ignored = (path: string) =>
  path.split('/').some((part) => part.startsWith('.') || part === '__MACOSX');

const deviceName = /^(?:con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³])(?:\.|$)/i;

function unportableSegment(part: string) {
  return (
    /[:*?"<>|]|[ .]$/.test(part) ||
    deviceName.test(part) ||
    Array.from(part).some((character) => character.charCodeAt(0) < 32)
  );
}

function portablePath(path: string) {
  if (!isSafePackagePath(path) || path.split('/').some(unportableSegment)) {
    throw new CliRefusal('port_invalid_path', `Cannot port the path ${JSON.stringify(path)}.`);
  }
}

function checkSize(bytes: number, files: number) {
  const problems = checkPackageSize(bytes, files);
  if (problems.length) throw CliRefusal.fromProblems(problems);
}

function zipPath(entry: Entry): { path: string; directory: boolean } {
  const directory = entry.fileName.endsWith('/');
  const path = directory ? entry.fileName.slice(0, -1) : entry.fileName;
  const type = (entry.externalFileAttributes >>> 16) & 0xf000;
  if (
    (type !== 0 && type !== (directory ? 0x4000 : 0x8000)) ||
    (entry.externalFileAttributes & 0x400) !== 0
  ) {
    throw new CliRefusal(
      'port_zip_link',
      `The ZIP entry ${JSON.stringify(path)} is not a regular file or directory.`,
    );
  }
  portablePath(path);
  return { path, directory };
}

async function entries(zip: ZipFile, files: PackageFile[], total: number): Promise<PackageFile[]> {
  const iterator = zip.eachEntry();
  async function next(bytes: number): Promise<PackageFile[]> {
    const result = await iterator.next();
    if (result.done) return files;
    const entry = result.value;
    const { path, directory } = zipPath(entry);
    if (directory || ignored(path)) return next(bytes);
    const size = bytes + entry.uncompressedSize;
    checkSize(size, files.length + 1);
    files.push({ path, bytes: await buffer(await zip.openReadStreamPromise(entry)) });
    return next(size);
  }
  return next(total);
}

async function readZip(source: string, size: number) {
  if (size > limits.packageBytes + 2 * 1024 * 1024) {
    throw new CliRefusal(
      'port_zip_too_large',
      'The ZIP exceeds the Game Package size limit plus ZIP overhead.',
    );
  }
  try {
    const zip = await fromBufferPromise(await readFile(source), {
      strictFileNames: true,
      validateEntrySizes: true,
    });
    if (zip.entryCount > 2_000)
      throw new CliRefusal('port_zip_too_many_entries', 'The ZIP contains more than 2000 entries.');
    return await entries(zip, [], 0);
  } catch (error) {
    if (error instanceof CliRefusal) throw error;
    throw new CliRefusal(
      'port_invalid_zip',
      error instanceof Error ? error.message : 'Cannot read this ZIP.',
    );
  }
}

export function validateFiles(files: readonly PackageFile[]) {
  const paths = new Map<string, { path: string; kind: 'file' | 'directory' }>();
  for (const { path } of files) {
    portablePath(path);
    const parts = path.split('/');
    for (const [index] of parts.entries()) {
      const name = parts.slice(0, index + 1).join('/');
      const key = name.normalize('NFC').toLowerCase();
      const kind = index === parts.length - 1 ? 'file' : 'directory';
      const prior = paths.get(key);
      if (prior && (prior.path !== name || prior.kind !== kind || kind === 'file')) {
        throw new CliRefusal(
          'port_path_conflict',
          `Conflicting paths: ${JSON.stringify(prior.path)} and ${JSON.stringify(name)}.`,
        );
      }
      paths.set(key, { path: name, kind });
    }
  }
}

export async function readPortSource(src: string, out: string) {
  const source = resolve(src);
  const info = await lstat(source).catch(() => undefined);
  if (info?.isDirectory()) {
    const subpath = relative(await realpath(source), out);
    if (subpath === '' || (!isAbsolute(subpath) && subpath.split(sep)[0] !== '..')) {
      throw new CliRefusal(
        'port_output_in_source',
        'Choose an output directory outside the source directory.',
      );
    }
    const files = (await readPackageDir(source)).filter(({ path }) => !ignored(path));
    validateFiles(files);
    return files;
  }
  const extension = extname(source).toLowerCase();
  if (info?.isFile() && extension === '.zip') {
    const files = await readZip(source, info.size);
    validateFiles(files);
    return files;
  }
  if (info?.isFile() && /\.html?$/.test(extension)) {
    checkSize(info.size, 1);
    return [{ path: basename(source), bytes: await readFile(source) }];
  }
  throw new CliRefusal(
    'port_invalid_source',
    'Provide a regular directory, .zip archive or .html file.',
  );
}

export function findEntry(files: PackageFile[]) {
  const first = files[0]?.path.split('/')[0];
  const wrapper =
    first && files.every(({ path }) => path.startsWith(first + '/')) ? first : undefined;
  const flat = wrapper
    ? files.map(({ path, bytes }) => ({ path: path.slice(wrapper.length + 1), bytes }))
    : files;
  const index = flat.find(({ path }) => path === indexPath);
  if (index) return { files: flat, entry: index };
  const pages = flat.filter(({ path }) => !path.includes('/') && /\.html?$/i.test(path));
  if (pages.length === 1 && pages[0]) return { files: flat, entry: pages[0] };
  throw new CliRefusal(
    'port_entry_missing',
    'Provide index.html or a single HTML entry point at the source root.',
  );
}
