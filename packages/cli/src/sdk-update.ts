import { randomUUID } from 'node:crypto';
import { lstat, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { indexPath, manifestPath } from '@sakuplay/game-lint';
import sdk from '@sakuplay/game-sdk/package.json' with { type: 'json' };
import { CliRefusal } from './refusal.js';

declare const BUNDLED_SDK_SCRIPT: string;

export const sdkAssetPath = 'generated/sakuplay-sdk.js';

export async function readSdkScript(): Promise<string> {
  if (typeof BUNDLED_SDK_SCRIPT === 'string') return BUNDLED_SDK_SCRIPT;
  return readFile(new URL(import.meta.resolve('@sakuplay/game-sdk/global')), 'utf8');
}

async function entryInfo(path: string) {
  try {
    return await lstat(path);
  } catch (error) {
    if (
      error instanceof Error &&
      'code' in error &&
      (error.code === 'ENOENT' || error.code === 'ENOTDIR')
    ) {
      return undefined;
    }
    throw error;
  }
}

export async function updateSdk(dir: string) {
  const root = resolve(dir);
  const requiredFiles = await Promise.all(
    [indexPath, manifestPath].map(async (name) => ({
      name,
      info: await entryInfo(join(root, name)),
    })),
  );
  const missingFile = requiredFiles.find(({ info }) => !info?.isFile());
  if (missingFile) {
    throw new CliRefusal(
      'sdk_update_invalid_package',
      `The Game Package needs ${missingFile.name} at its root.`,
    );
  }

  const generated = join(root, 'generated');
  const path = join(root, sdkAssetPath);
  const generatedEntry = await entryInfo(generated);
  if (generatedEntry && !generatedEntry.isDirectory()) {
    throw new CliRefusal('sdk_update_invalid_path', 'Use a regular directory for generated/.');
  }
  await mkdir(generated, { recursive: true });
  const current = await entryInfo(path);
  if (current && !current.isFile()) {
    throw new CliRefusal(
      'sdk_update_invalid_path',
      'Use a regular file for generated/sakuplay-sdk.js.',
    );
  }

  const sdkScript = await readSdkScript();
  const temporary = join(generated, `.sdk-${randomUUID()}.tmp`);
  try {
    await writeFile(temporary, sdkScript, { flag: 'wx' });
    await rename(temporary, path);
  } finally {
    await rm(temporary, { force: true });
  }
  return { path, sdkVersion: sdk.version };
}
