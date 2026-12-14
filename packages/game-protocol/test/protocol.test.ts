import { describe, expect, it } from 'vitest';
import {
  capsuleRect,
  errorResponse,
  okResponse,
  parseGameMessage,
  parseHostEvent,
  parseHostResponse,
  playerChanged,
  toGameErrorCode,
} from '../src/index.js';

function parsedParams(type: string, given: unknown) {
  const parsed = parseGameMessage({ sakuplay: 1, type, id: 'r', params: given });
  return parsed.kind === 'message' && 'params' in parsed.message ? parsed.message.params : parsed;
}

describe('Game → Host messages', () => {
  it('parses each SDK request from a JSON string or an object', () => {
    expect(
      parseGameMessage('{"sakuplay":1,"type":"score.submit","id":"r1","params":{"score":12}}'),
    ).toEqual({
      kind: 'message',
      message: { sakuplay: 1, type: 'score.submit', id: 'r1', params: { score: 12 } },
    });
    expect(
      parseGameMessage({
        sakuplay: 1,
        type: 'leaderboard.top',
        id: 'r2',
        params: { leaderboard: 'score' },
      }),
    ).toEqual({
      kind: 'message',
      message: {
        sakuplay: 1,
        type: 'leaderboard.top',
        id: 'r2',
        params: { leaderboard: 'score', limit: 10 },
      },
    });
    expect(
      parseGameMessage({ sakuplay: 1, type: 'data.save', id: 'r3', params: { data: null } }),
    ).toEqual({
      kind: 'message',
      message: { sakuplay: 1, type: 'data.save', id: 'r3', params: { data: null } },
    });
    expect(parseGameMessage({ sakuplay: 1, type: 'ready', id: 'r4' })).toMatchObject({
      kind: 'message',
      message: { type: 'ready', params: {} },
    });
    expect(parseGameMessage({ sakuplay: 1, type: 'layout', id: 'r5' })).toMatchObject({
      kind: 'message',
      message: { type: 'layout', params: {} },
    });
  });

  it('fills the defaults of the player, leaderboard and round calls', () => {
    expect(parsedParams('player.current', undefined)).toEqual({});
    expect(parsedParams('player.signIn', { extra: 1 })).toEqual({});
    expect(parsedParams('leaderboards.upload', { score: 3, leaderboard: 'time' })).toEqual({
      score: 3,
      leaderboard: 'time',
    });
    expect(parsedParams('leaderboards.entries', { leaderboard: 'score' })).toEqual({
      leaderboard: 'score',
      range: 'global',
      start: 1,
      count: 10,
    });
    expect(parsedParams('leaderboards.entries', { leaderboard: 'score', range: 'around' })).toEqual(
      {
        leaderboard: 'score',
        range: 'around',
        start: 1,
        count: 2,
      },
    );
    expect(parsedParams('round.end', { score: 31 })).toEqual({ score: 31, top: 5, around: 2 });
    expect(parsedParams('round.end', { score: 31, top: 0, around: 10 })).toEqual({
      score: 31,
      top: 0,
      around: 10,
    });
  });

  it('refuses out-of-range player, leaderboard and round arguments', () => {
    for (const [type, given] of [
      ['leaderboards.entries', { leaderboard: 'score', range: 'friends' }],
      ['leaderboards.entries', { leaderboard: 'score', count: 0 }],
      ['leaderboards.entries', { leaderboard: 'score', start: 0 }],
      ['leaderboards.upload', { score: Number.POSITIVE_INFINITY }],
      ['round.end', { score: 1, top: 26 }],
      ['round.end', { score: 1, around: 1.5 }],
      ['round.end', {}],
    ] as const) {
      expect(parseGameMessage({ sakuplay: 1, type, id: 'r', params: given })).toMatchObject({
        kind: 'invalid',
        error: { code: 'invalid_request' },
      });
    }
  });

  it('parses gameOver as a notice without an id', () => {
    expect(parseGameMessage('{"sakuplay":1,"type":"gameOver"}')).toEqual({
      kind: 'message',
      message: { sakuplay: 1, type: 'gameOver' },
    });
  });

  it('parses loadingProgress only for versioned, finite fractions from zero to one', () => {
    const notice = { sakuplay: 1, type: 'loadingProgress' };
    for (const fraction of [0, 0.5, 1]) {
      const message = { ...notice, fraction };
      expect(parseGameMessage(JSON.stringify(message))).toEqual({ kind: 'message', message });
    }
    for (const fraction of [-0.1, 1.1, NaN, Infinity, '0.5', null, undefined]) {
      expect(parseGameMessage({ ...notice, fraction })).toEqual({ kind: 'ignored' });
    }
    expect(parseGameMessage({ ...notice, sakuplay: 2, fraction: 0.5 })).toEqual({
      kind: 'ignored',
    });
  });

  it('answers malformed arguments with invalid_request for that id', () => {
    for (const params of [{ score: 'high' }, { score: Number.NaN }, { score: 1, leaderboard: 3 }]) {
      expect(
        parseGameMessage({ sakuplay: 1, type: 'score.submit', id: 'r', params }),
      ).toMatchObject({
        kind: 'invalid',
        id: 'r',
        error: { code: 'invalid_request' },
      });
    }
    expect(
      parseGameMessage({
        sakuplay: 1,
        type: 'leaderboard.top',
        id: 'r',
        params: { leaderboard: 'score', limit: 101 },
      }),
    ).toMatchObject({ kind: 'invalid' });
    expect(parseGameMessage({ sakuplay: 1, type: 'data.save', id: 'r', params: {} })).toMatchObject(
      {
        kind: 'invalid',
      },
    );
    expect(parseGameMessage({ sakuplay: 1, type: 'stats.reset', id: 'r' })).toMatchObject({
      kind: 'invalid',
      error: { code: 'invalid_request', message: 'Unknown SDK call.' },
    });
  });

  it('parses stats calls, defaulting a counter step to 1', () => {
    expect(
      parseGameMessage({ sakuplay: 1, type: 'stats.increment', id: 's', params: { key: 'coins' } }),
    ).toEqual({
      kind: 'message',
      message: {
        sakuplay: 1,
        type: 'stats.increment',
        id: 's',
        params: { key: 'coins', by: 1 },
      },
    });
    expect(parseGameMessage({ sakuplay: 1, type: 'stats.get', id: 'g' })).toMatchObject({
      kind: 'message',
      message: { type: 'stats.get', params: {} },
    });
    for (const params of [{}, { key: 'coins', by: 0 }, { key: 'coins', by: 1.5 }, { key: '' }]) {
      expect(
        parseGameMessage({ sakuplay: 1, type: 'stats.increment', id: 's', params }),
      ).toMatchObject({ kind: 'invalid', error: { code: 'invalid_request' } });
    }
  });

  it('ignores anything that is not a v1 SakuPlay message', () => {
    for (const raw of [
      'not json',
      '[1]',
      '{"type":"gameOver"}',
      { sakuplay: 2, type: 'gameOver' },
      7,
    ]) {
      expect(parseGameMessage(raw)).toEqual({ kind: 'ignored' });
    }
    expect(parseGameMessage({ sakuplay: 1, type: 'ready', id: 'x'.repeat(65) })).toEqual({
      kind: 'ignored',
    });
  });
});

describe('Host → Game events', () => {
  it('carries player.changed and ignores anything else', () => {
    const player = { id: 'p', name: 'Bear', signedIn: true, guest: false };
    expect(parseHostEvent(JSON.stringify(playerChanged(player)))).toEqual(playerChanged(player));
    expect(parseHostEvent({ sakuplay: 1, type: 'event', name: 'other', player })).toBeUndefined();
    expect(parseHostEvent(okResponse('r1', {}))).toBeUndefined();
  });
});

describe('Host → Game responses', () => {
  it('round-trips results and coded errors', () => {
    expect(parseHostResponse(JSON.stringify(okResponse('r1', { best: 3 })))).toEqual(
      okResponse('r1', { best: 3 }),
    );
    expect(parseHostResponse(errorResponse('r2', 'save_too_large', 'Too big'))).toEqual(
      errorResponse('r2', 'save_too_large', 'Too big'),
    );
  });

  it('maps an unknown error code to host_error', () => {
    expect(
      parseHostResponse({
        sakuplay: 1,
        type: 'response',
        id: 'r',
        ok: false,
        error: { code: 'teapot' },
      }),
    ).toEqual(errorResponse('r', 'host_error', 'teapot'));
    expect(toGameErrorCode('teapot')).toBe('host_error');
    expect(toGameErrorCode('rate_limited')).toBe('rate_limited');
    expect(toGameErrorCode('save_invalid')).toBe('save_invalid');
  });

  it('ignores messages that are not responses', () => {
    expect(parseHostResponse({ sakuplay: 1, type: 'gameOver' })).toBeUndefined();
    expect(parseHostResponse('{"sakuplay":1,"type":"response"}')).toBeUndefined();
  });
});

describe('menu capsule', () => {
  it('sits in the top-right corner below the safe area', () => {
    expect(capsuleRect(390, 47)).toEqual({ top: 55, left: 294, width: 88, height: 32 });
  });
});
