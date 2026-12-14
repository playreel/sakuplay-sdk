import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { extname, join } from 'node:path';
import { parse } from '@babel/parser';
import { findDevDependencyImports, isRuntimeSource, packageRoot } from './dependency-policy.mjs';
import { findReactEffects } from './react-effect-policy.mjs';

export const maxLines = 1000;

const scriptExtensions = new Set(['.js', '.jsx', '.ts', '.tsx', '.mjs', '.cjs', '.mts', '.cts']);
const sizedExtensions = new Set([...scriptExtensions, '.css', '.rs']);
const skippedPrefixes = ['.agents/', '.claude/', '.humanlayer/', 'docs/'];
const skippedSegments = ['/generated/', '/node_modules/', '/dist/'];

export function isPolicySource(path) {
  const normalized = path.replaceAll('\\', '/');
  if (!sizedExtensions.has(extname(normalized))) return false;
  if (skippedPrefixes.some((prefix) => normalized.startsWith(prefix))) return false;
  if (skippedSegments.some((segment) => `/${normalized}`.includes(segment))) return false;
  return !normalized.endsWith('.d.ts') && !normalized.endsWith('.min.js');
}

function position(source, offset) {
  const lines = source.slice(0, offset).split('\n');
  return { line: lines.length, column: lines.at(-1).length + 1 };
}

function issue(path, source, kind, offset, token) {
  return { path, kind, ...position(source, offset), token: token.replace(/\r\n/g, '\n') };
}

function isException(path, item) {
  if (item.kind !== 'comment' || item.line !== 1) return false;
  if (item.token === '#!/usr/bin/env node' && path.startsWith('scripts/')) return true;
  return /^\/\/ @vitest-environment \w+$/.test(item.token) && /\.test\.[cm]?[jt]sx?$/.test(path);
}

function scanScript(path, source, manifestFor) {
  const parsed = parse(source, {
    sourceType: 'unambiguous',
    plugins: /\.[cm]?ts$/.test(path) ? ['typescript'] : ['typescript', 'jsx'],
    allowReturnOutsideFunction: true,
    errorRecovery: true,
  });
  const found = parsed.comments.map((comment) =>
    issue(path, source, 'comment', comment.start, source.slice(comment.start, comment.end)),
  );
  for (const call of findReactEffects(parsed)) {
    found.push(issue(path, source, 'useEffect', call.start, source.slice(call.start, call.end)));
  }
  if (isRuntimeSource(path)) {
    for (const item of findDevDependencyImports(parsed, manifestFor(packageRoot(path)))) {
      found.push(
        issue(
          path,
          source,
          'dev-dependency-import',
          item.start,
          source.slice(item.start, item.end),
        ),
      );
    }
  }
  if (source.startsWith('#!')) {
    found.push(issue(path, source, 'comment', 0, source.split('\n', 1)[0].replace(/\r$/, '')));
  }
  return found;
}

export function scanSource(path, source, manifestFor = () => undefined) {
  const normalized = path.replaceAll('\\', '/');
  if (!isPolicySource(normalized)) return [];
  const found = scriptExtensions.has(extname(normalized))
    ? scanScript(normalized, source, manifestFor)
    : [];
  const lineCount = source.split('\n').length - (source.endsWith('\n') ? 1 : 0);
  if (lineCount > maxLines) {
    found.push({
      path: normalized,
      kind: 'max-lines',
      line: lineCount,
      column: 1,
      token: `${lineCount} lines > ${maxLines}`,
    });
  }
  return found
    .filter((item) => !isException(normalized, item))
    .toSorted((a, b) => a.line - b.line || a.column - b.column);
}

function manifestReader(root) {
  const manifests = new Map();
  return (packageDir) => {
    if (!manifests.has(packageDir)) {
      const file = join(root, packageDir, 'package.json');
      manifests.set(
        packageDir,
        existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : undefined,
      );
    }
    return manifests.get(packageDir);
  };
}

export function scanRepository(root) {
  const manifestFor = manifestReader(root);
  return execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', '-z'], {
    cwd: root,
  })
    .toString('utf8')
    .split('\0')
    .filter(isPolicySource)
    .flatMap((path) => scanSource(path, readFileSync(join(root, path), 'utf8'), manifestFor));
}
