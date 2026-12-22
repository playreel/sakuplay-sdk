import type { HostResponse } from '@sakuplay/game-protocol';
import { playerChanged } from '@sakuplay/game-protocol';
import { describe, expect, it, vi } from 'vitest';
import type { GameBridgeConfig, GameDataApi } from '../src/index.js';
import {
  createGameBridge,
  guestIdentity,
  handOverGuest,
  messageScript,
  signInToSubmit,
  webViewRelay,
} from '../src/index.js';

const gameId = 'k3v7q2mxabpd';
const savedAt = '2026-11-23T00:00:00.000Z';
const you = { id: 'Q2xhdWRlUGxheWVy', name: 'Player 7F3A', signedIn: true, guest: false };
const topEntry = {
  rank: 1,
  player: 'T3RoZXJQbGF5ZXIx',
  name: 'Player 0B1C',
  score: 50,
  you: false,
};
const unused = () => Promise.reject(new Error('unused'));

class FakeApiError extends Error {
  readonly code: string;

  constructor(code: string) {
    super(`refused: ${code}`);
    this.code = code;
  }
}

function setup(overrides: Partial<GameBridgeConfig> = {}) {
  const calls: string[] = [];
  const device = new Map<string, string>();
  let signedIn = false;
  let gameOvers = 0;
  let clock = Date.parse(savedAt);
  const timers: { at: number; run: () => void }[] = [];
  const api: GameDataApi = {
    submitScore: async (submitted) => {
      calls.push(`submitScore ${JSON.stringify(submitted)}`);
      return {
        leaderboard: 'score',
        score: submitted.score,
        best: submitted.score,
        changed: true,
        rank: 1,
        previousRank: null,
        players: 1,
        percentile: 1,
      };
    },
    getLeaderboard: async (asked) => {
      calls.push(`getLeaderboard ${JSON.stringify(asked)}`);
      return { leaderboard: asked.leaderboard, order: 'desc', players: 1, entries: [topEntry] };
    },
    getGamePlayer: async () => {
      calls.push('getGamePlayer');
      return you;
    },
    endRound: async (ended) => {
      calls.push(`endRound ${JSON.stringify(ended)}`);
      return {
        status: 'ranked',
        leaderboard: ended.leaderboard ?? 'score',
        score: ended.score,
        best: ended.score,
        newBest: true,
        rank: 1,
        previousRank: null,
        players: 1,
        percentile: 1,
        top: [topEntry],
        around: [],
        you,
      };
    },
    loadSave: async () => {
      calls.push('loadSave');
      return { data: { best: 9 } };
    },
    writeSave: async (written) => {
      calls.push(`writeSave ${JSON.stringify(written.data)}`);
      if ((written.data as { best?: unknown }).best === 'bad')
        throw new FakeApiError('save_invalid');
      return { bytes: 10, savedAt };
    },
    getStats: async () => {
      calls.push('getStats');
      return { stats: { coins: 3 } };
    },
    incrementStat: async (counted) => {
      calls.push(`incrementStat ${JSON.stringify(counted)}`);
      return { key: counted.key, value: 3 + counted.by };
    },
  };
  const bridge = createGameBridge({
    gameId,
    data: {
      save: { maxBytes: 32, schema: { type: 'object' } },
      leaderboards: [{ key: 'score', order: 'desc' }],
    },
    signedIn: () => signedIn,
    api,
    device: {
      read: async (id) => device.get(id),
      write: async (id, json) => {
        device.set(id, json);
      },
    },
    now: () => new Date(clock),
    describeError: (error) =>
      error instanceof FakeApiError
        ? { code: error.code, message: error.message }
        : { code: 'network_error', message: String(error) },
    gameOver: () => {
      gameOvers += 1;
    },
    layout: () => ({ menu: { top: 55, left: 294, width: 88, height: 32 } }),
    schedule: (delayMs, run) => {
      timers.push({ at: clock + delayMs, run });
    },
    ...overrides,
  });
  async function request(type: string, params: unknown = {}): Promise<HostResponse | undefined> {
    return bridge.receive(JSON.stringify({ sakuplay: 1, type, id: 'r1', params }));
  }
  return {
    bridge,
    calls,
    device,
    request,
    signIn: () => {
      signedIn = true;
    },
    gameOvers: () => gameOvers,
    advance: (ms: number) => {
      clock += ms;
    },
    timers: () => timers.map(({ at }) => at - clock),
    runDue: async () => {
      const due = timers.filter(({ at }) => at <= clock);
      timers.splice(0, timers.length, ...timers.filter(({ at }) => at > clock));
      for (const { run } of due) run();
      await new Promise((resolve) => setTimeout(resolve, 0));
    },
  };
}

describe('the Host bridge, signed in', () => {
  it('relays score, leaderboard and Save to the API as the Player', async () => {
    const host = setup();
    host.signIn();
    expect(await host.request('score.submit', { score: 40 })).toEqual({
      sakuplay: 1,
      type: 'response',
      id: 'r1',
      ok: true,
      result: {
        leaderboard: 'score',
        score: 40,
        best: 40,
        changed: true,
        rank: 1,
        previousRank: null,
        players: 1,
        percentile: 1,
      },
    });
    expect(await host.request('leaderboard.top', { leaderboard: 'score', limit: 5 })).toMatchObject(
      {
        ok: true,
        result: { entries: [topEntry] },
      },
    );
    expect(await host.request('data.load')).toMatchObject({
      ok: true,
      result: { data: { best: 9 } },
    });
    expect(await host.request('data.save', { data: { best: 10 } })).toMatchObject({
      ok: true,
      result: { bytes: 10, savedAt },
    });
    expect(host.calls).toEqual([
      `submitScore {"gameId":"${gameId}","score":40}`,
      `getLeaderboard {"gameId":"${gameId}","leaderboard":"score","limit":5}`,
      'loadSave',
      'writeSave {"best":10}',
    ]);
    expect(host.device.size).toBe(0);
  });

  it('answers the player, leaderboard and round calls from the API', async () => {
    const host = setup();
    host.signIn();
    expect(await host.request('player.current')).toMatchObject({ ok: true, result: you });
    expect(await host.request('leaderboards.upload', { score: 7 })).toMatchObject({
      ok: true,
      result: { best: 7, changed: true },
    });
    const around = { leaderboard: 'score', range: 'around', count: 1 };
    expect(await host.request('leaderboards.entries', around)).toMatchObject({ ok: true });
    expect(await host.request('round.end', { score: 31, top: 3 })).toMatchObject({
      ok: true,
      result: { status: 'ranked', score: 31, top: [topEntry], you },
    });
    expect(host.gameOvers()).toBe(1);
    expect(host.calls).toEqual([
      'getGamePlayer',
      `submitScore {"gameId":"${gameId}","score":7}`,
      `getLeaderboard {"gameId":"${gameId}","leaderboard":"score","range":"around","start":1,"limit":1}`,
      `endRound {"gameId":"${gameId}","score":31,"top":3,"around":2,"leaderboard":"score"}`,
    ]);
  });

  it('relays stats to the API as the Player', async () => {
    const host = setup();
    host.signIn();
    expect(await host.request('stats.get')).toMatchObject({
      ok: true,
      result: { stats: { coins: 3 } },
    });
    expect(await host.request('stats.increment', { key: 'coins', by: 2 })).toMatchObject({
      ok: true,
      result: { key: 'coins', value: 5 },
    });
    await host.bridge.flush();
    expect(host.calls).toEqual([
      'getStats',
      `incrementStat {"gameId":"${gameId}","key":"coins","by":2}`,
    ]);
  });

  it('still answers a Round when SakuPlay cannot be reached', async () => {
    const host = setup({
      api: {
        submitScore: unused,
        getLeaderboard: unused,
        getGamePlayer: unused,
        endRound: () => Promise.reject(new TypeError('fetch failed')),
        loadSave: unused,
        writeSave: unused,
        getStats: unused,
        incrementStat: unused,
      },
    });
    host.signIn();
    expect(await host.request('round.end', { score: 31 })).toMatchObject({
      ok: true,
      result: {
        status: 'offline',
        leaderboard: 'score',
        score: 31,
        rank: null,
        top: [],
        you: { id: null, signedIn: true },
      },
    });
    expect(host.gameOvers()).toBe(1);
  });

  it("returns the API's refusal code to the Game", async () => {
    const host = setup();
    host.signIn();
    expect(await host.request('data.save', { data: { best: 'bad' } })).toEqual({
      sakuplay: 1,
      type: 'response',
      id: 'r1',
      ok: false,
      error: { code: 'save_invalid', message: 'refused: save_invalid' },
    });
  });

  it('maps a refusal the protocol does not know to host_error', async () => {
    const host = setup({
      api: {
        submitScore: () => Promise.reject(new FakeApiError('teapot')),
        getLeaderboard: () => Promise.reject(new TypeError('fetch failed')),
        getGamePlayer: unused,
        endRound: unused,
        loadSave: () => Promise.reject(new Error('unused')),
        writeSave: () => Promise.reject(new Error('unused')),
        getStats: () => Promise.reject(new Error('unused')),
        incrementStat: () => Promise.reject(new Error('unused')),
      },
    });
    host.signIn();
    expect(await host.request('score.submit', { score: 1 })).toMatchObject({
      ok: false,
      error: { code: 'host_error' },
    });
    expect(await host.request('leaderboard.top', { leaderboard: 'score' })).toMatchObject({
      ok: false,
      error: { code: 'network_error' },
    });
  });
});

describe('the Host bridge, anonymous', () => {
  it('refuses stats without a Player identity', async () => {
    const host = setup();
    expect(await host.request('stats.increment', { key: 'coins' })).toMatchObject({
      ok: false,
      error: { code: 'not_signed_in' },
    });
    expect(host.calls).toEqual([]);
  });

  it('answers player.current without the API and ends a Round unranked with the top', async () => {
    const host = setup();
    expect(await host.request('player.current')).toMatchObject({
      ok: true,
      result: { id: null, name: null, signedIn: false, guest: false },
    });
    expect(await host.request('round.end', { score: 31 })).toMatchObject({
      ok: true,
      result: {
        status: 'unranked',
        leaderboard: 'score',
        score: 31,
        best: null,
        rank: null,
        players: 1,
        top: [topEntry],
        you: { signedIn: false },
      },
    });
    expect(await host.request('leaderboards.upload', { score: 31 })).toMatchObject({
      ok: false,
      error: { code: 'not_signed_in' },
    });
    expect(await host.request('round.end', { score: 1, leaderboard: 'time' })).toMatchObject({
      ok: false,
      error: { code: 'leaderboard_not_declared' },
    });
    expect(host.calls).toEqual([
      `getLeaderboard {"gameId":"${gameId}","leaderboard":"score","limit":5}`,
    ]);
    expect(host.gameOvers()).toBe(2);
  });

  it('keeps the Save on the device only, checked against the Manifest', async () => {
    const host = setup();
    expect(await host.request('data.load')).toMatchObject({ ok: true, result: { data: null } });
    expect(await host.request('data.save', { data: { best: 3 } })).toMatchObject({
      ok: true,
      result: { bytes: 10, savedAt },
    });
    expect(host.device.get(gameId)).toBe('{"best":3}');
    expect(await host.request('data.load')).toMatchObject({
      ok: true,
      result: { data: { best: 3 } },
    });
    expect(await host.request('data.save', { data: { any: 'shape' } })).toMatchObject({
      ok: true,
    });
    expect(host.device.get(gameId)).toBe('{"any":"shape"}');
    await host.request('data.save', { data: { best: 3 } });
    expect(
      await host.request('data.save', { data: { best: 1, pad: 'x'.repeat(40) } }),
    ).toMatchObject({
      ok: false,
      error: { code: 'save_too_large' },
    });
    expect(host.device.get(gameId)).toBe('{"best":3}');
    expect(host.calls).toEqual([]);
  });

  it('refuses score submit with not_signed_in but reads leaderboards', async () => {
    const host = setup();
    expect(await host.request('score.submit', { score: 5 })).toMatchObject({
      ok: false,
      error: { code: 'not_signed_in', message: signInToSubmit },
    });
    expect(await host.request('leaderboard.top', { leaderboard: 'score' })).toMatchObject({
      ok: true,
    });
    expect(host.calls).toEqual([
      `getLeaderboard {"gameId":"${gameId}","leaderboard":"score","limit":10}`,
    ]);
  });

  it('refuses Save when the Manifest declares none', async () => {
    const host = setup({ data: { leaderboards: [] } });
    expect(await host.request('data.load')).toMatchObject({ error: { code: 'save_not_declared' } });
    expect(await host.request('data.save', { data: {} })).toMatchObject({
      error: { code: 'save_not_declared' },
    });
  });

  it('switches to the API as soon as the Player signs in', async () => {
    const host = setup();
    await host.request('data.save', { data: { best: 1 } });
    host.signIn();
    expect(await host.request('data.load')).toMatchObject({ result: { data: { best: 9 } } });
  });
});

describe('the Host bridge, guests', () => {
  it('becomes a guest on the first call that needs an identity, then plays as one', async () => {
    let guests = 0;
    let host: ReturnType<typeof setup> | undefined;
    host = setup({
      becomeGuest: async () => {
        guests += 1;
        host?.signIn();
      },
    });
    host.device.set(gameId, '{"best":4}');
    expect(await host.request('leaderboard.top', { leaderboard: 'score' })).toMatchObject({
      ok: true,
    });
    expect(guests).toBe(0);
    expect(await host.request('round.end', { score: 31 })).toMatchObject({
      ok: true,
      result: { status: 'ranked' },
    });
    expect(await host.request('player.current')).toMatchObject({ ok: true, result: you });
    expect(guests).toBe(1);
    expect(host.calls.at(-2)).toMatch(/^endRound /);
  });

  it('falls back to the Save on the device while the cloud has none', async () => {
    const host = setup({
      api: {
        submitScore: unused,
        getLeaderboard: unused,
        getGamePlayer: unused,
        endRound: unused,
        loadSave: async () => ({ data: null }),
        writeSave: unused,
        getStats: unused,
        incrementStat: unused,
      },
      becomeGuest: async () => undefined,
    });
    host.signIn();
    host.device.set(gameId, '{"best":4}');
    expect(await host.request('data.load')).toMatchObject({
      ok: true,
      result: { data: { best: 4 } },
    });
  });

  it('stays anonymous when a guest cannot be created', async () => {
    const host = setup({ becomeGuest: () => Promise.reject(new TypeError('offline')) });
    expect(await host.request('round.end', { score: 2 })).toMatchObject({
      ok: true,
      result: { status: 'unranked' },
    });
    expect(await host.request('leaderboards.upload', { score: 2 })).toMatchObject({
      ok: false,
      error: { code: 'not_signed_in' },
    });
  });
});

describe('guestIdentity', () => {
  it('creates one guest for concurrent callers and then reuses the stored token', async () => {
    let stored: string | undefined;
    let created = 0;
    const guest = guestIdentity(
      {
        read: () => stored,
        write: (token) => {
          stored = token;
        },
        clear: () => {
          stored = undefined;
        },
      },
      async () => {
        created += 1;
        return { token: `prg_${created}` };
      },
    );
    expect(guest.token()).toBeUndefined();
    expect(await Promise.all([guest.ensure(), guest.ensure()])).toEqual(['prg_1', 'prg_1']);
    expect(await guest.ensure()).toBe('prg_1');
    expect(guest.token()).toBe('prg_1');
    expect(created).toBe(1);
    await guest.forget();
    expect(guest.token()).toBeUndefined();
    expect(await guest.ensure()).toBe('prg_2');
  });
});

function storedGuest(token: string | undefined) {
  let value = token;
  const guest = guestIdentity(
    {
      read: () => value,
      write: (next) => {
        value = next;
      },
      clear: () => {
        value = undefined;
      },
    },
    unused,
  );
  return guest;
}

describe('handOverGuest', () => {
  it('merges the guest after sign-in and forgets its token', async () => {
    const guest = storedGuest('prg_1');
    const merged: string[] = [];
    const handed = await handOverGuest(
      guest,
      async (token) => {
        merged.push(token);
      },
      () => false,
    );
    expect([handed, merged, guest.token()]).toEqual([true, ['prg_1'], undefined]);
  });

  it('forgets a guest that is already gone and keeps one when the merge fails', async () => {
    const gone = storedGuest('prg_1');
    expect(
      await handOverGuest(
        gone,
        () => Promise.reject(new Error('gone')),
        () => true,
      ),
    ).toBe(true);
    expect(gone.token()).toBeUndefined();
    const kept = storedGuest('prg_2');
    expect(
      await handOverGuest(
        kept,
        () => Promise.reject(new TypeError('offline')),
        () => false,
      ),
    ).toBe(false);
    expect(kept.token()).toBe('prg_2');
    expect(await handOverGuest(storedGuest(undefined), unused, () => false)).toBe(false);
  });
});

describe('the Host bridge, sign-in', () => {
  const guestYou = { ...you, name: 'Guest 7F3A', signedIn: false, guest: true };

  it('signs a guest in through the Host and answers with the account', async () => {
    let account = false;
    const host = setup({
      signedIn: () => true,
      api: {
        submitScore: unused,
        getLeaderboard: unused,
        getGamePlayer: async () => (account ? you : guestYou),
        endRound: unused,
        loadSave: unused,
        writeSave: unused,
        getStats: unused,
        incrementStat: unused,
      },
      signIn: async () => {
        account = true;
        return true;
      },
    });
    expect(await host.request('player.signIn')).toMatchObject({ ok: true, result: you });
    expect(await host.bridge.playerChanged()).toEqual({
      sakuplay: 1,
      type: 'event',
      name: 'player.changed',
      player: you,
    });
  });

  it('answers at once when the Player already has an account', async () => {
    let asked = 0;
    const host = setup({
      signIn: async () => {
        asked += 1;
        return true;
      },
    });
    host.signIn();
    expect(await host.request('player.signIn')).toMatchObject({ ok: true, result: you });
    expect(asked).toBe(0);
  });

  it('refuses when the Host cannot sign in or the Player cancels', async () => {
    expect(await setup().request('player.signIn')).toMatchObject({
      ok: false,
      error: { code: 'sign_in_unavailable' },
    });
    const cancelled = setup({ signIn: async () => false });
    expect(await cancelled.request('player.signIn')).toMatchObject({
      ok: false,
      error: { code: 'sign_in_cancelled' },
    });
    expect(await cancelled.bridge.playerChanged()).toMatchObject({
      player: { id: null, signedIn: false },
    });
  });
});

describe('the Host bridge, protocol', () => {
  it('feeds gameOver to analytics and answers nothing', async () => {
    const host = setup();
    expect(await host.bridge.receive('{"sakuplay":1,"type":"gameOver"}')).toBeUndefined();
    expect(host.gameOvers()).toBe(1);
  });

  it('notifies the Host and acknowledges ready', async () => {
    let notifications = 0;
    const ready = () => {
      notifications += 1;
    };
    expect(await setup({ ready }).request('ready')).toMatchObject({ ok: true, result: {} });
    expect(notifications).toBe(1);
  });

  it('forwards validated startup progress without acknowledging it or marking readiness', async () => {
    const ready = vi.fn<() => void>();
    const loadingProgress = vi.fn<(fraction: number) => void>();
    const { bridge } = setup({ ready, loadingProgress });
    const notice = { sakuplay: 1, type: 'loadingProgress' };
    expect(await bridge.receive({ ...notice, fraction: 5 })).toBeUndefined();
    expect(await bridge.receive({ ...notice, fraction: 1 })).toBeUndefined();
    expect(loadingProgress).toHaveBeenCalledExactlyOnceWith(1);
    expect(ready).not.toHaveBeenCalled();
  });

  it('answers layout with the Host menu capsule rect', async () => {
    expect(await setup().request('layout')).toMatchObject({
      ok: true,
      result: { menu: { top: 55, left: 294, width: 88, height: 32 } },
    });
  });

  it('answers malformed requests and ignores foreign messages', async () => {
    const host = setup();
    expect(await host.request('score.submit', { score: 'lots' })).toMatchObject({
      ok: false,
      error: { code: 'invalid_request' },
    });
    expect(await host.bridge.receive('{"type":"gameOver"}')).toBeUndefined();
    expect(await host.bridge.receive('hello')).toBeUndefined();
    expect(host.gameOvers()).toBe(0);
  });

  it('builds a script that delivers the response as a message event', () => {
    const response: HostResponse = {
      sakuplay: 1,
      type: 'response',
      id: 'r1',
      ok: true,
      result: { q: "it's  " },
    };
    const delivered: unknown[] = [];
    const window = { dispatchEvent: (event: { data: unknown }) => delivered.push(event.data) };
    class MessageEvent {
      readonly data: unknown;
      constructor(_type: string, init: { data: unknown }) {
        this.data = init.data;
      }
    }
    new Function('window', 'MessageEvent', messageScript(response))(window, MessageEvent);
    expect(delivered.map((data) => JSON.parse(data as string))).toEqual([response]);
  });
});

describe('webViewRelay', () => {
  it('injects each response into the attached WebView and nothing once detached', async () => {
    const host = setup();
    const scripts: string[] = [];
    const relay = webViewRelay(host.bridge);
    relay.attach({ injectJavaScript: (script) => scripts.push(script) });
    await relay.message(JSON.stringify({ sakuplay: 1, type: 'ready', id: 'a' }));
    await relay.message('{"sakuplay":1,"type":"gameOver"}');
    expect(scripts).toEqual([
      messageScript({ sakuplay: 1, type: 'response', id: 'a', ok: true, result: {} }),
    ]);
    relay.push(playerChanged(you));
    expect(scripts.at(-1)).toBe(messageScript(playerChanged(you)));
    relay.attach(null);
    await relay.message(JSON.stringify({ sakuplay: 1, type: 'ready', id: 'b' }));
    relay.push(playerChanged(you));
    expect(scripts).toHaveLength(2);
  });
});

describe('the Host bridge, throttling', () => {
  it('refuses with rate_limited once the burst is spent, and refills over time', async () => {
    const host = setup({ limits: { maxInFlight: 8, burst: 3, perSecond: 2 } });
    const codes = async () => {
      const response = await host.request('player.current');
      return response?.ok ? 'ok' : response?.error.code;
    };
    expect([await codes(), await codes(), await codes(), await codes()]).toEqual([
      'ok',
      'ok',
      'ok',
      'rate_limited',
    ]);
    host.advance(500);
    expect(await codes()).toBe('ok');
    expect(await codes()).toBe('rate_limited');
  });

  it('caps the requests waiting on the API at once', async () => {
    const releases: (() => void)[] = [];
    const host = setup({
      limits: { maxInFlight: 2, burst: 100, perSecond: 100 },
      api: {
        submitScore: () => Promise.reject(new Error('unused')),
        getLeaderboard: (asked) =>
          new Promise((resolve) => {
            releases.push(() =>
              resolve({ leaderboard: asked.leaderboard, order: 'desc', players: 0, entries: [] }),
            );
          }),
        getGamePlayer: unused,
        endRound: unused,
        loadSave: () => Promise.reject(new Error('unused')),
        writeSave: () => Promise.reject(new Error('unused')),
        getStats: () => Promise.reject(new Error('unused')),
        incrementStat: () => Promise.reject(new Error('unused')),
      },
    });
    const top = () => host.request('leaderboard.top', { leaderboard: 'score' });
    const first = top();
    const second = top();
    expect(await top()).toMatchObject({ ok: false, error: { code: 'rate_limited' } });
    for (const release of releases) release();
    expect(await first).toMatchObject({ ok: true });
    expect(await second).toMatchObject({ ok: true });
    const third = top();
    releases.at(-1)?.();
    expect(await third).toMatchObject({ ok: true });
  });
});

function inOrder<T, R>(items: readonly T[], run: (item: T) => Promise<R>): Promise<R[]> {
  return items.reduce<Promise<R[]>>(
    async (done, item) => [...(await done), await run(item)],
    Promise.resolve([]),
  );
}

describe('the Host bridge, writing behind', () => {
  it('answers stat increments at once and sends one sum per key on the next flush', async () => {
    const host = setup();
    host.signIn();
    const values = await inOrder([1, 1, 2], async (by) => {
      const counted = await host.request('stats.increment', { key: 'coins', by });
      return counted?.ok ? (counted.result as { value: number }).value : counted;
    });
    expect(values).toEqual([4, 5, 7]);
    expect(await host.request('stats.get')).toMatchObject({ result: { stats: { coins: 7 } } });
    expect(host.calls).toEqual(['getStats']);
    expect(host.timers()).toEqual([30_000]);
    host.advance(30_000);
    await host.runDue();
    expect(host.calls).toEqual([
      'getStats',
      `incrementStat {"gameId":"${gameId}","key":"coins","by":4}`,
    ]);
  });

  it('writes the first Save at once and holds later ones for ten seconds, reading them back', async () => {
    const host = setup();
    host.signIn();
    await host.request('data.save', { data: { best: 1 } });
    host.advance(1_000);
    await host.request('data.save', { data: { best: 2 } });
    await host.request('data.save', { data: { best: 3 } });
    expect(await host.request('data.load')).toMatchObject({ result: { data: { best: 3 } } });
    expect(host.calls).toEqual(['writeSave {"best":1}']);
    expect(host.timers()).toEqual([9_000]);
    host.advance(9_000);
    await host.runDue();
    expect(host.calls).toEqual(['writeSave {"best":1}', 'writeSave {"best":3}']);
    host.advance(10_000);
    await host.request('data.save', { data: { best: 4 } });
    expect(host.calls.at(-1)).toBe('writeSave {"best":4}');
  });

  it('checks a Save against the Manifest schema before holding it', async () => {
    const host = setup({
      data: {
        save: {
          maxBytes: 64,
          schema: {
            type: 'object',
            properties: { best: { type: 'number' } },
            additionalProperties: false,
          },
        },
        leaderboards: [],
      },
    });
    host.signIn();
    await host.request('data.save', { data: { best: 1 } });
    expect(await host.request('data.save', { data: { best: 'lots' } })).toMatchObject({
      ok: false,
      error: { code: 'save_invalid' },
    });
    expect(await host.request('data.save', { data: { best: 2, cheat: true } })).toMatchObject({
      ok: false,
      error: { code: 'save_invalid' },
    });
    expect(await host.request('data.save', { data: { best: 2 } })).toMatchObject({ ok: true });
    expect(await host.request('data.load')).toMatchObject({ result: { data: { best: 2 } } });
    expect(host.calls).toEqual(['writeSave {"best":1}']);
  });

  it('writes every Save at once when the launch carries no Save schema', async () => {
    const host = setup({
      data: { save: { maxBytes: 32 }, leaderboards: [] },
    });
    host.signIn();
    await host.request('data.save', { data: { best: 1 } });
    await host.request('data.save', { data: { best: 2 } });
    expect(host.calls).toEqual(['writeSave {"best":1}', 'writeSave {"best":2}']);
    expect(host.timers()).toEqual([]);
  });

  it('flushes held Stats and Saves before ending a Round', async () => {
    const host = setup();
    host.signIn();
    await host.request('data.save', { data: { best: 1 } });
    await host.request('data.save', { data: { best: 2 } });
    await host.request('stats.increment', { key: 'coins', by: 1 });
    await host.request('round.end', { score: 5 });
    expect(host.calls).toEqual([
      'writeSave {"best":1}',
      'getStats',
      'writeSave {"best":2}',
      `incrementStat {"gameId":"${gameId}","key":"coins","by":1}`,
      `endRound {"gameId":"${gameId}","score":5,"top":5,"around":2,"leaderboard":"score"}`,
    ]);
  });

  it('never rate-limits stat increments or Saves the bridge holds', async () => {
    const host = setup({ limits: { maxInFlight: 8, burst: 1, perSecond: 0 } });
    host.signIn();
    const codes = await inOrder(
      Array.from({ length: 20 }, () => 1),
      async (by) => {
        const counted = await host.request('stats.increment', { key: 'coins', by });
        return counted?.ok;
      },
    );
    expect(codes.every(Boolean)).toBe(true);
  });

  it('keeps unsent increments and reports the failure when a held write cannot be sent', async () => {
    const failures: string[] = [];
    const sent: number[] = [];
    let offline = true;
    const host = setup({
      deferredFailed: (error) => failures.push(error.code),
      api: {
        submitScore: unused,
        getLeaderboard: unused,
        getGamePlayer: unused,
        endRound: unused,
        loadSave: unused,
        writeSave: unused,
        getStats: async () => ({ stats: { coins: 3 } }),
        incrementStat: async ({ key, by }) => {
          if (offline) throw new Error('offline');
          sent.push(by);
          return { key, value: 3 + by };
        },
      },
    });
    host.signIn();
    await host.request('stats.increment', { key: 'coins', by: 2 });
    host.advance(30_000);
    await host.runDue();
    expect(failures).toEqual(['network_error']);
    await host.request('stats.increment', { key: 'coins', by: 1 });
    offline = false;
    await host.bridge.flush();
    expect(sent).toEqual([3]);
    expect(await host.request('stats.get')).toMatchObject({ result: { stats: { coins: 6 } } });
  });
});

function deviceKept() {
  const calls: string[] = [];
  let save: unknown = { best: 2 };
  const stats: Record<string, number> = { coins: 1 };
  const local = {
    loadSave: async () => {
      calls.push('loadSave');
      return { data: save };
    },
    save: async (json: string, bytes: number) => {
      calls.push(`save ${json}`);
      save = JSON.parse(json) as unknown;
      return { bytes, savedAt };
    },
    readStats: async () => ({ ...stats }),
    increment: async (key: string, by: number) => {
      stats[key] = (stats[key] ?? 0) + by;
      return { key, value: stats[key] };
    },
    flush: async () => {
      calls.push('flush');
    },
  };
  return { calls, local };
}

describe('the Host bridge, with Game Data kept on the device', () => {
  it('answers Save and Stats from the device store and never calls the API for them', async () => {
    const { calls, local } = deviceKept();
    const host = setup({ local: () => local });
    host.signIn();
    expect(await host.request('data.load')).toMatchObject({ result: { data: { best: 2 } } });
    expect(await host.request('data.save', { data: { best: 5 } })).toMatchObject({
      result: { bytes: 10 },
    });
    expect(await host.request('data.load')).toMatchObject({ result: { data: { best: 5 } } });
    expect(await host.request('stats.increment', { key: 'coins', by: 2 })).toMatchObject({
      result: { key: 'coins', value: 3 },
    });
    expect(await host.request('stats.get')).toMatchObject({ result: { stats: { coins: 3 } } });
    expect(calls).toEqual(['loadSave', 'save {"best":5}', 'loadSave']);
    expect(host.calls).toEqual([]);
  });

  it('checks a Save against the Manifest before the device store sees it', async () => {
    const { calls, local } = deviceKept();
    const host = setup({ local: () => local });
    host.signIn();
    expect(await host.request('data.save', { data: 'x'.repeat(40) })).toMatchObject({
      error: { code: 'save_too_large' },
    });
    expect(calls).toEqual([]);
  });

  it('syncs the device store on flush and before a Round ends', async () => {
    const { calls, local } = deviceKept();
    const host = setup({ local: async () => local });
    host.signIn();
    await host.bridge.flush();
    await host.request('round.end', { score: 4 });
    expect(calls).toEqual(['flush', 'flush']);
  });

  it('uses the API as before when the Host has no store for this Player', async () => {
    const host = setup({ local: async () => undefined });
    host.signIn();
    expect(await host.request('data.load')).toMatchObject({ result: { data: { best: 9 } } });
    expect(host.calls).toEqual(['loadSave']);
  });
});
