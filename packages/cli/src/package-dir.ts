import { readdir, readFile, stat } from 'node:fs/promises';
import { join, relative, sep } from 'node:path';
import type { PackageFile } from '@sakuplay/game-lint';
import { checkPackageSize } from '@sakuplay/game-lint';
import { CliRefusal } from './refusal.js';

function isHidden(path: string): boolean {
  return path.split('/').some((segment) => segment.startsWith('.'));
}

async function entriesOf(dir: string) {
  try {
    return await readdir(dir, { recursive: true, withFileTypes: true });
  } catch (error) {
    throw new CliRefusal(
      'package_dir_unreadable',
      `Cannot read the Game directory ${dir}: ${(error as Error).message}`,
    );
  }
}

async function listFiles(dir: string): Promise<string[]> {
  const entries = (await entriesOf(dir)).map((entry) => ({
    entry,
    path: relative(dir, join(entry.parentPath, entry.name)).split(sep).join('/'),
  }));
  const visible = entries.filter(({ path }) => !isHidden(path));
  const links = visible.filter(({ entry }) => entry.isSymbolicLink()).map(({ path }) => path);
  if (links.length > 0) {
    throw CliRefusal.fromProblems(
      links.map((path) => ({
        code: 'package_symlink',
        message: `${path} is a symbolic link; copy the file into the Game directory instead.`,
        path,
      })),
    );
  }
  return visible
    .filter(({ entry }) => entry.isFile())
    .map(({ path }) => path)
    .toSorted();
}

export async function readPackageDir(dir: string): Promise<PackageFile[]> {
  const paths = await listFiles(dir);
  const sizes = await Promise.all(paths.map(async (path) => (await stat(join(dir, path))).size));
  const oversize = checkPackageSize(
    sizes.reduce((sum, size) => sum + size, 0),
    paths.length,
  );
  if (oversize.length > 0) throw CliRefusal.fromProblems(oversize);
  return Promise.all(
    paths.map(async (path) => ({ path, bytes: new Uint8Array(await readFile(join(dir, path))) })),
  );
}
