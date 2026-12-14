import type { GameLaunch } from '@sakuplay/api-client';
import { createClient } from '@sakuplay/api-client';
import { describe, expect, it } from 'vitest';
import { describeApiError, hostBridge } from '../src/api-client.js';

type Send = (input: string | URL | Request, init?: RequestInit) => Promise<Response>;

function withBearer(send: Send, accessToken: () => string | undefined): Send {
  return (input, init) => {
    const token = accessToken();
    if (!token) return send(input, init);
    const headers = new Headers(init?.headers);
    headers.set('authorization', `Bearer ${token}`);
    return send(input, { ...init, headers });
  };
}

const apiUrl = 'https://api.sakuplay.test';
const gameId = 'k3v7q2mxabpd';

const launch: GameLaunch = {
  gameId,
  token: 'v1.launch',
  gameUrl: `https://games.sakuplay.test/${gameId}/?t=v1.launch`,
  expiresAt: '2026-11-23T00:05:00.000Z',
  dataUse: 'player',
  data: {
    save: { maxBytes: 100, schema: { type: 'object' } },
    leaderboards: [{ key: 'score', order: 'desc' }],
  },
};

interface Sent {
  method: string;
  path: string;
  authorization: string | null;
  body: unknown;
}

function setup(reply: (sent: Sent) => Response | Promise<Response>, accessToken?: string) {
  const sent: Sent[] = [];
  const device = new Map<string, string>();
  let gameOvers = 0;
  const client = createClient({
    baseUrl: apiUrl,
    token: 'anonymous',
    fetch: withBearer(
      async (input, init) => {
        const request = new Request(input, init);
        const text = await request.text();
        const entry = {
          method: request.method,
          path: new URL(request.url).pathname,
          authorization: request.headers.get('authorization'),
          body: text ? (JSON.parse(text) as unknown) : undefined,
        };
        sent.push(entry);
        return reply(entry);
      },
      () => accessToken,
    ),
  });
  const bridge = hostBridge(launch, {
    client,
    device: {
      read: async (id) => device.get(id),
      write: async (id, json) => {
        device.set(id, json);
      },
    },
    signedIn: () => accessToken !== undefined,
    gameOver: () => {
      gameOvers += 1;
    },
    layout: () => ({ menu: { top: 8, left: 294, width: 88, height: 32 } }),
    now: () => new Date('2026-11-23T00:00:00.000Z'),
  });
  const send = (type: string, params: unknown = {}) =>
    bridge.receive(JSON.stringify({ sakuplay: 1, type, id: 'r1', params }));
  return { sent, device, send, gameOvers: () => gameOvers };
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

describe('the Host bridge over the API client', () => {
  it("calls the API with the Player's bearer and gives the Game only the result", async () => {
    const host = setup(
      () => json({ leaderboard: 'score', score: 90, best: 120, rank: 2 }),
      'player-access-token',
    );
    const response = await host.send('score.submit', { score: 90 });
    expect(host.sent).toEqual([
      {
        method: 'POST',
        path: `/games/${gameId}/scores`,
        authorization: 'Bearer player-access-token',
        body: { score: 90 },
      },
    ]);
    expect(response).toEqual({
      sakuplay: 1,
      type: 'response',
      id: 'r1',
      ok: true,
      result: { leaderboard: 'score', score: 90, best: 120, rank: 2 },
    });
    expect(JSON.stringify(response)).not.toContain('player-access-token');
  });

  it("loads and saves a signed-in Player's Save through the API", async () => {
    const host = setup(
      (sent) =>
        sent.method === 'GET'
          ? json({ data: { best: 7 }, bytes: 10, savedAt: '2026-11-22T00:00:00.000Z' })
          : json({ bytes: 10, savedAt: '2026-11-23T00:00:00.000Z' }),
      'token',
    );
    expect(await host.send('data.load')).toMatchObject({ ok: true, result: { data: { best: 7 } } });
    expect(await host.send('data.save', { data: { best: 8 } })).toMatchObject({
      ok: true,
      result: { bytes: 10 },
    });
    expect(host.sent.map(({ method, path, body }) => ({ method, path, body }))).toEqual([
      { method: 'GET', path: `/games/${gameId}/save`, body: undefined },
      { method: 'PUT', path: `/games/${gameId}/save`, body: { data: { best: 8 } } },
    ]);
    expect(host.device.size).toBe(0);
  });

  it("returns the API's coded refusal to the Game", async () => {
    const host = setup(
      () => json({ code: 'save_too_large', message: 'The Save is 70000 bytes' }, 413),
      'token',
    );
    expect(await host.send('data.save', { data: { big: true } })).toMatchObject({
      ok: false,
      error: { code: 'save_too_large', message: 'The Save is 70000 bytes' },
    });
  });

  it('keeps an anonymous Save on the device and reads leaderboards without a bearer', async () => {
    const host = setup(() => json({ leaderboard: 'score', order: 'desc', entries: [] }));
    expect(await host.send('data.save', { data: { best: 2 } })).toMatchObject({ ok: true });
    expect(host.device.get(gameId)).toBe('{"best":2}');
    expect(await host.send('score.submit', { score: 2 })).toMatchObject({
      ok: false,
      error: { code: 'not_signed_in' },
    });
    expect(await host.send('leaderboard.top', { leaderboard: 'score', limit: 3 })).toMatchObject({
      ok: true,
    });
    expect(host.sent).toEqual([
      {
        method: 'GET',
        path: `/games/${gameId}/leaderboards/score`,
        authorization: 'Bearer anonymous',
        body: undefined,
      },
    ]);
  });

  it('feeds gameOver to analytics only', async () => {
    const host = setup(() => json({}));
    expect(await host.send('gameOver')).toBeUndefined();
    expect(host.gameOvers()).toBe(1);
    expect(host.sent).toEqual([]);
  });
});

describe('describeApiError', () => {
  it('names offline failures network_error', () => {
    expect(describeApiError(new TypeError('fetch failed'))).toEqual({
      code: 'network_error',
      message: 'SakuPlay is offline; try again.',
    });
    expect(describeApiError(new Error('boom'))).toEqual({ code: 'host_error', message: 'boom' });
  });
});
