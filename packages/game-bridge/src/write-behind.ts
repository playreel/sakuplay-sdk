import type { SaveLoaded, SaveStored, StatIncremented } from '@sakuplay/game-protocol';
import type { GameDataApi } from './index.js';

export interface WriteBehindTiming {
  saveEveryMs: number;
  statsEveryMs: number;
}

export const defaultWriteBehindTiming: WriteBehindTiming = {
  saveEveryMs: 10_000,
  statsEveryMs: 30_000,
};

export type Schedule = (delayMs: number, run: () => void) => void;

export const timerSchedule: Schedule = (delayMs, run) => {
  setTimeout(run, delayMs);
};

export interface WriteBehindConfig {
  gameId: string;
  api: Pick<GameDataApi, 'getStats' | 'incrementStat' | 'writeSave'>;
  now(): Date;
  schedule: Schedule;
  timing: WriteBehindTiming;
  deferredFailed(error: unknown): void;
}

export interface WriteBehind {
  readStats(): Promise<Record<string, number>>;
  increment(key: string, by: number): Promise<StatIncremented>;
  save(data: unknown, bytes: number): Promise<SaveStored>;
  pendingSave(): SaveLoaded | undefined;
  flush(): Promise<void>;
  forgetIdentity(): void;
}

export function writeBehind(config: WriteBehindConfig): WriteBehind {
  const { gameId, api, timing } = config;
  let base: Promise<Record<string, number>> | undefined;
  const pending = new Map<string, number>();
  let statsScheduled = false;
  let lastSaveAt: number | undefined;
  let queuedSave: { data: unknown } | undefined;
  let saveScheduled = false;

  const clock = () => config.now().getTime();

  function counted(): Promise<Record<string, number>> {
    if (base) return base;
    const loading = api.getStats({ gameId }).then(({ stats }) => ({ ...stats }));
    base = loading;
    loading.catch(() => {
      if (base === loading) base = undefined;
    });
    return loading;
  }

  function withPending(stats: Record<string, number>): Record<string, number> {
    const shown = { ...stats };
    for (const [key, by] of pending) shown[key] = (shown[key] ?? 0) + by;
    return shown;
  }

  async function flushStats(): Promise<void> {
    statsScheduled = false;
    if (pending.size === 0) return;
    const sending = [...pending];
    pending.clear();
    const stats = await counted().catch(() => ({}) as Record<string, number>);
    const results = await Promise.allSettled(
      sending.map(async ([key, by]) => {
        try {
          const { value } = await api.incrementStat({ gameId, key, by });
          stats[key] = value;
        } catch (error) {
          pending.set(key, (pending.get(key) ?? 0) + by);
          throw error;
        }
      }),
    );
    const failed = results.find((result) => result.status === 'rejected');
    if (failed) throw failed.reason;
  }

  async function flushSave(): Promise<void> {
    saveScheduled = false;
    const sending = queuedSave;
    if (!sending) return;
    queuedSave = undefined;
    lastSaveAt = clock();
    try {
      await api.writeSave({ gameId, data: sending.data });
    } catch (error) {
      queuedSave ??= sending;
      throw error;
    }
  }

  function later(delayMs: number, run: () => Promise<void>): void {
    config.schedule(Math.max(0, delayMs), () => {
      run().catch(config.deferredFailed);
    });
  }

  return {
    async readStats() {
      return withPending(await counted());
    },

    async increment(key, by) {
      const stats = await counted();
      pending.set(key, (pending.get(key) ?? 0) + by);
      if (!statsScheduled) {
        statsScheduled = true;
        later(timing.statsEveryMs, flushStats);
      }
      return { key, value: (stats[key] ?? 0) + (pending.get(key) ?? 0) };
    },

    async save(data, bytes) {
      const at = clock();
      const due = lastSaveAt === undefined || at - lastSaveAt >= timing.saveEveryMs;
      if (due && !queuedSave) {
        lastSaveAt = at;
        return api.writeSave({ gameId, data });
      }
      queuedSave = { data };
      if (!saveScheduled) {
        saveScheduled = true;
        later((lastSaveAt ?? at) + timing.saveEveryMs - at, flushSave);
      }
      return { bytes, savedAt: new Date(at).toISOString() };
    },

    pendingSave() {
      return queuedSave ? { data: queuedSave.data } : undefined;
    },

    async flush() {
      const results = await Promise.allSettled([flushStats(), flushSave()]);
      const failed = results.find((result) => result.status === 'rejected');
      if (failed) throw failed.reason;
    },

    forgetIdentity() {
      base = undefined;
    },
  };
}
