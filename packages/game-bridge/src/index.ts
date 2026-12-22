import { checkSaveData, noSaveDeclared } from '@sakuplay/game-data';
import type {
  GameDataShape,
  GameErrorCode,
  GameRequest,
  HostEvent,
  HostLayout,
  HostResponse,
  LeaderboardRange,
  LeaderboardTop,
  PlayerInfo,
  RoundResult,
  SaveLoaded,
  SaveStored,
  ScoreSubmitted,
  StatIncremented,
  StatsRead,
} from '@sakuplay/game-protocol';
import {
  errorResponse,
  okResponse,
  parseGameMessage,
  playerChanged,
  toGameErrorCode,
} from '@sakuplay/game-protocol';
import { endRound, signedOutPlayer } from './rounds.js';
import type { Schedule, WriteBehindTiming } from './write-behind.js';
import { defaultWriteBehindTiming, timerSchedule, writeBehind } from './write-behind.js';

export interface GameDataApi {
  submitScore(request: {
    gameId: string;
    score: number;
    leaderboard?: string;
  }): Promise<ScoreSubmitted>;
  getLeaderboard(request: {
    gameId: string;
    leaderboard: string;
    limit: number;
    range?: LeaderboardRange;
    start?: number;
  }): Promise<LeaderboardTop>;
  getGamePlayer(request: { gameId: string }): Promise<PlayerInfo>;
  endRound(request: {
    gameId: string;
    score: number;
    leaderboard?: string;
    top: number;
    around: number;
  }): Promise<RoundResult>;
  loadSave(request: { gameId: string }): Promise<{ data?: unknown }>;
  writeSave(request: { gameId: string; data: unknown }): Promise<SaveStored>;
  getStats(request: { gameId: string }): Promise<StatsRead>;
  incrementStat(request: { gameId: string; key: string; by: number }): Promise<StatIncremented>;
}

export interface DeviceSaves {
  read(gameId: string): Promise<string | undefined>;
  write(gameId: string, json: string): Promise<void>;
}

export interface LocalGameData {
  loadSave(): Promise<SaveLoaded>;
  save(json: string, bytes: number): Promise<SaveStored>;
  readStats(): Promise<Record<string, number>>;
  increment(key: string, by: number): Promise<StatIncremented>;
  flush(): Promise<void>;
}

export interface DescribedError {
  code: string;
  message: string;
}

export interface GameBridgeConfig {
  gameId: string;
  data: GameDataShape;
  signedIn(): boolean;
  api: GameDataApi;
  device: DeviceSaves;
  local?(): LocalGameData | undefined | Promise<LocalGameData | undefined>;
  now(): Date;
  describeError(error: unknown): DescribedError;
  ready?(): void;
  loadingProgress?(fraction: number): void;
  gameOver(): void;
  layout(): HostLayout;
  becomeGuest?(): Promise<unknown>;
  signIn?(): Promise<boolean>;
  limits?: BridgeLimits;
  timing?: WriteBehindTiming;
  schedule?: Schedule;
  deferredFailed?(error: DescribedError): void;
}

export interface BridgeLimits {
  maxInFlight: number;
  burst: number;
  perSecond: number;
}

export const defaultBridgeLimits: BridgeLimits = { maxInFlight: 8, burst: 30, perSecond: 2 };

const answeredLocally = new Set<GameRequest['type']>([
  'ready',
  'layout',
  'stats.increment',
  'data.save',
]);

export interface GameBridge {
  receive(raw: unknown): Promise<HostResponse | undefined>;
  playerChanged(): Promise<HostEvent>;
  flush(): Promise<void>;
}

class Refused extends Error {
  readonly code: GameErrorCode;

  constructor(code: GameErrorCode, message: string) {
    super(message);
    this.code = code;
  }
}

function unknownRequest(request: never): Promise<unknown> {
  return Promise.reject(new Error(`unhandled SDK call ${JSON.stringify(request)}`));
}

export const signInToSubmit = 'Sign in to SakuPlay to put scores on the leaderboard.';
export const signInToCount = 'Sign in to SakuPlay to keep stats.';
export const signInUnavailable = 'This SakuPlay Host cannot sign a Player in from a Game.';
export const signInCancelled = 'The Player closed sign-in without signing in.';

function parsedDeviceSave(json: string | undefined): unknown {
  if (json === undefined) return null;
  try {
    return JSON.parse(json) as unknown;
  } catch {
    return null;
  }
}

export function createGameBridge(config: GameBridgeConfig): GameBridge {
  const { gameId } = config;
  const writes = writeBehind({
    gameId,
    api: config.api,
    now: config.now,
    schedule: config.schedule ?? timerSchedule,
    timing: config.timing ?? defaultWriteBehindTiming,
    deferredFailed: (error) => config.deferredFailed?.(config.describeError(error)),
  });

  async function local(): Promise<LocalGameData | undefined> {
    try {
      return await config.local?.();
    } catch {
      return undefined;
    }
  }

  async function flush(): Promise<void> {
    const results = await Promise.allSettled([
      writes.flush(),
      local().then((kept) => kept?.flush()),
    ]);
    for (const result of results) {
      if (result.status === 'rejected') {
        config.deferredFailed?.(config.describeError(result.reason));
      }
    }
  }

  async function identified(): Promise<boolean> {
    if (config.signedIn() || !config.becomeGuest) return config.signedIn();
    try {
      await config.becomeGuest();
    } catch {
      return false;
    }
    return config.signedIn();
  }

  async function deviceSave(): Promise<SaveLoaded> {
    if (!config.data.save) {
      throw new Refused('save_not_declared', noSaveDeclared);
    }
    return { data: parsedDeviceSave(await config.device.read(gameId)) };
  }

  async function loadSave(): Promise<SaveLoaded> {
    if (!config.signedIn()) return deviceSave();
    const queued = writes.pendingSave();
    if (queued) return queued;
    const kept = config.data.save?.schema ? await local() : undefined;
    const loaded = kept ? await kept.loadSave() : await config.api.loadSave({ gameId });
    if (loaded.data !== undefined && loaded.data !== null) return { data: loaded.data };
    return config.becomeGuest ? deviceSave() : { data: null };
  }

  async function writeSave(data: unknown): Promise<SaveStored> {
    const checked = checkSaveData(config.data, data);
    if (!checked.ok) throw new Refused(checked.refusal.code, checked.refusal.message);
    if (await identified()) {
      if (!config.data.save?.schema) return config.api.writeSave({ gameId, data });
      const kept = await local();
      return kept
        ? kept.save(checked.value.json, checked.value.bytes)
        : writes.save(data, checked.value.bytes);
    }
    await config.device.write(gameId, checked.value.json);
    return { bytes: checked.value.bytes, savedAt: config.now().toISOString() };
  }

  async function currentPlayer(): Promise<PlayerInfo> {
    return (await identified()) ? config.api.getGamePlayer({ gameId }) : signedOutPlayer;
  }

  async function signIn(): Promise<PlayerInfo> {
    if (config.signedIn()) {
      const current = await config.api.getGamePlayer({ gameId });
      if (current.signedIn) return current;
    }
    if (!config.signIn) throw new Refused('sign_in_unavailable', signInUnavailable);
    if (!(await config.signIn())) throw new Refused('sign_in_cancelled', signInCancelled);
    return config.api.getGamePlayer({ gameId });
  }

  function answer(request: GameRequest): Promise<unknown> {
    switch (request.type) {
      case 'ready':
        config.ready?.();
        return Promise.resolve({});
      case 'layout':
        return Promise.resolve(config.layout());
      case 'score.submit':
      case 'leaderboards.upload':
        return identified().then((known) => {
          if (!known) throw new Refused('not_signed_in', signInToSubmit);
          return config.api.submitScore({ gameId, ...request.params });
        });
      case 'leaderboard.top':
        return config.api.getLeaderboard({ gameId, ...request.params });
      case 'leaderboards.entries': {
        const { leaderboard, range, start, count } = request.params;
        return config.api.getLeaderboard({ gameId, leaderboard, range, start, limit: count });
      }
      case 'player.current':
        return currentPlayer();
      case 'player.signIn':
        return signIn();
      case 'round.end':
        config.gameOver();
        return identified().then(async (known) => {
          if (known) await flush();
          return endRound(
            {
              gameId,
              data: config.data,
              signedIn: known,
              api: config.api,
              offline: (error) => config.describeError(error).code === 'network_error',
              undeclared: (leaderboard) =>
                new Refused(
                  'leaderboard_not_declared',
                  leaderboard === undefined
                    ? 'The Manifest declares no leaderboards.'
                    : `The Manifest declares no leaderboard "${leaderboard}".`,
                ),
            },
            request.params,
          );
        });
      case 'data.load':
        return loadSave();
      case 'data.save':
        return writeSave(request.params.data);
      case 'stats.get':
      case 'stats.increment':
        return identified().then(async (known): Promise<unknown> => {
          if (!known) throw new Refused('not_signed_in', signInToCount);
          const stats = (await local()) ?? writes;
          return request.type === 'stats.get'
            ? stats.readStats().then((read) => ({ stats: read }))
            : stats.increment(request.params.key, request.params.by);
        });
      default:
        return unknownRequest(request);
    }
  }

  const limits = config.limits ?? defaultBridgeLimits;
  let inFlight = 0;
  let tokens = limits.burst;
  let refilledAt = config.now().getTime();

  function admit(): boolean {
    const now = config.now().getTime();
    tokens = Math.min(limits.burst, tokens + ((now - refilledAt) / 1000) * limits.perSecond);
    refilledAt = now;
    if (inFlight >= limits.maxInFlight || tokens < 1) return false;
    tokens -= 1;
    return true;
  }

  async function answered(request: GameRequest): Promise<HostResponse> {
    if (!answeredLocally.has(request.type) && !admit()) {
      return errorResponse(request.id, 'rate_limited', 'Too many SDK calls; slow down and retry.');
    }
    inFlight += 1;
    try {
      return okResponse(request.id, await answer(request));
    } catch (error) {
      if (error instanceof Refused) return errorResponse(request.id, error.code, error.message);
      const described = config.describeError(error);
      return errorResponse(request.id, toGameErrorCode(described.code), described.message);
    } finally {
      inFlight -= 1;
    }
  }

  return {
    async receive(raw) {
      const parsed = parseGameMessage(raw);
      if (parsed.kind === 'ignored') return undefined;
      if (parsed.kind === 'invalid')
        return errorResponse(parsed.id, parsed.error.code, parsed.error.message);
      const { message } = parsed;
      if (message.type === 'gameOver') {
        config.gameOver();
        return undefined;
      }
      if (message.type === 'loadingProgress') {
        config.loadingProgress?.(message.fraction);
        return undefined;
      }
      return answered(message);
    },
    flush,
    async playerChanged() {
      writes.forgetIdentity();
      if (!config.signedIn()) return playerChanged(signedOutPlayer);
      try {
        return playerChanged(await config.api.getGamePlayer({ gameId }));
      } catch {
        return playerChanged({ ...signedOutPlayer, signedIn: true });
      }
    },
  };
}

export type { HostEvent, HostLayout, HostResponse, MenuRect } from '@sakuplay/game-protocol';
export { capsuleRect, menuCapsule } from '@sakuplay/game-protocol';
export type { FrameMessage, FrameWindow, WindowRelay } from './window-relay.js';
export { windowRelay } from './window-relay.js';
export type { Guest, GuestStore } from './guest.js';
export { guestIdentity, handOverGuest } from './guest.js';
export {
  gameScope,
  isGameMessageSource,
  isGameUrl,
  gameLoaderUrl,
  gamePredownloadUrl,
  isGameLoaderUrl,
} from './game-url.js';
export type { LoadProgressState, LoadProgressStore } from './load-progress.js';
export type { LoadView } from './load-progress.js';
export { createLoadProgress, loadView, megabytes, startupRevealDelayMs } from './load-progress.js';

export interface ScriptTarget {
  injectJavaScript(script: string): void;
}

export interface WebViewRelay {
  attach(target: ScriptTarget | null): void;
  message(data: unknown): Promise<void>;
  push(event: HostEvent): void;
}

export function webViewRelay(bridge: GameBridge): WebViewRelay {
  let target: ScriptTarget | null = null;
  return {
    attach(next) {
      target = next;
    },
    async message(data) {
      const response = await bridge.receive(data);
      if (response) target?.injectJavaScript(messageScript(response));
    },
    push(event) {
      target?.injectJavaScript(messageScript(event));
    },
  };
}

export function messageScript(message: HostResponse | HostEvent): string {
  const data = JSON.stringify(JSON.stringify(message));
  return `window.dispatchEvent(new MessageEvent('message', { data: ${data} }));true;`;
}
