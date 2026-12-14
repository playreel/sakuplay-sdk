import { blankScriptComments } from './comments.js';
import { blockingScripts } from './csp-markup.js';
import { formatBytes } from './limits.js';
import type { PackageFile } from './package.js';
import { problem } from './problem.js';
import { lineAt } from './source-text.js';

const threshold = 300 * 1024;
const decoder = new TextDecoder();
const encoder = new TextEncoder();
const origin = 'https://game.invalid';
const prefix = '/package/';
const ready = /\b(?:sakuplay|sdk)\s*(?:\?\.|\.)\s*ready\s*\(/;

export function hasSdkReady(source: string): boolean {
  return ready.test(blankScriptComments(source));
}

function scriptPath(src: string) {
  if (!src || src.startsWith('/')) return undefined;
  const url = URL.parse(src, origin + prefix);
  if (url?.origin !== origin || !url.pathname.startsWith(prefix)) return undefined;
  try {
    return decodeURIComponent(url.pathname.slice(prefix.length));
  } catch {
    return undefined;
  }
}

export function warnBlockingStartup(files: readonly PackageFile[], entryPath: string) {
  const byPath = new Map(files.map(({ path, bytes }) => [path, bytes]));
  const entry = byPath.get(entryPath);
  if (!entry) return undefined;
  const html = decoder.decode(entry);
  let total = 0;
  let line = 1;
  for (const { src, body, index } of blockingScripts(html)) {
    const path = src === undefined ? undefined : scriptPath(src);
    const bytes = src === undefined ? encoder.encode(body) : path ? byPath.get(path) : undefined;
    if (!bytes?.length) continue;
    if (total <= threshold) line = lineAt(html, index);
    total += bytes.byteLength;
    if (hasSdkReady(decoder.decode(bytes))) break;
  }
  if (total <= threshold) return undefined;
  return problem(
    'large_blocking_scripts',
    `${entryPath} loads ${formatBytes(total)} of synchronous scripts before a recognizable ready() call (over ${formatBytes(threshold)}). Move nonessential code after ready(), or defer it if execution order allows.`,
    { path: entryPath, line },
  );
}
