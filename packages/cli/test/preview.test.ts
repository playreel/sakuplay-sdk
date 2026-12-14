import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { securityHeaders } from '@sakuplay/game-protocol/security-headers';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { startPreview, type PreviewSession } from '../src/preview.js';

let root: string;
let session: PreviewSession | undefined;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'sakuplay-preview-'));
  await writeFile(join(root, 'index.html'), '<!doctype html><title>Game</title><p>First</p>');
  await writeFile(
    join(root, 'sakuplay.json'),
    JSON.stringify({
      title: 'Tap',
      genre: 'arcade',
      orientation: 'portrait',
      sdk: 1,
      data: {
        save: { schema: { type: 'object' }, maxBytes: 128 },
        leaderboards: [{ key: 'points', order: 'desc' }],
      },
    }),
  );
});

afterEach(async () => {
  session?.close();
  session = undefined;
  await rm(root, { recursive: true, force: true });
});

async function open() {
  const emit = vi.fn<Parameters<typeof startPreview>[0]['emit']>();
  session = await startPreview({ dir: root, configDir: join(root, '.config'), port: 0, emit });
  return { ...session, emit };
}

function post(url: string, data: unknown, origin = url) {
  return fetch(`${url}/event`, {
    method: 'POST',
    headers: { origin, 'content-type': 'application/json' },
    body: JSON.stringify({ width: 360, data }),
  });
}

it('serves the Game on another origin under production security headers and reads edits', async () => {
  const { url, emit } = await open();
  const page = await (await fetch(url)).text();
  const gameUrl = page.match(/data-src="([^"]+)"/)?.[1];
  if (!gameUrl) throw new Error('Missing iframe URL');
  expect(new URL(gameUrl).origin).not.toBe(url);
  expect(page).toContain('sandbox="allow-scripts allow-same-origin"');
  const response = await fetch(gameUrl);
  for (const [header, value] of Object.entries(securityHeaders(url))) {
    expect(response.headers.get(header)).toBe(value);
  }
  expect(await response.text()).toMatch(/^<!doctype html><script src="[^"]+"><\/script>.*First/);
  expect((await fetch(new URL('/%2e%2e%2fpackage.json', gameUrl))).status).toBe(404);
  await writeFile(join(root, 'index.html'), '<!doctype html><p>Updated</p>');
  await vi.waitFor(() =>
    expect(emit).toHaveBeenCalledWith(expect.objectContaining({ kind: 'reload' })),
  );
  expect(await (await fetch(gameUrl)).text()).toContain('Updated');
  expect((await post(url, {}, new URL(gameUrl).origin)).status).toBe(403);
});

it('answers the SDK protocol, reports blocked resources and persists validated Saves', async () => {
  const { url, savePath, emit } = await open();
  async function call(type: string, params: unknown = {}) {
    const result = await post(url, { sakuplay: 1, type, id: type, params });
    return result.json();
  }
  expect(await call('ready')).toMatchObject({ ok: true });
  expect(await call('layout')).toMatchObject({
    ok: true,
    result: { menu: { top: 8, left: 264, width: 88, height: 32 } },
  });
  expect((await post(url, { sakuplay: 1, type: 'loadingProgress', fraction: 0.4 })).status).toBe(
    204,
  );
  expect(await call('data.save', { data: 'invalid' })).toMatchObject({
    ok: false,
    error: { code: 'save_invalid' },
  });
  expect(await call('data.save', { data: { level: 3 } })).toMatchObject({ ok: true });
  expect(JSON.parse(await readFile(savePath, 'utf8'))).toEqual({ level: 3 });
  expect(await call('data.load')).toMatchObject({ ok: true, result: { data: { level: 3 } } });
  expect(await call('round.end', { score: 7 })).toMatchObject({
    ok: true,
    result: { score: 7, status: 'unranked' },
  });
  await post(url, {
    preview: { kind: 'csp', directive: 'connect-src', blocked: 'http://example.com', line: 4 },
  });
  expect(emit).toHaveBeenCalledWith({ kind: 'sdk', method: 'loadingProgress', fraction: 0.4 });
  expect(emit).toHaveBeenCalledWith({ kind: 'sdk', method: 'round.end', score: 7 });
  expect(emit).toHaveBeenCalledWith(
    expect.objectContaining({ kind: 'csp', directive: 'connect-src' }),
  );
});
