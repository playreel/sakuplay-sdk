import { lstat, mkdir, realpath, rm, writeFile } from 'node:fs/promises';
import { basename, dirname, extname, join, resolve } from 'node:path';
import { checkPackageSize, indexPath, manifestPath, parseManifest } from '@sakuplay/game-lint';
import { lintGame } from './games.js';
import type { Io } from './io.js';
import { portAssets, portChecklist, type PortAssets } from './port-assets.js';
import { rewriteHtml } from './port-html.js';
import { findEntry, readPortSource, validateFiles } from './port-source.js';
import { CliRefusal, toCliRefusal } from './refusal.js';
import { readSdkScript, sdkAssetPath } from './sdk-update.js';

const decoder = new TextDecoder();
const encoder = new TextEncoder();
const remoteFontStylesheet = /(?:https?:)?\/\/fonts\.(?:googleapis|gstatic)\.com\b/i;
const remoteCssFont = /@font-face\s*\{[^}]*(?:https?:)?\/\/[^}]+}/i;
const remoteFontFile = /(?:https?:)?\/\/[^\s'"()]+\.(?:woff2?|ttf|otf|eot)\b/i;

async function canonical(path: string): Promise<string> {
  try {
    return await realpath(path);
  } catch (error) {
    const parent = dirname(path);
    if (!(error instanceof Error && 'code' in error && error.code === 'ENOENT') || parent === path)
      throw error;
    return join(await canonical(parent), basename(path));
  }
}

async function emptyOutput(path: string) {
  const absolute = resolve(path);
  const exists = await lstat(absolute).catch((error: unknown) => {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return undefined;
    throw error;
  });
  if (exists) throw new CliRefusal('port_output_exists', 'Choose a new output directory.');
  return canonical(absolute);
}

function manifest(assets: PortAssets, title: string) {
  const existing = assets.files.get(manifestPath);
  if (existing) {
    const checked = parseManifest(decoder.decode(existing));
    if (!checked.ok || checked.manifest.sdk) return;
    assets.put(
      manifestPath,
      encoder.encode(JSON.stringify({ ...checked.manifest, sdk: 1 }, null, 2) + '\n'),
    );
    assets.changes.push({
      code: 'manifest_sdk',
      path: manifestPath,
      message: 'Declared SDK use in the existing Manifest.',
    });
    return;
  }
  assets.put(
    manifestPath,
    encoder.encode(
      JSON.stringify(
        {
          title: title.replace(/\s+/g, ' ').trim().slice(0, 80) || 'Untitled Game',
          genre: 'puzzle',
          orientation: 'portrait',
          sdk: 1,
        },
        null,
        2,
      ) + '\n',
    ),
  );
  assets.changes.push({
    code: 'manifest_created',
    path: manifestPath,
    message: 'Wrote a portrait Manifest skeleton.',
  });
  assets.todos.push({
    code: 'review_manifest',
    path: manifestPath,
    message: 'Choose the Game genre and declare any Save, leaderboard or stat the Game uses.',
  });
}

function reviewRemaining(assets: PortAssets) {
  const stylesheetDownloads = new Set([...assets.vendor.values()].map(({ path }) => path));
  for (const [path, bytes] of assets.files) {
    if (path === sdkAssetPath) continue;
    const ext = extname(path).toLowerCase();
    if (['.js', '.mjs', '.cjs', '.html', '.htm', '.css'].includes(ext)) {
      const text = decoder.decode(bytes);
      if (/\blocalStorage\b/.test(text) && ext !== '.css') {
        assets.todos.push({
          code: 'local_storage',
          path,
          message: `Move persistent progress to SDK Save or install a localStorage stand-in backed by the Save, as ${portChecklist} describes.`,
        });
      }
      if (
        remoteFontStylesheet.test(text) ||
        remoteCssFont.test(text) ||
        remoteFontFile.test(text)
      ) {
        assets.todos.push({
          code: 'external_font',
          path,
          message: 'Use a local font file and stylesheet reference.',
        });
      }
      if (ext === '.css' && !stylesheetDownloads.has(path)) {
        assets.put(path, encoder.encode(assets.cssUrls(text, path)));
      }
    }
  }
}

async function writeOutput(out: string, assets: PortAssets) {
  const files = Array.from(assets.files, ([path, bytes]) => ({ path, bytes }));
  validateFiles(files);
  const problems = checkPackageSize(
    files.reduce((sum, file) => sum + file.bytes.byteLength, 0),
    files.length,
  );
  if (problems.length) throw CliRefusal.fromProblems(problems);
  await mkdir(dirname(out), { recursive: true });
  try {
    await mkdir(out);
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'EEXIST') {
      throw new CliRefusal('port_output_exists', 'Choose a new output directory.');
    }
    throw error;
  }
  const writes = await Promise.allSettled(
    files.map(async ({ path, bytes }) => {
      const dest = join(out, path);
      await mkdir(dirname(dest), { recursive: true });
      await writeFile(dest, bytes, { flag: 'wx' });
    }),
  );
  const failed = writes.find((write) => write.status === 'rejected');
  if (failed) {
    await rm(out, { recursive: true, force: true });
    throw failed.reason;
  }
}

interface PortOptions {
  src: string;
  out: string;
  fetch: boolean;
  json: boolean;
}

export async function portGame(io: Io, options: PortOptions) {
  const out = await emptyOutput(options.out);
  const { files, entry } = findEntry(await readPortSource(options.src, out));
  const assets = portAssets({
    files: files.map((file) => (file === entry ? { ...file, path: indexPath } : file)),
    ...(options.fetch ? { fetch: io.fetch } : {}),
  });
  if (entry.path !== indexPath) {
    assets.changes.push({
      code: 'entry_renamed',
      path: indexPath,
      message: `Renamed ${entry.path}.`,
    });
  }
  const title = await rewriteHtml(decoder.decode(entry.bytes), indexPath, assets, true);
  const pages = files.filter((file) => file !== entry && /\.html?$/i.test(file.path));
  async function rewritePages(index: number): Promise<void> {
    const page = pages[index];
    if (!page) return;
    await rewriteHtml(decoder.decode(page.bytes), page.path, assets, false);
    await rewritePages(index + 1);
  }
  await rewritePages(0);
  manifest(assets, title || basename(options.src, extname(options.src)));
  assets.put(sdkAssetPath, encoder.encode(await readSdkScript()));
  assets.changes.push({
    code: 'sdk_installed',
    path: sdkAssetPath,
    message: 'Installed the bundled SDK.',
  });
  reviewRemaining(assets);

  const vendored = [...assets.vendor.values()];
  if (vendored.length) {
    if (assets.has('vendor/sources.json')) {
      throw new CliRefusal(
        'port_vendor_conflict',
        'The source already has vendor/sources.json. Move it before porting with --fetch.',
      );
    }
    assets.put('vendor/sources.json', encoder.encode(JSON.stringify(vendored, null, 2) + '\n'));
  }
  await writeOutput(out, assets);
  const result = await lintGame(out).then(
    (lint) => ({ kind: 'passed' as const, lint }),
    (error: unknown) => ({ kind: 'failed' as const, refusal: toCliRefusal(error) }),
  );
  const warnings = result.kind === 'passed' ? result.lint.warnings : result.refusal.warnings;
  const problems = result.kind === 'failed' ? (result.refusal.problems ?? []) : [];
  const todos = [...assets.todos, ...problems, ...warnings];
  const report = {
    ok: result.kind === 'passed',
    out,
    changes: assets.changes,
    vendored,
    todos,
    checklist: portChecklist,
    lint: result.kind === 'passed' ? result.lint : { ok: false, ...result.refusal.toJSON() },
  };
  if (options.json) io.stdout(JSON.stringify(report) + '\n');
  else
    io.stdout(
      [
        `Game Package: ${out}`,
        ...assets.changes.map(({ path, message }) => `  + ${path}: ${message}`),
        ...todos.map(
          ({ code, path, message }) => `  ! ${code}${path ? ` (${path})` : ''}: ${message}`,
        ),
        `games lint: ${report.ok ? 'passed' : 'failed'}`,
        `Checklist: ${portChecklist}`,
        '',
      ].join('\n'),
    );
  if (result.kind === 'failed') throw result.refusal;
  return '';
}
