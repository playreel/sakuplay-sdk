import { createHash } from 'node:crypto';
import { checkPackageSize, type PackageFile, limits } from '@sakuplay/game-lint';
import { posix } from 'node:path';
import { CliRefusal } from './refusal.js';

export const portChecklist =
  'https://github.com/playreel/sakuplay/blob/main/docs/creators/porting-html-games.md';
export const localStorageIssue = 'https://github.com/playreel/sakuplay/issues/124';

export interface PortItem {
  code: string;
  path: string;
  message: string;
  line?: number;
}

type VendorSource = { path: string; url: string; sha256: string; licenseHeader: string | null };
type AssetKind = 'js' | 'mjs' | 'css';
type PortAssets = ReturnType<typeof portAssets>;

const encoder = new TextEncoder();
const decoder = new TextDecoder();
const hash = (bytes: Uint8Array | string) => createHash('sha256').update(bytes).digest('hex');

export function remoteUrl(value: string) {
  return /^(?:https?:)?\/\//i.test(value.trim());
}

function assertPackageSize(files: ReadonlyMap<string, Uint8Array>) {
  const size = [...files.values()].reduce((sum, bytes) => sum + bytes.byteLength, 0);
  const problems = checkPackageSize(size, files.size);
  if (problems.length > 0) throw CliRefusal.fromProblems(problems);
}

const dataTypes = new Map(
  Object.entries({
    'image/png': 'png',
    'image/jpeg': 'jpg',
    'image/gif': 'gif',
    'image/webp': 'webp',
    'image/avif': 'avif',
    'image/svg+xml': 'svg',
    'audio/mpeg': 'mp3',
    'audio/ogg': 'ogg',
    'audio/wav': 'wav',
    'font/woff': 'woff',
    'font/woff2': 'woff2',
  }),
);

function dataBytes(url: string) {
  const data = /^data:([^;,]+)([^,]*),([\s\S]*)$/i.exec(url);
  const extension = dataTypes.get(data?.[1]?.toLowerCase() ?? '');
  if (!extension || data?.[2] === undefined || data[3] === undefined) return undefined;
  try {
    const raw = decodeURIComponent(data[3]);
    const bytes = /;base64$/i.test(data[2])
      ? /^[a-z0-9+/=\s]*$/i.test(raw)
        ? Buffer.from(raw, 'base64')
        : undefined
      : encoder.encode(raw);
    return bytes ? { extension, bytes } : undefined;
  } catch {
    return undefined;
  }
}

const cssResource =
  /\/\*[\s\S]*?\*\/|url\(\s*(?:"([^"]*)"|'([^']*)'|([^\s)'"]+))\s*\)|@import\s+(?:"([^"]*)"|'([^']*)')/gi;

function toAsset(page: string, asset: string) {
  return posix.relative(posix.dirname(page), asset);
}

function downloadUrl(raw: string): URL {
  const url = new URL(raw.startsWith('//') ? `https:${raw}` : raw);
  const domains = url.hostname.toLowerCase().split('.');
  if (
    url.protocol !== 'https:' ||
    url.username ||
    url.password ||
    url.port ||
    domains.length < 2 ||
    domains.at(-1) === 'localhost' ||
    domains.at(-1) === 'local' ||
    /^[\d.]+$/.test(url.hostname)
  ) {
    throw new Error('Use a public HTTPS CDN URL.');
  }
  url.hash = '';
  return url;
}

async function limitedBody(response: Response) {
  if (!response.body) throw new Error('Empty download.');
  let bytes = 0;
  const stream = response.body.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform(value, controller) {
        bytes += value.byteLength;
        if (bytes > limits.packageBytes) {
          controller.error(new Error('Download exceeds the Game Package size limit.'));
          return;
        }
        controller.enqueue(value);
      },
    }),
  );
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

function expectedType(type: AssetKind, response: Response) {
  const value = response.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase();
  return type === 'css' ? value === 'text/css' : /(?:java|ecma)script$/.test(value ?? '');
}

export function portAssets(options: { files: readonly PackageFile[]; fetch?: typeof fetch }) {
  const files = new Map(options.files.map(({ path, bytes }) => [path, bytes]));
  const names = new Set([...files.keys()].map((path) => path.normalize('NFC').toLowerCase()));
  const changes: PortItem[] = [];
  const todos: PortItem[] = [];
  const vendor = new Map<string, VendorSource>();

  function has(path: string) {
    return names.has(path.normalize('NFC').toLowerCase());
  }

  function put(path: string, bytes: Uint8Array) {
    files.set(path, bytes);
    names.add(path.normalize('NFC').toLowerCase());
  }

  function add(base: string, extension: string, bytes: Uint8Array) {
    let path = `${base}.${extension}`;
    let suffix = 1;
    while (has(path)) {
      const existing = files.get(path);
      if (existing && Buffer.from(existing).equals(bytes)) return path;
      path = `${base}-${++suffix}.${extension}`;
    }
    put(path, bytes);
    assertPackageSize(files);
    return path;
  }

  function localizeData(value: string, page: string) {
    const asset = dataBytes(value);
    if (!asset) return value;
    const path = add(
      `ported-asset-${hash(asset.bytes).slice(0, 12)}`,
      asset.extension,
      asset.bytes,
    );
    changes.push({ code: 'data_asset', path, message: `Extracted a data URL from ${page}.` });
    return toAsset(page, path);
  }

  function cssUrls(text: string, file: string) {
    return text.replace(
      cssResource,
      (
        whole,
        double: string,
        single: string,
        bare: string,
        importedDouble: string,
        importedSingle: string,
      ) => {
        const value = double ?? single ?? bare ?? importedDouble ?? importedSingle;
        if (value === undefined || !value) return whole;
        const rewritten = /^data:/i.test(value) ? localizeData(value, file) : value;
        if (rewritten === value) return whole;
        return importedDouble !== undefined || importedSingle !== undefined
          ? `@import ${JSON.stringify(rewritten)}`
          : `url(${JSON.stringify(rewritten)})`;
      },
    );
  }

  async function fetchVendor(raw: string, kind: AssetKind, page: string) {
    if (!options.fetch) {
      todos.push({
        code: 'cdn_fetch_disabled',
        path: page,
        message: `Vendor ${raw} or rerun port with --fetch.`,
      });
      return undefined;
    }
    try {
      const url = downloadUrl(raw.trim());
      const key = `${kind} ${url.href}`;
      const previous = vendor.get(key);
      if (previous) return toAsset(page, previous.path);
      const response = await options.fetch(url, {
        redirect: 'error',
        signal: AbortSignal.timeout(10_000),
        credentials: 'omit',
      });
      if (!response.ok || !expectedType(kind, response)) {
        await response.body?.cancel();
        throw new Error(
          `Unexpected response (${response.status}, ${response.headers.get('content-type') ?? 'no media type'}).`,
        );
      }
      const bytes = await limitedBody(response);
      const text = decoder.decode(bytes);
      const licenseHeader =
        text
          .slice(0, 4096)
          .match(/\/\*[!*]?[\s\S]*?\*\/|\/\/[^\r\n]*/g)
          ?.find((block) => /license|copyright|spdx/i.test(block))
          ?.slice(0, 1000) ?? null;
      const base = `vendor/${hash(key).slice(0, 16)}`;
      const path = add(base, kind, bytes);
      vendor.set(key, { path, url: url.href, sha256: hash(bytes), licenseHeader });
      changes.push({ code: 'vendored', path, message: `Fetched ${url.href}.` });
      if (kind === 'css') {
        for (const [, double, single, bare, importedDouble, importedSingle] of text.matchAll(
          cssResource,
        )) {
          const resource = double ?? single ?? bare ?? importedDouble ?? importedSingle;
          if (!resource || /^(?:#|data:)/i.test(resource)) continue;
          const dependency = URL.parse(resource, url)?.href ?? resource;
          const isFont =
            /\.(?:woff2?|ttf|otf|eot)(?:[?#]|$)/i.test(dependency) ||
            /fonts\.(?:googleapis|gstatic)\.com/i.test(dependency);
          todos.push({
            code: isFont ? 'external_font' : 'vendor_dependency',
            path,
            message: `Vendor ${dependency} and update the stylesheet reference and any integrity hash.`,
          });
        }
      }
      return toAsset(page, path);
    } catch (error) {
      if (error instanceof CliRefusal) throw error;
      const message = error instanceof Error ? error.message : 'Download failed.';
      todos.push({
        code: 'cdn_fetch_failed',
        path: page,
        message: `Could not vendor ${raw}: ${message}`,
      });
      return undefined;
    }
  }

  return { files, changes, todos, vendor, has, put, add, fetchVendor, localizeData, cssUrls };
}

export type { PortAssets };
