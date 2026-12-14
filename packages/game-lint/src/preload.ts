import type { PackageFile } from './package.js';
import { isSafePackagePath } from './path-safety.js';

export const preloadDirectory = '__sakuplay';
export const fileListPath = preloadDirectory + '/files.json';
export const loaderPath = preloadDirectory + '/load';
export const predownloadPath = preloadDirectory + '/predownload';

export function isPreloadPattern(pattern: string): boolean {
  return (
    isSafePackagePath(pattern) &&
    !/[?[\]{}]/.test(pattern) &&
    pattern.split('/').every((part) => part === '**' || !part.includes('**'))
  );
}

export function matchesPreload(pattern: string, path: string): boolean {
  if (!pattern.includes('*')) return pattern === path;
  const segments = path.split('/');
  let positions = [0];
  for (const part of pattern.split('/')) {
    if (part === '**') {
      const start = positions[0];
      if (start === undefined) return false;
      positions = Array.from({ length: segments.length - start + 1 }, (_, i) => start + i);
    } else {
      positions = positions
        .filter((index) => {
          const segment = segments[index];
          return segment !== undefined && matchesSegment(part, segment);
        })
        .map((index) => index + 1);
    }
  }
  return positions.includes(segments.length);
}

function matchesSegment(pattern: string, segment: string): boolean {
  if (!pattern.includes('*')) return pattern === segment;
  const [prefix = '', ...parts] = pattern.split('*');
  const suffix = parts.pop() ?? '';
  if (!segment.startsWith(prefix) || !segment.endsWith(suffix)) return false;
  const end = segment.length - suffix.length;
  let offset = prefix.length;
  for (const part of parts) {
    const found = segment.indexOf(part, offset);
    if (found < 0) return false;
    offset = found + part.length;
  }
  return offset <= end;
}

export function packageFileList(files: readonly PackageFile[], preload?: readonly string[]) {
  return {
    files: files.map(({ path, bytes }) => ({ path, size: bytes.byteLength })),
    preload:
      preload &&
      files
        .filter(({ path }) => preload.some((pattern) => matchesPreload(pattern, path)))
        .map(({ path }) => path),
  };
}
