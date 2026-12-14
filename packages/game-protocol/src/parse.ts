import type {
  GameError,
  GameErrorCode,
  GameMessage,
  GameRequest,
  HostEvent,
  HostResponse,
  Method,
  PlayerInfo,
  MethodParams,
} from './messages.js';
import {
  isGameErrorCode,
  leaderboardStartLimit,
  leaderboardTopLimit,
  maxRequestIdLength,
  roundWindow,
  statStepLimit,
} from './messages.js';

type Fields = Record<string, unknown>;

export type LoadProgress = {
  type: 'load.progress';
  loaded: number;
  total: number;
  files: number;
  done: boolean;
  cached: boolean;
  listVersion?: string;
};

export type LoadMessage = LoadProgress | { type: 'load.error' };

export function parseLoadPlan(raw: unknown): { packageBytes: number; total: number } | undefined {
  const value = decoded(raw);
  if (value?.type !== 'load.plan') return undefined;
  const { packageBytes, total } = value;
  if (!isWhole(packageBytes, 0, Number.MAX_SAFE_INTEGER) || !isWhole(total, 0, packageBytes))
    return undefined;
  return { packageBytes, total };
}

export function parseStartupResourceBytes(raw: unknown): number | undefined {
  const value = decoded(raw);
  if (value?.type !== 'startup.resource') return undefined;
  return isWhole(value.bytes, 1, Number.MAX_SAFE_INTEGER) ? value.bytes : undefined;
}

export function parseLoadMessage(raw: unknown): LoadMessage | undefined {
  const value = decoded(raw);
  if (value?.type === 'load.error') return { type: 'load.error' };
  if (value?.type !== 'load.progress') return undefined;
  const { loaded, total, files, done, cached, listVersion } = value;
  if (
    !isWhole(total, 0, Number.MAX_SAFE_INTEGER) ||
    !isWhole(loaded, 0, total) ||
    !isWhole(files, 0, Number.MAX_SAFE_INTEGER) ||
    typeof done !== 'boolean' ||
    typeof cached !== 'boolean' ||
    (done && loaded !== total) ||
    (cached && !done)
  )
    return undefined;
  if (
    listVersion !== undefined &&
    (!done || typeof listVersion !== 'string' || !listVersion.trim())
  )
    return undefined;
  return {
    type: 'load.progress',
    loaded,
    total,
    files,
    done,
    cached,
    ...(listVersion === undefined ? {} : { listVersion }),
  };
}

function isFields(value: unknown): value is Fields {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function decoded(raw: unknown): Fields | undefined {
  if (typeof raw !== 'string') return isFields(raw) ? raw : undefined;
  try {
    const value: unknown = JSON.parse(raw);
    return isFields(value) ? value : undefined;
  } catch {
    return undefined;
  }
}

function isRequestId(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= maxRequestIdLength;
}

function isLeaderboardKey(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= 64;
}

function isWhole(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max;
}

function within(value: unknown, fallback: number, min: number, max: number): number | undefined {
  if (value === undefined) return fallback;
  return isWhole(value, min, max) ? value : undefined;
}

function scored(params: Fields): { score: number; leaderboard?: string } | undefined {
  const { score, leaderboard } = params;
  if (typeof score !== 'number' || !Number.isFinite(score)) return undefined;
  if (leaderboard === undefined) return { score };
  return isLeaderboardKey(leaderboard) ? { score, leaderboard } : undefined;
}

function entriesParams(params: Fields): MethodParams['leaderboards.entries'] | undefined {
  const { leaderboard, range = 'global' } = params;
  if (!isLeaderboardKey(leaderboard) || (range !== 'global' && range !== 'around'))
    return undefined;
  const fallback = range === 'around' ? roundWindow.around.default : leaderboardTopLimit.default;
  const count = within(params.count, fallback, 1, leaderboardTopLimit.max);
  const start = within(params.start, 1, 1, leaderboardStartLimit);
  if (count === undefined || start === undefined) return undefined;
  return { leaderboard, range, start, count };
}

function roundParams(params: Fields): MethodParams['round.end'] | undefined {
  const score = scored(params);
  const { top: topWindow, around: aroundWindow } = roundWindow;
  const top = within(params.top, topWindow.default, 0, topWindow.max);
  const around = within(params.around, aroundWindow.default, 0, aroundWindow.max);
  if (!score || top === undefined || around === undefined) return undefined;
  return { ...score, top, around };
}

function statParams(params: Fields): MethodParams['stats.increment'] | undefined {
  const { key } = params;
  const by = within(params.by, 1, 1, statStepLimit);
  return isLeaderboardKey(key) && by !== undefined ? { key, by } : undefined;
}

function requestParams(method: Method, params: Fields): GameRequest['params'] | undefined {
  if (method === 'ready' || method === 'layout' || method === 'data.load') return {};
  if (method === 'stats.get') return {};
  if (method === 'stats.increment') return statParams(params);
  if (method === 'player.current' || method === 'player.signIn') return {};
  if (method === 'data.save') return 'data' in params ? { data: params.data } : undefined;
  if (method === 'score.submit' || method === 'leaderboards.upload') return scored(params);
  if (method === 'leaderboards.entries') return entriesParams(params);
  if (method === 'round.end') return roundParams(params);
  const { leaderboard, limit } = params;
  if (!isLeaderboardKey(leaderboard)) return undefined;
  const checked = within(limit, leaderboardTopLimit.default, 1, leaderboardTopLimit.max);
  return checked === undefined ? undefined : { leaderboard, limit: checked };
}

const methods: ReadonlySet<string> = new Set<Method>([
  'ready',
  'layout',
  'score.submit',
  'leaderboard.top',
  'player.current',
  'player.signIn',
  'leaderboards.upload',
  'leaderboards.entries',
  'round.end',
  'data.load',
  'data.save',
  'stats.get',
  'stats.increment',
]);

function isMethod(value: unknown): value is Method {
  return typeof value === 'string' && methods.has(value);
}

export type ParsedGameMessage =
  | { kind: 'message'; message: GameMessage }
  | { kind: 'invalid'; id: string; error: GameError }
  | { kind: 'ignored' };

export function parseGameMessage(raw: unknown): ParsedGameMessage {
  const fields = decoded(raw);
  if (!fields || fields.sakuplay !== 1) return { kind: 'ignored' };
  if (fields.type === 'gameOver')
    return { kind: 'message', message: { sakuplay: 1, type: 'gameOver' } };
  if (fields.type === 'loadingProgress') {
    const { fraction } = fields;
    if (typeof fraction !== 'number' || !Number.isFinite(fraction) || fraction < 0 || fraction > 1)
      return { kind: 'ignored' };
    return { kind: 'message', message: { sakuplay: 1, type: 'loadingProgress', fraction } };
  }
  if (!isRequestId(fields.id)) return { kind: 'ignored' };
  const { id } = fields;
  if (!isMethod(fields.type)) {
    return {
      kind: 'invalid',
      id,
      error: { code: 'invalid_request', message: 'Unknown SDK call.' },
    };
  }
  const params = requestParams(fields.type, isFields(fields.params) ? fields.params : {});
  if (params === undefined) {
    return {
      kind: 'invalid',
      id,
      error: { code: 'invalid_request', message: `Malformed arguments to ${fields.type}.` },
    };
  }
  return {
    kind: 'message',
    message: { sakuplay: 1, type: fields.type, id, params } as GameRequest,
  };
}

function gameError(value: unknown): GameError {
  if (!isFields(value)) return { code: 'host_error', message: 'The Host sent no error.' };
  const code =
    typeof value.code === 'string' && isGameErrorCode(value.code) ? value.code : 'host_error';
  const fallback = typeof value.code === 'string' ? value.code : code;
  const message = typeof value.message === 'string' ? value.message : fallback;
  return { code, message };
}

export function parseHostResponse(raw: unknown): HostResponse | undefined {
  const fields = decoded(raw);
  if (!fields || fields.sakuplay !== 1 || fields.type !== 'response') return undefined;
  if (!isRequestId(fields.id)) return undefined;
  if (fields.ok === true) {
    return { sakuplay: 1, type: 'response', id: fields.id, ok: true, result: fields.result };
  }
  return {
    sakuplay: 1,
    type: 'response',
    id: fields.id,
    ok: false,
    error: gameError(fields.error),
  };
}

export function okResponse(id: string, result: unknown): HostResponse {
  return { sakuplay: 1, type: 'response', id, ok: true, result };
}

export function errorResponse(id: string, code: GameErrorCode, message: string): HostResponse {
  return { sakuplay: 1, type: 'response', id, ok: false, error: { code, message } };
}

export function toGameErrorCode(code: string): GameErrorCode {
  return isGameErrorCode(code) ? code : 'host_error';
}

export function playerChanged(player: PlayerInfo): HostEvent {
  return { sakuplay: 1, type: 'event', name: 'player.changed', player };
}

export function parseHostEvent(raw: unknown): HostEvent | undefined {
  const fields = decoded(raw);
  if (!fields || fields.sakuplay !== 1 || fields.type !== 'event') return undefined;
  if (fields.name !== 'player.changed' || !isFields(fields.player)) return undefined;
  return playerChanged(fields.player as unknown as PlayerInfo);
}
