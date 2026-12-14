import sdk from '@sakuplay/game-sdk/package.json' with { type: 'json' };
import type { Problem } from './problem.js';
import { problem } from './problem.js';
import { isScript } from './source-text.js';

const stamp = /@sakuplay\/game-sdk v(?<version>\d+\.\d+\.\d+)/;
const sdkVersion = sdk.version;
const globalExport = /\bsakuplay\s*:\s*[\w$]+\s*,\s*SakuPlayError\s*:/;
const update =
  'Run sakuplay games sdk update <dir> to replace generated/sakuplay-sdk.js with the CLI’s SDK build, or update the SDK dependency and rebuild if you bundle it.';

function parts(version: string): number[] {
  return version.split('.').map(Number);
}

function isOlder(found: string, current: string): boolean {
  const [a, b] = [parts(found), parts(current)];
  for (let i = 0; i < 3; i += 1) {
    const difference = (a[i] ?? 0) - (b[i] ?? 0);
    if (difference !== 0) return difference < 0;
  }
  return false;
}

function isSdkBuild(path: string, text: string): boolean {
  const name = path.slice(path.lastIndexOf('/') + 1).toLowerCase();
  return name === 'sakuplay-sdk.js' || globalExport.test(text);
}

export function findStaleSdk(path: string, text: string): Problem[] {
  if (!isScript(path) || !isSdkBuild(path, text)) return [];
  const found = stamp.exec(text)?.groups?.version;
  if (found && !isOlder(found, sdkVersion)) return [];
  const what = found
    ? `is SakuPlay SDK ${found}; this lint ships SDK ${sdkVersion}`
    : `is a SakuPlay SDK script build without a version stamp (older than SDK ${sdkVersion})`;
  return [problem('stale_sdk', `${path} ${what}. ${update}`, { path, line: 1 })];
}
