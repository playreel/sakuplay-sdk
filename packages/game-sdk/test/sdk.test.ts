import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { HostWindow } from '../src/index.js';
import { createSakuPlay, detectTransport, SakuPlayError } from '../src/index.js';
import { sdkBanner, sdkVersion } from '../src/version.js';

interface FakeWindow extends HostWindow {
  sent: unknown[];
  deliver(data: unknown, source?: unknown): void;
}

function fakeWindow(kind: 'expo' | 'web' | 'none'): FakeWindow {
  const sent: unknown[] = [];
  const listeners: ((event: { data: unknown; source?: unknown }) => void)[] = [];
  const poster = { postMessage: (message: string) => sent.push(JSON.parse(message)) };
  const self: FakeWindow = {
    sent,
    addEventListener: (_type, listener) => listeners.push(listener),
    deliver: (data, source = null) => {
      for (const listener of listeners) listener({ data, source });
    },
  };
  if (kind === 'expo') self.ReactNativeWebView = poster;
  self.parent = kind === 'web' ? poster : self;
  return self;
}

function answer(self: FakeWindow, result: unknown, source?: unknown) {
  const request = self.sent.at(-1) as { id: string };
  self.deliver(
    JSON.stringify({ sakuplay: 1, type: 'response', id: request.id, ok: true, result }),
    source,
  );
}

afterEach(() => {
  vi.useRealTimers();
});

describe('version stamp', () => {
  it('exposes the package version on the SDK and in the script build banner', () => {
    const packageJson = JSON.parse(
      readFileSync(new URL('../package.json', import.meta.url), 'utf8'),
    );
    expect(sdkVersion).toBe(packageJson.version);
    expect(createSakuPlay({ window: () => undefined }).version).toBe(sdkVersion);
    expect(sdkBanner).toBe(`/*! @sakuplay/game-sdk v${sdkVersion} */`);
  });
});

describe('transport detection', () => {
  it('prefers the Expo bridge, then the parent frame', () => {
    expect(detectTransport(fakeWindow('expo'))?.name).toBe('expo');
    expect(detectTransport(fakeWindow('web'))?.name).toBe('web');
    expect(detectTransport(fakeWindow('none'))).toBeUndefined();
  });
});

describe('SDK calls', () => {
  it('clamps startup progress and coalesces increases within 100 ms', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
    const self = fakeWindow('expo');
    const sdk = createSakuPlay({ window: () => self });
    sdk.loadingProgress(NaN);
    sdk.loadingProgress(-2);
    sdk.loadingProgress(0.4);
    sdk.loadingProgress(0.3);
    sdk.loadingProgress(2);
    sdk.loadingProgress(Infinity);

    const notice = { sakuplay: 1, type: 'loadingProgress' };
    vi.advanceTimersByTime(99);
    expect(self.sent).toEqual([{ ...notice, fraction: 0 }]);
    vi.advanceTimersByTime(1);
    expect(self.sent).toEqual([
      { ...notice, fraction: 0 },
      { ...notice, fraction: 1 },
    ]);
    sdk.loadingProgress(0.9);
    vi.advanceTimersByTime(100);
    expect(self.sent).toHaveLength(2);
  });

  it('cancels pending progress as soon as ready is called', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
    const self = fakeWindow('expo');
    const sdk = createSakuPlay({ window: () => self });
    sdk.loadingProgress(0.1);
    sdk.loadingProgress(0.4);
    const ready = sdk.ready();
    sdk.loadingProgress(1);
    vi.advanceTimersByTime(100);
    expect(self.sent).toEqual([
      { sakuplay: 1, type: 'loadingProgress', fraction: 0.1 },
      { sakuplay: 1, type: 'ready', id: expect.any(String), params: {} },
    ]);
    answer(self, {});
    await ready;
    answer(self, { menu: { top: 0, left: 0, width: 88, height: 32 } });
  });

  it('sends the player, leaderboard and round calls with their arguments', () => {
    const self = fakeWindow('web');
    const sakuplay = createSakuPlay({ window: () => self });
    const params = () => (self.sent.at(-1) as { type: string; params: unknown }).params;
    const type = () => (self.sent.at(-1) as { type: string }).type;

    void sakuplay.player.current();
    expect([type(), params()]).toEqual(['player.current', {}]);
    void sakuplay.leaderboards.upload('time', 31.5);
    expect([type(), params()]).toEqual([
      'leaderboards.upload',
      { score: 31.5, leaderboard: 'time' },
    ]);
    void sakuplay.leaderboards.upload(undefined, 9);
    expect(params()).toEqual({ score: 9 });
    void sakuplay.leaderboards.entries('score', { range: 'around', count: 2 });
    expect([type(), params()]).toEqual([
      'leaderboards.entries',
      { leaderboard: 'score', range: 'around', count: 2 },
    ]);
    void sakuplay.round.end({ score: 31, top: 5 });
    expect([type(), params()]).toEqual(['round.end', { score: 31, top: 5 }]);
  });

  it('sends versioned requests with ids and resolves with the Host response', async () => {
    const self = fakeWindow('expo');
    const sakuplay = createSakuPlay({ window: () => self });

    const submitted = sakuplay.score.submit(1280);
    expect(self.sent.at(-1)).toEqual({
      sakuplay: 1,
      type: 'score.submit',
      id: expect.any(String),
      params: { score: 1280 },
    });
    answer(self, { leaderboard: 'score', score: 1280, best: 1280, rank: 1 });
    await expect(submitted).resolves.toEqual({
      leaderboard: 'score',
      score: 1280,
      best: 1280,
      rank: 1,
    });

    const top = sakuplay.leaderboard.top('score', 3);
    expect(self.sent.at(-1)).toMatchObject({
      type: 'leaderboard.top',
      params: { leaderboard: 'score', limit: 3 },
    });
    answer(self, { leaderboard: 'score', order: 'desc', entries: [] });
    await expect(top).resolves.toMatchObject({ entries: [] });

    const loaded = sakuplay.data.load<{ best: number }>();
    answer(self, { data: { best: 3 } });
    await expect(loaded).resolves.toEqual({ best: 3 });

    const saved = sakuplay.data.save({ best: 4 });
    expect(self.sent.at(-1)).toMatchObject({ type: 'data.save', params: { data: { best: 4 } } });
    answer(self, { bytes: 10, savedAt: '2026-11-23T00:00:00.000Z' });
    await expect(saved).resolves.toEqual({ bytes: 10, savedAt: '2026-11-23T00:00:00.000Z' });

    const counted = sakuplay.stats.increment('coins', 10);
    expect(self.sent.at(-1)).toMatchObject({
      type: 'stats.increment',
      params: { key: 'coins', by: 10 },
    });
    answer(self, { key: 'coins', value: 13 });
    await expect(counted).resolves.toEqual({ key: 'coins', value: 13 });
    void sakuplay.stats.increment('jumps');
    expect(self.sent.at(-1)).toMatchObject({ params: { key: 'jumps', by: 1 } });

    const stats = sakuplay.stats.get();
    expect(self.sent.at(-1)).toMatchObject({ type: 'stats.get', params: {} });
    answer(self, { stats: { coins: 13 } });
    await expect(stats).resolves.toEqual({ coins: 13 });

    const ready = sakuplay.ready();
    answer(self, {});
    await expect(ready).resolves.toBeUndefined();
  });

  it('asks the Host for the menu capsule after ready and exposes it as CSS variables', async () => {
    const self = fakeWindow('web');
    const properties = new Map<string, string>();
    self.document = {
      documentElement: { style: { setProperty: (name, value) => properties.set(name, value) } },
    };
    const sakuplay = createSakuPlay({ window: () => self });
    const ready = sakuplay.ready();
    answer(self, {}, self.parent);
    await ready;
    expect(self.sent.at(-1)).toMatchObject({ type: 'layout', params: {} });
    const menu = { top: 55, left: 294, width: 88, height: 32 };
    answer(self, { menu }, self.parent);
    await vi.waitFor(() => expect(properties.size).toBeGreaterThan(0));
    expect(Object.fromEntries(properties)).toEqual({
      '--sakuplay-menu-top': '55px',
      '--sakuplay-menu-left': '294px',
      '--sakuplay-menu-width': '88px',
      '--sakuplay-menu-height': '32px',
      '--sakuplay-safe-top': '95px',
      '--sakuplay-safe-right': 'calc(100vw - 286px)',
    });

    const again = sakuplay.layout();
    answer(self, { menu }, self.parent);
    await expect(again).resolves.toEqual({ menu });
  });

  it('rejects with the coded error the Host returns', async () => {
    const self = fakeWindow('expo');
    const sakuplay = createSakuPlay({ window: () => self });
    const saved = sakuplay.data.save({ best: 'high' });
    const { id } = self.sent.at(-1) as { id: string };
    self.deliver({
      sakuplay: 1,
      type: 'response',
      id,
      ok: false,
      error: { code: 'save_invalid', message: 'nope' },
    });
    await expect(saved).rejects.toMatchObject({ name: 'SakuPlayError', code: 'save_invalid' });
    await expect(saved).rejects.toBeInstanceOf(SakuPlayError);
  });

  it('sends gameOver as a notice that needs no answer', () => {
    const self = fakeWindow('expo');
    createSakuPlay({ window: () => self }).gameOver();
    expect(self.sent).toEqual([{ sakuplay: 1, type: 'gameOver' }]);
  });

  it('waits for sign-in longer than for other calls and tells listeners when the Player changes', async () => {
    vi.useFakeTimers();
    const self = fakeWindow('web');
    const sakuplay = createSakuPlay({ window: () => self, timeoutMs: 500 });
    const seen: unknown[] = [];
    const stop = sakuplay.player.onChange((player) => seen.push(player.name));
    const signingIn = sakuplay.player.signIn();
    expect((self.sent.at(-1) as { type: string }).type).toBe('player.signIn');
    vi.advanceTimersByTime(60_000);
    const player = { id: 'p', name: 'Bear', signedIn: true, guest: false };
    answer(self, player, self.parent);
    await expect(signingIn).resolves.toEqual(player);
    const changed = { sakuplay: 1, type: 'event', name: 'player.changed', player };
    self.deliver(JSON.stringify(changed), { someOtherFrame: true });
    self.deliver(JSON.stringify(changed), self.parent);
    stop();
    self.deliver(JSON.stringify(changed), self.parent);
    expect(seen).toEqual(['Bear']);
  });

  it('times out when the Host never answers', async () => {
    vi.useFakeTimers();
    const self = fakeWindow('expo');
    const loaded = createSakuPlay({ window: () => self, timeoutMs: 500 }).data.load();
    vi.advanceTimersByTime(500);
    await expect(loaded).rejects.toMatchObject({ code: 'timeout' });
  });

  it('refuses with no_host outside a SakuPlay Host', async () => {
    const sakuplay = createSakuPlay({ window: () => fakeWindow('none') });
    await expect(sakuplay.ready()).rejects.toMatchObject({ code: 'no_host' });
    expect(() => sakuplay.gameOver()).not.toThrow();
    await expect(createSakuPlay({ window: () => undefined }).data.load()).rejects.toMatchObject({
      code: 'no_host',
    });
  });

  it('on the web only trusts responses from the parent frame', async () => {
    vi.useFakeTimers();
    const self = fakeWindow('web');
    const sakuplay = createSakuPlay({ window: () => self, timeoutMs: 100 });
    const loaded = sakuplay.data.load();
    answer(self, { data: { forged: true } }, { someOtherFrame: true });
    vi.advanceTimersByTime(100);
    await expect(loaded).rejects.toMatchObject({ code: 'timeout' });

    const again = sakuplay.data.load();
    answer(self, { data: { best: 1 } }, self.parent);
    await expect(again).resolves.toEqual({ best: 1 });
  });

  it('ignores responses to unknown ids and unrelated messages', async () => {
    const self = fakeWindow('expo');
    const sakuplay = createSakuPlay({ window: () => self });
    const loaded = sakuplay.data.load();
    self.deliver('{"sakuplay":1,"type":"response","id":"other","ok":true,"result":{}}');
    self.deliver('hello');
    answer(self, { data: null });
    await expect(loaded).resolves.toBeNull();
  });
});
