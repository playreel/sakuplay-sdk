import { linkedScripts } from './csp-markup.js';
import type { PackageFile } from './package.js';
import { preloadDirectory } from './preload.js';
import type { Problem } from './problem.js';
import { problem } from './problem.js';
import { lineAt } from './source-text.js';

const origin = 'https://game.invalid';
const decoder = new TextDecoder();

function packagePath(src: string): string | undefined {
  const url = URL.parse(src, `${origin}/`);
  if (url?.origin !== origin) return undefined;
  try {
    return decodeURIComponent(url.pathname.slice(1));
  } catch {
    return undefined;
  }
}

export function findMissingScripts(files: readonly PackageFile[], entryPath: string): Problem[] {
  const entry = files.find((file) => file.path === entryPath);
  if (!entry) return [];
  const html = decoder.decode(entry.bytes);
  if (/<base\b/i.test(html)) return [];
  const paths = new Set(files.map((file) => file.path));
  return linkedScripts(html).flatMap(({ src, index }) => {
    const path = packagePath(src);
    if (path === undefined || path.startsWith(`${preloadDirectory}/`) || paths.has(path)) return [];
    const line = lineAt(html, index);
    return [
      problem(
        'script_missing',
        `${entryPath}:${line} loads ${JSON.stringify(src)}, which is not in the Game Package. Add the file or fix the path (names are case-sensitive).`,
        { path: entryPath, line },
      ),
    ];
  });
}
