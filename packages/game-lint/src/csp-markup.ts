import { blank, blankMarkupComments, blankStyleComments } from './comments.js';
import type { Problem, ProblemCode } from './problem.js';
import { problem } from './problem.js';
import { isMarkup, isStyle, lineAt } from './source-text.js';

export interface Finding {
  code: ProblemCode;
  index: number;
  says: string;
  advice: string;
}

interface Attribute {
  name: string;
  value: string;
  index: number;
}

export interface Block {
  index: number;
  attrs: string;
  body: string;
  bodyIndex: number;
}

const attributeText = String.raw`(?:"[^"]*"|'[^']*'|[^"'<>])*`;
const scriptBlock = new RegExp(
  String.raw`(<script\b)(${attributeText}>)([\s\S]*?)(<\/script\s*>)`,
  'gi',
);
const styleBlock = new RegExp(
  String.raw`(<style\b)(${attributeText}>)([\s\S]*?)(<\/style\s*>)`,
  'gi',
);
const tagPattern = new RegExp(String.raw`<(?<tag>[a-zA-Z][\w-]*)(?<attrs>${attributeText})>`, 'g');
const attributePattern =
  /(?<name>[^\s"'>/=]+)(?:\s*=\s*(?:"(?<double>[^"]*)"|'(?<single>[^']*)'|(?<bare>[^\s"'=<>`]+)))?/g;
const executableType = /^(?:module|importmap|(?:text|application)\/(?:x-)?(?:java|ecma)script)$/i;
const classicType = /^(?:text|application)\/(?:x-)?(?:java|ecma)script(?:\s*;.*)?$/i;
const urlAttributes = new Set([
  'src',
  'href',
  'srcset',
  'poster',
  'data',
  'action',
  'formaction',
  'background',
  'xlink:href',
]);
const cssUrl = /\burl\(\s*['"]?\s*(?<scheme>data|blob):/gi;
const markupUrl = /(?:^|,)\s*(?<scheme>data|blob):/i;

const inlineScriptAdvice =
  "The Game CSP (script-src 'self') blocks inline code; move it into a .js file in the Game Package and load it with <script src>.";
const styleBlockAdvice =
  'The Game CSP (style-src \'self\') blocks inline styles; move them into a .css file and load it with <link rel="stylesheet" href>.';
const styleAttributeAdvice =
  'The Game CSP blocks inline styles; use a class from a .css file, or set element.style from a .js file.';
const handlerAdvice =
  'The Game CSP blocks inline event handlers; attach the handler with addEventListener in a .js file.';

export function urlAdvice(scheme: string): string {
  return `The Game CSP (default-src 'self') blocks ${scheme}: URLs; save the file in the Game Package and load it by a relative path.`;
}

function blocks(text: string, pattern: RegExp): Block[] {
  return Array.from(text.matchAll(pattern), (match) => {
    const [, open = '', rest = '', body = ''] = match;
    return {
      index: match.index,
      attrs: rest.slice(0, -1),
      body,
      bodyIndex: match.index + open.length + rest.length,
    };
  });
}

function blankBodies(text: string, pattern: RegExp): string {
  return text.replace(
    pattern,
    (_, open: string, rest: string, body: string, close: string) =>
      open + rest + blank(body) + close,
  );
}

function attributes(attrs: string, offset: number): Attribute[] {
  return Array.from(attrs.matchAll(attributePattern), (match) => ({
    name: (match.groups?.name ?? '').toLowerCase(),
    value: match.groups?.double ?? match.groups?.single ?? match.groups?.bare ?? '',
    index: offset + match.index,
  }));
}

function isInlineScript({ attrs, body }: Block): boolean {
  const parsed = attributes(attrs, 0);
  if (parsed.some(({ name }) => name === 'src')) return false;
  const type = parsed.find(({ name }) => name === 'type')?.value.trim() ?? '';
  return (type === '' || executableType.test(type)) && body.trim() !== '';
}

export function inlineScriptBodies(path: string, source: string): Block[] {
  if (!isMarkup(path)) return [];
  return blocks(blankMarkupComments(source), scriptBlock).filter(isInlineScript);
}

export function linkedScripts(source: string): { src: string; index: number }[] {
  return blocks(blankMarkupComments(source), scriptBlock).flatMap(({ attrs, index }) => {
    const parsed = attributes(attrs, 0);
    const src = parsed.find(({ name }) => name === 'src')?.value.trim();
    const type = parsed.find(({ name }) => name === 'type')?.value.trim() ?? '';
    return src && (type === '' || executableType.test(type)) ? [{ src, index }] : [];
  });
}

export function blockingScripts(source: string) {
  return blocks(blankMarkupComments(source), scriptBlock).flatMap(({ attrs, body, index }) => {
    const parsed = attributes(attrs, 0);
    const src = parsed.find(({ name }) => name === 'src')?.value.trim();
    const type = parsed.find(({ name }) => name === 'type')?.value.trim();
    if (type && !classicType.test(type)) return [];
    if (parsed.some(({ name }) => name === 'nomodule')) return [];
    if (src !== undefined && parsed.some(({ name }) => name === 'async' || name === 'defer')) {
      return [];
    }
    return [{ src, body, index }];
  });
}

function cssUrls(text: string, offset: number, what: string): Finding[] {
  return Array.from(text.matchAll(cssUrl), (match) => {
    const scheme = (match.groups?.scheme ?? '').toLowerCase();
    return {
      code: scheme === 'blob' ? 'blob_url' : 'data_url',
      index: offset + match.index,
      says: `loads a ${scheme}: URL (${what})`,
      advice: urlAdvice(scheme),
    };
  });
}

function attributeFindings(tag: string, attribute: Attribute): Finding[] {
  const { name, value, index } = attribute;
  if (name === 'style') {
    return [
      {
        code: 'inline_style',
        index,
        says: `has a style attribute on <${tag}>`,
        advice: styleAttributeAdvice,
      },
      ...cssUrls(value, index, 'CSS url() in a style attribute'),
    ];
  }
  if (/^on[a-z]+$/.test(name)) {
    return [
      {
        code: 'inline_style',
        index,
        says: `has an ${name} handler attribute on <${tag}>`,
        advice: handlerAdvice,
      },
    ];
  }
  const scheme = urlAttributes.has(name) && tag !== 'a' && markupUrl.exec(value)?.groups?.scheme;
  if (!scheme) return [];
  const lower = scheme.toLowerCase();
  return [
    {
      code: lower === 'blob' ? 'blob_url' : 'data_url',
      index,
      says: `loads a ${lower}: URL (<${tag} ${name}>)`,
      advice: urlAdvice(lower),
    },
  ];
}

function markupFindings(source: string): Finding[] {
  const text = blankMarkupComments(source);
  const scripts: Finding[] = blocks(text, scriptBlock)
    .filter(isInlineScript)
    .map(({ index }) => ({
      code: 'inline_script',
      index,
      says: 'has an inline <script>',
      advice: inlineScriptAdvice,
    }));
  const withoutScripts = blankBodies(text, scriptBlock);
  const styles = blocks(withoutScripts, styleBlock).flatMap(({ index, body, bodyIndex }) => {
    if (body.trim() === '') return [];
    const block: Finding = {
      code: 'inline_style',
      index,
      says: 'has a <style> block',
      advice: styleBlockAdvice,
    };
    return [block].concat(cssUrls(body, bodyIndex, 'CSS url()'));
  });
  const markup = blankBodies(withoutScripts, styleBlock);
  const tags = Array.from(markup.matchAll(tagPattern)).flatMap((match) => {
    const tag = (match.groups?.tag ?? '').toLowerCase();
    const offset = match.index + 1 + tag.length;
    return attributes(match.groups?.attrs ?? '', offset).flatMap((attribute) =>
      attributeFindings(tag, attribute),
    );
  });
  return [...scripts, ...styles, ...tags];
}

function findingsFor(path: string, source: string): Finding[] {
  if (isMarkup(path)) return markupFindings(source);
  if (isStyle(path)) return cssUrls(blankStyleComments(source), 0, 'CSS url()');
  return [];
}

export function findCspErrors(path: string, text: string): Problem[] {
  const seen = new Set<string>();
  return findingsFor(path, text)
    .toSorted((a, b) => a.index - b.index)
    .flatMap(({ code, index, says, advice }) => {
      const line = lineAt(text, index);
      const key = `${line} ${code} ${says}`;
      if (seen.has(key)) return [];
      seen.add(key);
      return [problem(code, `${path}:${line} ${says}. ${advice}`, { path, line })];
    });
}
