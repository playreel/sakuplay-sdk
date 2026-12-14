import type {
  GameErrorCode,
  HostLayout,
  LeaderboardRange,
  LeaderboardTop,
  LoadingProgressNotice,
  Method,
  MethodParams,
  MethodResults,
  PlayerInfo,
  RoundResult,
  SaveStored,
  ScoreSubmitted,
  StatIncremented,
} from '@sakuplay/game-protocol';
import {
  leaderboardTopLimit,
  menuCapsule,
  parseHostEvent,
  parseHostResponse,
  signInTimeoutMs,
} from '@sakuplay/game-protocol';
import type { HostWindow, StyledDocument, Transport } from './transport.js';
import { detectTransport } from './transport.js';
import { sdkVersion } from './version.js';

export class SakuPlayError extends Error {
  readonly code: GameErrorCode;

  constructor(code: GameErrorCode, message: string) {
    super(message);
    this.name = 'SakuPlayError';
    this.code = code;
  }
}

export interface SakuPlay {
  readonly version: string;
  ready(): Promise<void>;
  loadingProgress(fraction: number): void;
  layout(): Promise<HostLayout>;
  gameOver(): void;
  player: {
    current(): Promise<PlayerInfo>;
    signIn(): Promise<PlayerInfo>;
    onChange(listener: (player: PlayerInfo) => void): () => void;
  };
  leaderboards: {
    upload(key: string | undefined, score: number): Promise<ScoreSubmitted>;
    entries(key: string, options?: EntriesOptions): Promise<LeaderboardTop>;
  };
  round: { end(result: RoundEnd): Promise<RoundResult> };
  score: { submit(score: number, leaderboard?: string): Promise<ScoreSubmitted> };
  leaderboard: { top(key: string, n?: number): Promise<LeaderboardTop> };
  data: {
    load<T = unknown>(): Promise<T | null>;
    save(data: unknown): Promise<SaveStored>;
  };
  stats: {
    get(): Promise<Record<string, number>>;
    increment(key: string, by?: number): Promise<StatIncremented>;
  };
}

export interface EntriesOptions {
  range?: LeaderboardRange;
  start?: number;
  count?: number;
}

export interface RoundEnd {
  score: number;
  leaderboard?: string;
  top?: number;
  around?: number;
}

export interface SakuPlayOptions {
  window?: () => HostWindow | undefined;
  transport?: Transport;
  timeoutMs?: number;
}

interface Pending {
  resolve(result: unknown): void;
  reject(error: SakuPlayError): void;
  timer: ReturnType<typeof setTimeout>;
}

export const defaultTimeoutMs = 10_000;
const loadingProgressIntervalMs = 100;

export function layoutProperties({ menu }: HostLayout): Record<string, string> {
  return {
    '--sakuplay-menu-top': `${menu.top}px`,
    '--sakuplay-menu-left': `${menu.left}px`,
    '--sakuplay-menu-width': `${menu.width}px`,
    '--sakuplay-menu-height': `${menu.height}px`,
    '--sakuplay-safe-top': `${menu.top + menu.height + menuCapsule.clearance}px`,
    '--sakuplay-safe-right': `calc(100vw - ${menu.left - menuCapsule.clearance}px)`,
  };
}

function applyLayout(document: StyledDocument | undefined, layout: HostLayout): void {
  if (!document) return;
  for (const [name, value] of Object.entries(layoutProperties(layout))) {
    document.documentElement.style.setProperty(name, value);
  }
}

function globalWindow(): HostWindow | undefined {
  return typeof window === 'undefined' ? undefined : (window as unknown as HostWindow);
}

export function createSakuPlay(options: SakuPlayOptions = {}): SakuPlay {
  const timeoutMs = options.timeoutMs ?? defaultTimeoutMs;
  const pending = new Map<string, Pending>();
  const prefix = Math.random().toString(36).slice(2, 8);
  let sequence = 0;
  let connected: Transport | undefined;
  let attempted = false;
  let readyCalled = false;
  let startupFraction = -1;
  let progressTimer: ReturnType<typeof setTimeout> | undefined;
  let progressSentAt = -Infinity;
  const listeners = new Set<(player: PlayerInfo) => void>();

  function connect(): Transport | undefined {
    if (attempted) return connected;
    attempted = true;
    const self = (options.window ?? globalWindow)();
    connected = options.transport ?? (self ? detectTransport(self) : undefined);
    if (!self || !connected) return connected;
    const transport = connected;
    self.addEventListener('message', (event) => {
      if (!transport.accepts(event.source)) return;
      const changed = parseHostEvent(event.data);
      if (changed) for (const listener of listeners) listener(changed.player);
      const response = parseHostResponse(event.data);
      const waiting = response && pending.get(response.id);
      if (!response || !waiting) return;
      pending.delete(response.id);
      clearTimeout(waiting.timer);
      if (response.ok) waiting.resolve(response.result);
      else waiting.reject(new SakuPlayError(response.error.code, response.error.message));
    });
    return connected;
  }

  function call<M extends Method>(
    method: M,
    params: MethodParams[M],
    waitMs = timeoutMs,
  ): Promise<MethodResults[M]> {
    const transport = connect();
    if (!transport) {
      return Promise.reject(
        new SakuPlayError(
          'no_host',
          'Not running inside a SakuPlay Host; Game Data is unavailable.',
        ),
      );
    }
    sequence += 1;
    const id = `${prefix}-${sequence}`;
    return new Promise<MethodResults[M]>((resolve, reject) => {
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new SakuPlayError('timeout', `The Host did not answer ${method} in ${waitMs} ms.`));
      }, waitMs);
      pending.set(id, { resolve: resolve as (result: unknown) => void, reject, timer });
      transport.send(JSON.stringify({ sakuplay: 1, type: method, id, params }));
    });
  }

  async function layout(): Promise<HostLayout> {
    const answered = await call('layout', {});
    applyLayout((options.window ?? globalWindow)()?.document, answered);
    return answered;
  }

  function sendLoadingProgress() {
    progressTimer = undefined;
    progressSentAt = performance.now();
    const notice: LoadingProgressNotice = {
      sakuplay: 1,
      type: 'loadingProgress',
      fraction: startupFraction,
    };
    connect()?.send(JSON.stringify(notice));
  }

  return {
    version: sdkVersion,
    async ready() {
      readyCalled = true;
      clearTimeout(progressTimer);
      await call('ready', {});
      layout().catch(() => undefined);
    },
    loadingProgress(fraction) {
      if (readyCalled || !Number.isFinite(fraction)) return;
      const clamped = Math.min(1, Math.max(0, fraction));
      if (clamped <= startupFraction) return;
      startupFraction = clamped;
      if (progressTimer !== undefined) return;
      const wait = loadingProgressIntervalMs - (performance.now() - progressSentAt);
      if (wait > 0) progressTimer = setTimeout(sendLoadingProgress, wait);
      else sendLoadingProgress();
    },
    layout,
    gameOver() {
      connect()?.send(JSON.stringify({ sakuplay: 1, type: 'gameOver' }));
    },
    player: {
      current: () => call('player.current', {}),
      signIn: () => call('player.signIn', {}, Math.max(timeoutMs, signInTimeoutMs)),
      onChange(listener) {
        connect();
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
    },
    leaderboards: {
      upload: (key, score) =>
        call('leaderboards.upload', key === undefined ? { score } : { score, leaderboard: key }),
      entries: (key, entries = {}) =>
        call('leaderboards.entries', {
          leaderboard: key,
          ...entries,
        } as MethodParams['leaderboards.entries']),
    },
    round: { end: (result) => call('round.end', result as MethodParams['round.end']) },
    score: {
      submit: (score, leaderboard) =>
        call('score.submit', leaderboard === undefined ? { score } : { score, leaderboard }),
    },
    leaderboard: {
      top: (key, n = leaderboardTopLimit.default) =>
        call('leaderboard.top', { leaderboard: key, limit: n }),
    },
    data: {
      load: async <T>() => (await call('data.load', {})).data as T | null,
      save: (data) => call('data.save', { data }),
    },
    stats: {
      get: async () => (await call('stats.get', {})).stats,
      increment: (key, by = 1) => call('stats.increment', { key, by }),
    },
  };
}
