import { Parser } from 'htmlparser2';
import { posix } from 'node:path';
import { hasSdkReady } from '@sakuplay/game-lint';
import { portChecklist, remoteUrl, type PortAssets } from './port-assets.js';
import { sdkAssetPath as sdkPath } from './sdk-update.js';

const encoder = new TextEncoder();
const decoder = new TextDecoder();
const scriptType = /^(?:text|application)\/(?:x-)?(?:java|ecma)script(?:\s*;.*)?$/i;
const assetAttribute = new Set(['src', 'href', 'poster', 'background', 'xlink:href']);
const moduleType = 'module';

interface Tag {
  tag: string;
  start: number;
  openEnd: number;
  closeStart: number;
  end: number;
  attrs: Record<string, string>;
}

function htmlParts(source: string) {
  const tags: Tag[] = [];
  let title = '';
  let inTitle = false;
  let current: Tag | undefined;
  let headEnd: number | undefined;
  let bodyEnd: number | undefined;
  const parser = new Parser({
    onopentag(tag, attrs, implied) {
      if (implied) return;
      const openEnd = parser.endIndex + 1;
      const part = {
        tag,
        attrs,
        start: parser.startIndex,
        openEnd,
        closeStart: openEnd,
        end: openEnd,
      };
      tags.push(part);
      if (tag === 'script' || tag === 'style') current = part;
      if (tag === 'title') inTitle = true;
    },
    ontext(text) {
      if (inTitle) title += text;
    },
    onclosetag(tag, implied) {
      if (!implied && tag === current?.tag) {
        current.closeStart = parser.startIndex;
        current.end = parser.endIndex + 1;
        current = undefined;
      }
      if (tag === 'title') inTitle = false;
      if (!implied && tag === 'head') headEnd = parser.startIndex;
      if (!implied && tag === 'body') bodyEnd = parser.startIndex;
    },
  });
  parser.end(source);
  return { tags, title: title.trim(), headEnd, bodyEnd };
}

interface Edit {
  start: number;
  end: number;
  text: string;
}

function escapeAttribute(value: string) {
  return value.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;');
}

function openingTag(name: string, attrs: Record<string, string>) {
  return `<${name}${Object.entries(attrs)
    .map(([key, value]) => ` ${key}="${escapeAttribute(value)}"`)
    .join('')}>`;
}

function typeOf(attrs: Tag['attrs']): 'classic' | 'module' | 'data' {
  const type = attrs.type?.trim().toLowerCase() ?? '';
  if (type === moduleType) return 'module';
  return !type || scriptType.test(type) ? 'classic' : 'data';
}

function scriptTag(src: string) {
  return `<script src="${src}"></script>`;
}

function relativeScript(page: string, src: string, files: PortAssets['files']) {
  if (src.startsWith('/') || remoteUrl(src)) return undefined;
  try {
    const path = posix.normalize(
      posix.join(posix.dirname(page), decodeURIComponent(src.split(/[?#]/)[0] ?? '')),
    );
    const bytes = files.get(path);
    return bytes ? decoder.decode(bytes) : undefined;
  } catch {
    return undefined;
  }
}

async function rewriteScript(source: string, path: string, tag: Tag, assets: PortAssets) {
  const attrs = { ...tag.attrs };
  const type = typeOf(attrs);
  const src = attrs.src?.trim();
  if (type === 'data') return undefined;
  const extension = type === 'module' ? 'mjs' : 'js';
  if (src) {
    if (!remoteUrl(src)) return undefined;
    const vendored = await assets.fetchVendor(src, extension, path);
    if (!vendored) return undefined;
    attrs.src = vendored;
    return { start: tag.start, end: tag.openEnd, text: openingTag('script', attrs) };
  }
  const body = source.slice(tag.openEnd, tag.closeStart);
  if (!body.trim()) return undefined;
  const file = assets.add(
    posix.join(posix.dirname(path), 'ported-script'),
    extension,
    encoder.encode(body),
  );
  attrs.src = posix.basename(file);
  if (type === 'classic') {
    delete attrs.async;
    delete attrs.defer;
  }
  assets.changes.push({
    code: 'externalized_script',
    path: file,
    message: `Moved an inline script from ${path}.`,
  });
  return { start: tag.start, end: tag.end, text: openingTag('script', attrs) + '</script>' };
}

async function rewriteTag(
  source: string,
  path: string,
  tag: Tag,
  assets: PortAssets,
): Promise<Edit | undefined> {
  if (tag.tag === 'script') return rewriteScript(source, path, tag, assets);
  const attrs = { ...tag.attrs };
  if (tag.tag === 'style') {
    const body = source.slice(tag.openEnd, tag.closeStart);
    if (!body.trim()) return undefined;
    const file = assets.add(
      posix.join(posix.dirname(path), 'ported-style'),
      'css',
      encoder.encode(body),
    );
    assets.changes.push({
      code: 'externalized_style',
      path: file,
      message: `Moved inline CSS from ${path}.`,
    });
    const link = { ...attrs, rel: 'stylesheet', href: posix.basename(file) };
    return { start: tag.start, end: tag.end, text: openingTag('link', link) };
  }
  let changed = false;
  if (
    tag.tag === 'link' &&
    attrs.rel?.toLowerCase().split(/\s+/).includes('stylesheet') &&
    attrs.href &&
    remoteUrl(attrs.href)
  ) {
    const href = await assets.fetchVendor(attrs.href, 'css', path);
    if (href) {
      attrs.href = href;
      changed = true;
    }
  }
  if (tag.tag !== 'a') {
    for (const [name, value] of Object.entries(attrs)) {
      if (!assetAttribute.has(name) || !/^data:/i.test(value.trim())) continue;
      const local = assets.localizeData(value.trim(), path);
      if (local !== value.trim()) {
        attrs[name] = local;
        changed = true;
      }
    }
  }
  return changed
    ? { start: tag.start, end: tag.openEnd, text: openingTag(tag.tag, attrs) }
    : undefined;
}

async function collectEdits(
  source: string,
  path: string,
  tags: readonly Tag[],
  assets: PortAssets,
  edits: Edit[],
  index = 0,
): Promise<void> {
  const tag = tags[index];
  if (!tag) return;
  const edit = await rewriteTag(source, path, tag, assets);
  if (edit) edits.push(edit);
  await collectEdits(source, path, tags, assets, edits, index + 1);
}

function applyEdits(source: string, edits: Edit[]) {
  const parts: string[] = [];
  let at = 0;
  for (const edit of edits.toSorted((a, b) => a.start - b.start || a.end - b.end)) {
    parts.push(source.slice(at, edit.start), edit.text);
    at = edit.end;
  }
  return parts.join('') + source.slice(at);
}

function ensureSdk(
  source: string,
  parts: ReturnType<typeof htmlParts>,
  assets: PortAssets,
  edits: Edit[],
) {
  const scripts = parts.tags.filter(
    ({ tag, attrs }) => tag === 'script' && typeOf(attrs) !== 'data',
  );
  const existing = scripts.find(
    ({ attrs }) =>
      /(?:^|\/)sakuplay-sdk\.js(?:[?#]|$)/i.test(attrs.src ?? '') && !remoteUrl(attrs.src ?? ''),
  );
  if (existing) {
    if (existing.attrs.src !== sdkPath) {
      edits.push({
        start: existing.start,
        end: existing.openEnd,
        text: openingTag('script', { ...existing.attrs, src: sdkPath }),
      });
    }
  } else {
    const at = scripts[0]?.start ?? parts.headEnd ?? parts.bodyEnd ?? source.length;
    edits.push({ start: at, end: at, text: scriptTag(sdkPath) + '\n' });
  }
  const hasReady = scripts.some((script) => {
    if (script === existing) return false;
    const text = script.attrs.src
      ? relativeScript('index.html', script.attrs.src, assets.files)
      : source.slice(script.openEnd, script.closeStart);
    return text !== undefined && hasSdkReady(text);
  });
  if (!hasReady) {
    const hook = assets.add(
      'generated/sakuplay-port-ready',
      'js',
      encoder.encode(
        "window.addEventListener('load', () => { void sakuplay.ready().catch(console.error); }, { once: true });\n",
      ),
    );
    const at = parts.bodyEnd ?? source.length;
    edits.push({ start: at, end: at, text: '\n' + scriptTag(hook) + '\n' });
    assets.changes.push({
      code: 'ready_hook',
      path: hook,
      message: 'Added ready() on window load.',
    });
    assets.todos.push({
      code: 'review_ready',
      path: hook,
      message: `Move ready() to the point where the Player can interact if startup continues after window load. ${portChecklist}`,
    });
  }
}

export async function rewriteHtml(
  source: string,
  path: string,
  assets: PortAssets,
  entry: boolean,
) {
  const parts = htmlParts(source);
  const edits: Edit[] = [];
  if (entry) ensureSdk(source, parts, assets, edits);
  await collectEdits(source, path, parts.tags, assets, edits);
  assets.put(path, encoder.encode(applyEdits(source, edits)));
  return parts.title;
}
