import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { zipPackage } from '@sakuplay/game-lint';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { Io } from '../src/io.js';
import { handleMcpLine } from '../src/mcp.js';
import { run } from '../src/run.js';

let root: string;
let out: string;
let stdout: string;
let stderr: string;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'sakuplay-port-'));
  out = join(root, 'ported');
  stdout = '';
  stderr = '';
});

afterEach(() => rm(root, { recursive: true, force: true }));

function io(fetch: typeof globalThis.fetch): Io {
  return {
    env: {},
    configDir: join(root, '.config'),
    fetch,
    stdout: (chunk) => {
      stdout += chunk;
    },
    stderr: (chunk) => {
      stderr += chunk;
    },
    readStdin: async () => '',
    sleep: async () => {},
  };
}

const script = '/*! Copyright Example, MIT License */\nwindow.lib = 1;';
const css = '.tiles { display: grid; }';

it('vendors remote resources, externalizes script and style blocks and installs the SDK', async () => {
  const fetcher = vi
    .fn<typeof fetch>()
    .mockImplementation(async (url) =>
      String(url).endsWith('.css')
        ? new Response(css, { headers: { 'content-type': 'text/css' } })
        : new Response(script, { headers: { 'content-type': 'application/javascript' } }),
    );
  const source = join(root, 'tile.html');
  const html = [
    '<!doctype html><title>Tiles &amp; Taps</title>',
    '<link rel="stylesheet" href="https://cdn.example.net/grid.css">',
    '<style media="screen">body { background-image: url(data:image/png;base64,AA==); }</style>',
    '<script src="https://cdn.example.net/lib.js" defer></script>',
    '<script data-expression="1 > 0" defer>console.log(window.lib);</script>',
    '<script type="application/json">{"example":123}</script>',
    '<script type="module">console.log("module");</script>',
  ].join('\n');
  await writeFile(source, html);
  const exit = await run(['games', 'port', source, out, '--fetch', '--json'], io(fetcher));
  expect(exit).toBe(0);
  expect(fetcher).toHaveBeenCalledTimes(2);
  const report: unknown = JSON.parse(stdout);
  expect(report).toMatchObject({
    ok: true,
    lint: { ok: true, manifest: { title: 'Tiles & Taps', genre: 'puzzle', sdk: 1 } },
    changes: expect.arrayContaining([
      expect.objectContaining({ code: 'externalized_script' }),
      expect.objectContaining({ code: 'externalized_style' }),
      expect.objectContaining({ code: 'entry_renamed' }),
    ]),
  });
  const output = await readFile(join(out, 'index.html'), 'utf8');
  expect(output).toMatch(/<script src="vendor\/[\w]+\.js" defer=""><\/script>/);
  expect(output).toContain('data-expression="1 > 0" src="ported-script.js"');
  expect(output).toContain('<script type="module" src="ported-script.mjs"></script>');
  expect(output).toContain('<script type="application/json">{"example":123}</script>');
  expect(output).toContain('generated/sakuplay-sdk.js');
  expect(output).toContain('generated/sakuplay-port-ready.js');
  expect(await readFile(join(out, 'ported-style.css'), 'utf8')).toMatch(
    /url\("ported-asset-[a-f0-9]+\.png"\)/,
  );
  const receipt: unknown = JSON.parse(await readFile(join(out, 'vendor/sources.json'), 'utf8'));
  expect(receipt).toEqual([
    expect.objectContaining({ url: 'https://cdn.example.net/grid.css', licenseHeader: null }),
    expect.objectContaining({
      url: 'https://cdn.example.net/lib.js',
      sha256: createHash('sha256').update(script).digest('hex'),
      licenseHeader: '/*! Copyright Example, MIT License */',
    }),
  ]);
  expect(await readFile(source, 'utf8')).toBe(html);
  expect(stderr).toBe('');
});

it('returns lint failures and code that needs manual work without fetching by default', async () => {
  const fetcher = vi.fn<typeof fetch>();
  const source = join(root, 'source');
  await mkdir(source);
  await writeFile(
    join(source, 'index.html'),
    [
      '<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter">',
      '<script>eval("1"); fetch("/x"); new XMLHttpRequest(); new Worker("worker.js"); localStorage.getItem("best");</script>',
    ].join('\n'),
  );
  const cli = io(fetcher);
  expect(await run(['games', 'port', source, '--out', out, '--json'], cli)).toBe(1);
  expect(fetcher).not.toHaveBeenCalled();
  expect(JSON.parse(stdout)).toMatchObject({
    ok: false,
    lint: { ok: false, code: 'external_url' },
    todos: expect.arrayContaining([
      ...['cdn_fetch_disabled', 'dynamic_code', 'network_call', 'worker', 'external_font'].map(
        (code) => expect.objectContaining({ code }),
      ),
      expect.objectContaining({
        code: 'local_storage',
        message: expect.stringContaining('https://sakuplay.app/agent/porting.md'),
      }),
    ]),
  });
  expect(JSON.parse(stderr)).toMatchObject({ code: 'external_url' });
  expect(await readFile(join(out, 'ported-script.js'), 'utf8')).toContain('localStorage.getItem');
  const toolOut = join(root, 'tool');
  const line = await handleMcpLine(
    cli,
    JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: { name: 'games_port', arguments: { src: source, out: toolOut, fetch: false } },
    }),
  );
  expect(JSON.parse(line ?? 'null')).toMatchObject({
    result: {
      isError: true,
      content: [
        { type: 'text', text: expect.stringContaining('"ok":false') },
        { type: 'text', text: expect.stringContaining('"code":"external_url"') },
      ],
    },
  });
});

it.each(['stars', 'layers', 'tidy'])(
  'ports the original %s archive and preserves its ready call',
  async (name) => {
    const source = fileURLToPath(new URL(`./fixtures/port/${name}.zip`, import.meta.url));
    expect(await run(['games', 'port', source, out, '--json'], io(vi.fn<typeof fetch>()))).toBe(0);
    expect(JSON.parse(stdout)).toMatchObject({
      ok: true,
      lint: { manifest: { sdk: 1 }, warnings: [] },
    });
    const output = await readFile(join(out, 'index.html'), 'utf8');
    expect(output.match(/generated\/sakuplay-sdk\.js/g)).toHaveLength(1);
    expect(output).not.toContain('sakuplay-port-ready');
    expect(await readFile(join(out, 'generated/sakuplay-sdk.js'), 'utf8')).toContain('0.2.0');
  },
);

it.each(['path', 'link'])('refuses ZIP %s entries before writing output', async (kind) => {
  const archive = Buffer.from(
    zipPackage([
      {
        path: kind === 'path' ? '../outside.html' : 'index.html',
        bytes: Buffer.from('<title>Example</title>'),
      },
    ]),
  );
  if (kind === 'link') {
    const central = archive.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02]));
    archive.writeUInt32LE(0xa1ff0000, central + 38);
  }
  const source = join(root, 'unsafe.zip');
  await writeFile(source, archive);
  expect(await run(['games', 'port', source, out], io(vi.fn<typeof fetch>()))).toBe(1);
  expect(JSON.parse(stderr)).toMatchObject({
    code: kind === 'path' ? 'port_invalid_zip' : 'port_zip_link',
  });
  await expect(readFile(join(out, 'index.html'))).rejects.toMatchObject({ code: 'ENOENT' });
});

it('keeps existing output directories intact', async () => {
  const source = join(root, 'one.html');
  await writeFile(source, '<title>Original</title>');
  await mkdir(out);
  const original = join(out, 'index.html');
  await writeFile(original, 'keep this file');
  expect(await run(['games', 'port', source, out], io(vi.fn<typeof fetch>()))).toBe(1);
  expect(JSON.parse(stderr)).toMatchObject({ code: 'port_output_exists' });
  expect(await readFile(original, 'utf8')).toBe('keep this file');
});
