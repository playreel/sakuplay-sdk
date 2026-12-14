import type { LoadMessage, LoadProgress } from '@sakuplay/game-protocol';
import { parseLoadMessage, parseStartupResourceBytes } from '@sakuplay/game-protocol';

export interface LoadProgressState {
  loaded: number;
  total: number;
  cached: boolean;
  done: boolean;
  error: boolean;
  startup?: { fraction: number };
}

export const initialLoadProgress: LoadProgressState = {
  loaded: 0,
  total: 0,
  cached: false,
  done: false,
  error: false,
};

export function reduceLoadProgress(
  state: LoadProgressState,
  message: LoadMessage,
): LoadProgressState {
  if (state.done || state.error) return state;
  if (message.type === 'load.error') return { ...state, error: true };
  const { loaded, total, done, cached } = message;
  if (loaded < state.loaded || (state.total !== 0 && total !== state.total)) return state;
  return { loaded, total, done, cached, error: false };
}

export const startupRevealDelayMs = 400;
const maxEstimatedStartup = 0.9;

export function createLoadProgress(onDone: (message: LoadProgress) => void, startupTotal?: number) {
  let state = initialLoadProgress;
  let sdkFraction: number | undefined;
  let estimatedFraction: number | undefined;
  let canReveal = false;
  let finished = false;
  let revealTimer: ReturnType<typeof setTimeout> | undefined;
  const listeners = new Set<() => void>();
  function change(next: LoadProgressState) {
    if (state === next) return;
    state = next;
    for (const listener of listeners) listener();
  }
  function showStartup() {
    const reported = sdkFraction ?? estimatedFraction;
    if (!canReveal || finished || reported === undefined) return;
    const fraction = Math.max(reported, state.startup?.fraction ?? 0);
    if (state.startup?.fraction === fraction) return;
    change({ ...state, startup: { fraction } });
  }
  const cancelReveal = () => clearTimeout(revealTimer);
  return {
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    snapshot: () => state,
    reset() {
      cancelReveal();
      sdkFraction = undefined;
      estimatedFraction = undefined;
      canReveal = false;
      finished = false;
      change(initialLoadProgress);
    },
    beginStartup() {
      if (startupTotal === undefined || finished) return undefined;
      cancelReveal();
      revealTimer = setTimeout(() => {
        canReveal = true;
        showStartup();
      }, startupRevealDelayMs);
      return cancelReveal;
    },
    finishStartup(completed = true) {
      cancelReveal();
      const completeBar = !finished && completed && state.startup && state.startup.fraction !== 1;
      finished = true;
      if (completeBar) change({ ...state, startup: { fraction: 1 } });
      return sdkFraction !== undefined;
    },
    reportStartup(fraction: number) {
      if (finished || (sdkFraction !== undefined && fraction <= sdkFraction)) return;
      sdkFraction = fraction;
      showStartup();
    },
    receiveStartupResources(raw: unknown) {
      if (finished || sdkFraction !== undefined || startupTotal === undefined || startupTotal <= 0)
        return false;
      const bytes = parseStartupResourceBytes(raw);
      if (bytes === undefined) return false;
      const fraction = Math.min(maxEstimatedStartup, bytes / startupTotal);
      if (estimatedFraction === undefined || fraction > estimatedFraction) {
        estimatedFraction = fraction;
        showStartup();
      }
      return true;
    },
    receive(raw: unknown) {
      const message = parseLoadMessage(raw);
      if (!message) return false;
      const next = reduceLoadProgress(state, message);
      if (next !== state && message.type === 'load.progress' && message.done) onDone(message);
      change(next);
      return true;
    },
  };
}

export type LoadProgressStore = ReturnType<typeof createLoadProgress>;

export type LoadView =
  | {
      kind: 'download';
      fraction: number;
      percent: number;
      loadedMb: string;
      totalMb: string;
    }
  | { kind: 'starting'; fraction: number }
  | { kind: 'waiting' };

const waiting: LoadView = { kind: 'waiting' };
const bytesPerMb = 1_000_000;

export function megabytes(bytes: number): string {
  return (bytes / bytesPerMb).toFixed(1);
}

export function loadView(state: LoadProgressState): LoadView {
  if (state.startup) return { kind: 'starting', fraction: state.startup.fraction };
  if (state.done && !state.cached && !state.error && state.total > 0)
    return { kind: 'starting', fraction: 1 };
  if (state.error || state.done || state.cached || state.total <= 0) return waiting;
  const fraction = Math.min(1, Math.max(0, state.loaded / state.total));
  return {
    kind: 'download',
    fraction,
    percent: Math.floor(fraction * 100),
    loadedMb: megabytes(Math.min(state.loaded, state.total)),
    totalMb: megabytes(state.total),
  };
}
