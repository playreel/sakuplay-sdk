import { okResponse, playerChanged } from '@sakuplay/game-protocol';
import { describe, expect, it } from 'vitest';
import type { FrameWindow, GameBridge } from '../src/index.js';
import { windowRelay } from '../src/index.js';

const gameOrigin = 'https://games.sakuplay.test';

function frame() {
  const posted: [string, string][] = [];
  const window: FrameWindow = {
    postMessage(message, targetOrigin) {
      posted.push([message, targetOrigin]);
    },
  };
  return { window, posted };
}

const echo: GameBridge = {
  receive: async (raw) => {
    const { id, type } = JSON.parse(String(raw)) as { id: string; type: string };
    return type === 'gameOver' ? undefined : okResponse(id, { type });
  },
  playerChanged: async () => playerChanged({ id: null, name: null, signedIn: false, guest: false }),
  flush: async () => undefined,
};

const request = (type: string) => JSON.stringify({ sakuplay: 1, type, id: 'r1', params: {} });

describe('windowRelay', () => {
  it('pushes Host events to the attached frame only', () => {
    const game = frame();
    const relay = windowRelay(echo, gameOrigin);
    const event = playerChanged({ id: 'p', name: 'Bear', signedIn: true, guest: false });
    relay.push(event);
    relay.attach(game.window);
    relay.push(event);
    expect(game.posted).toEqual([[JSON.stringify(event), gameOrigin]]);
  });

  it('answers the attached frame on the Game origin only', async () => {
    const game = frame();
    const relay = windowRelay(echo, gameOrigin);
    relay.attach(game.window);
    await relay.message({ data: request('ready'), origin: gameOrigin, source: game.window });
    expect(game.posted).toEqual([
      [JSON.stringify(okResponse('r1', { type: 'ready' })), gameOrigin],
    ]);
  });

  it('ignores other windows, other origins and messages before a frame is attached', async () => {
    const game = frame();
    const other = frame();
    const relay = windowRelay(echo, gameOrigin);
    await relay.message({ data: request('ready'), origin: gameOrigin, source: game.window });
    relay.attach(game.window);
    await relay.message({ data: request('ready'), origin: gameOrigin, source: other.window });
    await relay.message({
      data: request('ready'),
      origin: 'https://evil.example',
      source: game.window,
    });
    expect(game.posted).toEqual([]);
    expect(other.posted).toEqual([]);
  });

  it('sends nothing for a message without a response', async () => {
    const game = frame();
    const relay = windowRelay(echo, gameOrigin);
    relay.attach(game.window);
    await relay.message({ data: request('gameOver'), origin: gameOrigin, source: game.window });
    expect(game.posted).toEqual([]);
  });

  it('drops a response when the frame was detached meanwhile', async () => {
    const game = frame();
    const relay = windowRelay(echo, gameOrigin);
    relay.attach(game.window);
    const answered = relay.message({
      data: request('ready'),
      origin: gameOrigin,
      source: game.window,
    });
    relay.attach(null);
    await answered;
    expect(game.posted).toEqual([]);
  });
});
