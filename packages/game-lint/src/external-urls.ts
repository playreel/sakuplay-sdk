import { blankMarkupComments, blankScriptComments, blankStyleComments } from './comments.js';
import type { Problem } from './problem.js';
import { problem } from './problem.js';
import { extensionOf, lineAt } from './source-text.js';

interface Rule {
  what: string;
  pattern: RegExp;
}

const absolute = String.raw`(?:https?:|wss?:)?\/\/`;
const quotedUrl = String.raw`(?<q>['"\x60])(?<url>${absolute}[^'"\x60\s]*)\k<q>`;

function rule(what: string, source: string): Rule {
  return { what, pattern: new RegExp(source, 'gi') };
}

const scriptRules: readonly Rule[] = [
  rule('dynamic import()', String.raw`\bimport\s*\(\s*${quotedUrl}`),
  rule('import', String.raw`\b(?:import|from)\s*${quotedUrl}`),
  rule(
    'network call',
    String.raw`\b(?:fetch|importScripts|sendBeacon|EventSource|WebSocket|Worker|SharedWorker)\s*\(\s*${quotedUrl}`,
  ),
  rule(
    'XMLHttpRequest or window.open',
    String.raw`\.open\s*\(\s*(?:['"\x60][A-Za-z]+['"\x60]\s*,\s*)?${quotedUrl}`,
  ),
  rule('src or href assignment', String.raw`\.(?:src|href)\s*=\s*${quotedUrl}`),
  rule(
    'setAttribute',
    String.raw`\bsetAttribute\s*\(\s*['"](?:src|href|srcset|action|poster)['"]\s*,\s*${quotedUrl}`,
  ),
  rule('navigation', String.raw`\blocation(?:\.href)?\s*=(?!=)\s*${quotedUrl}`),
  rule('navigation', String.raw`\blocation\.(?:assign|replace)\s*\(\s*${quotedUrl}`),
];

const styleRules: readonly Rule[] = [
  rule('CSS url()', String.raw`\burl\(\s*['"]?(?<url>${absolute}[^'")\s]*)`),
  rule('CSS @import', String.raw`@import\s+['"](?<url>${absolute}[^'"\s]*)`),
];

const tagPattern = /<(?<tag>[a-zA-Z][\w-]*)\b(?<attrs>[^>]*)>/g;
const attributePattern = new RegExp(
  String.raw`\b(?<name>src|href|action|formaction|data|poster|srcset|background)\s*=\s*['"]?\s*(?<url>${absolute}[^'"\s>]*)`,
  'gi',
);

interface Finding {
  index: number;
  url: string;
  what: string;
}

function scan(text: string, rules: readonly Rule[]): Finding[] {
  return rules.flatMap(({ what, pattern }) =>
    Array.from(text.matchAll(pattern), (match) => ({
      index: match.index,
      url: match.groups?.url ?? '',
      what,
    })),
  );
}

const refreshPattern = /\bhttp-equiv\s*=\s*['"]?\s*refresh\b/i;
const refreshUrlPattern = new RegExp(
  String.raw`\bcontent\s*=\s*['"]?[^'">]*?\burl\s*=\s*['"]?\s*(?<url>${absolute}[^'"\s>;]*)`,
  'i',
);

function refreshTarget(attrs: string, offset: number): Finding[] {
  if (!refreshPattern.test(attrs)) return [];
  const match = refreshUrlPattern.exec(attrs);
  if (!match) return [];
  return [{ index: offset + match.index, url: match.groups?.url ?? '', what: '<meta refresh>' }];
}

function scanMarkup(text: string): Finding[] {
  return Array.from(text.matchAll(tagPattern)).flatMap((tag) => {
    const name = tag.groups?.tag?.toLowerCase() ?? '';
    if (name === 'a') return [];
    const attrs = tag.groups?.attrs ?? '';
    const offset = tag.index + tag[0].indexOf(attrs);
    if (name === 'meta') return refreshTarget(attrs, offset);
    return Array.from(attrs.matchAll(attributePattern), (match) => ({
      index: offset + match.index,
      url: match.groups?.url ?? '',
      what: `<${name} ${match.groups?.name ?? ''}>`,
    }));
  });
}

function findingsFor(path: string, source: string): Finding[] {
  const extension = extensionOf(path);
  if (['html', 'htm', 'svg'].includes(extension)) {
    const text = blankMarkupComments(source);
    return [...scanMarkup(text), ...scan(text, scriptRules), ...scan(text, styleRules)];
  }
  if (['js', 'mjs', 'cjs'].includes(extension)) {
    return scan(blankScriptComments(source), scriptRules);
  }
  if (extension === 'css') return scan(blankStyleComments(source), styleRules);
  return [];
}

export function scansForExternalUrls(path: string): boolean {
  return ['html', 'htm', 'svg', 'js', 'mjs', 'cjs', 'css'].includes(extensionOf(path));
}

export function findExternalUrls(path: string, text: string): Problem[] {
  const seen = new Set<string>();
  return findingsFor(path, text)
    .toSorted((a, b) => a.index - b.index)
    .flatMap(({ index, url, what }) => {
      const line = lineAt(text, index);
      const key = `${line} ${url}`;
      if (seen.has(key)) return [];
      seen.add(key);
      return [
        problem(
          'external_url',
          `${path}:${line} loads ${url} (${what}). Games have no network access; bundle the file into the Game Package and load it by a relative path.`,
          { path, line },
        ),
      ];
    });
}
