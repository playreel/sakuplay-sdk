import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createLoadProgress,
  initialLoadProgress,
  loadView,
  megabytes,
} from '../src/load-progress.js';

afterEach(() => vi.useRealTimers());

const estimate = (bytes: unknown) => ({ type: 'startup.resource', bytes });

describe('loader progress', () => {
  const progress = {
    type: 'load.progress',
    loaded: 12,
    total: 40,
    files: 2,
    done: false,
    cached: false,
  };

  it('validates both transports and marks completion once', () => {
    const done = vi.fn<() => void>();
    const load = createLoadProgress(done);
    expect(load.receive(JSON.stringify(progress))).toBe(true);
    expect(load.receive({ ...progress, loaded: 100 })).toBe(false);
    load.receive({ ...progress, loaded: 1 });
    expect(load.snapshot().loaded).toBe(12);
    const complete = { ...progress, loaded: 40, done: true, cached: true };
    load.receive(complete);
    load.receive(complete);
    expect(load.snapshot()).toEqual({
      loaded: 40,
      total: 40,
      done: true,
      cached: true,
      error: false,
    });
    expect(done).toHaveBeenCalledExactlyOnceWith(complete);
  });

  it('retains progress on error until reset for another launch', () => {
    const load = createLoadProgress(vi.fn<() => void>());
    load.receive(progress);
    load.receive({ type: 'load.error' });
    load.receive({ ...progress, loaded: 40, done: true });
    expect(load.snapshot()).toMatchObject({ error: true, loaded: 12, done: false });
    load.reset();
    expect(load.snapshot()).toMatchObject({ error: false, loaded: 0 });
  });
});

describe('repeat startup progress', () => {
  it('shows a fraction after 400 ms and caps the monotonic resource estimate at 90%', () => {
    vi.useFakeTimers();
    const load = createLoadProgress(() => undefined, 1_000);
    load.beginStartup();
    expect(load.receiveStartupResources(estimate('900'))).toBe(false);
    expect(load.receiveStartupResources(estimate(-1))).toBe(false);
    expect(load.receiveStartupResources(estimate(500))).toBe(true);
    vi.advanceTimersByTime(399);
    expect(loadView(load.snapshot())).toEqual({ kind: 'waiting' });
    vi.advanceTimersByTime(1);
    expect(loadView(load.snapshot())).toEqual({ kind: 'starting', fraction: 0.5 });
    load.receiveStartupResources(estimate(2_000));
    load.receiveStartupResources(estimate(100));
    expect(loadView(load.snapshot())).toEqual({ kind: 'starting', fraction: 0.9 });
    expect(load.finishStartup()).toBe(false);
    expect(loadView(load.snapshot())).toEqual({ kind: 'starting', fraction: 1 });
  });

  it('prefers the first valid SDK report and ignores later resource estimates and SDK decreases', () => {
    vi.useFakeTimers();
    const load = createLoadProgress(() => undefined, 1_000);
    load.beginStartup();
    vi.advanceTimersByTime(400);
    expect(loadView(load.snapshot())).toEqual({ kind: 'waiting' });
    load.reportStartup(0);
    load.receiveStartupResources(estimate(900));
    expect(loadView(load.snapshot())).toEqual({ kind: 'starting', fraction: 0 });
    load.reportStartup(0.5);
    load.reportStartup(0.3);
    expect(loadView(load.snapshot())).toEqual({ kind: 'starting', fraction: 0.5 });
    expect(load.finishStartup()).toBe(true);
  });

  it('holds the bar when an SDK report arrives below the shown estimate', () => {
    vi.useFakeTimers();
    const load = createLoadProgress(() => undefined, 1_000);
    load.beginStartup();
    vi.advanceTimersByTime(400);
    load.receiveStartupResources(estimate(800));
    expect(loadView(load.snapshot())).toEqual({ kind: 'starting', fraction: 0.8 });
    load.reportStartup(0.5);
    expect(loadView(load.snapshot())).toEqual({ kind: 'starting', fraction: 0.8 });
    load.reportStartup(0.95);
    expect(loadView(load.snapshot())).toEqual({ kind: 'starting', fraction: 0.95 });
  });

  it('keeps fast launches and first downloads from revealing a startup bar', () => {
    vi.useFakeTimers();
    for (const total of [1_000, undefined]) {
      const load = createLoadProgress(() => undefined, total);
      load.beginStartup();
      load.reportStartup(0.25);
      vi.advanceTimersByTime(399);
      expect(load.finishStartup()).toBe(true);
      vi.advanceTimersByTime(500);
      expect(loadView(load.snapshot())).toEqual({ kind: 'waiting' });
    }
  });

  it('clears the report, estimate and reveal timer before a relaunch', () => {
    vi.useFakeTimers();
    const load = createLoadProgress(() => undefined, 1_000);
    load.beginStartup();
    load.receiveStartupResources(estimate(500));
    load.reportStartup(0.4);
    vi.advanceTimersByTime(300);
    load.reset();
    load.beginStartup();
    vi.advanceTimersByTime(400);
    expect(loadView(load.snapshot())).toEqual({ kind: 'waiting' });
    load.receiveStartupResources(estimate(100));
    expect(loadView(load.snapshot())).toEqual({ kind: 'starting', fraction: 0.1 });
    expect(load.finishStartup(false)).toBe(false);
    load.reportStartup(0.3);
    expect(loadView(load.snapshot())).toEqual({ kind: 'starting', fraction: 0.1 });
  });
});

describe('loader progress view', () => {
  const downloading = { ...initialLoadProgress, loaded: 12_400_000, total: 38_000_000 };

  it('shows a determinate bar with percent and megabytes while downloading', () => {
    expect(loadView(downloading)).toEqual({
      kind: 'download',
      fraction: 12.4 / 38,
      percent: 32,
      loadedMb: '12.4',
      totalMb: '38.0',
    });
  });

  it('keeps a full starting bar once the download completes', () => {
    expect(loadView({ ...downloading, loaded: 38_000_000, done: true })).toEqual({
      kind: 'starting',
      fraction: 1,
    });
  });

  it('waits on the spinner when cached, failed or without a file list', () => {
    expect(loadView(initialLoadProgress)).toEqual({ kind: 'waiting' });
    expect(loadView({ ...downloading, loaded: 38_000_000, done: true, cached: true })).toEqual({
      kind: 'waiting',
    });
    expect(loadView({ ...downloading, cached: true })).toEqual({ kind: 'waiting' });
    expect(loadView({ ...downloading, error: true })).toEqual({ kind: 'waiting' });
  });

  it('starts the bar at zero and never passes 100 percent', () => {
    expect(loadView({ ...downloading, loaded: 0 })).toMatchObject({ percent: 0, loadedMb: '0.0' });
    expect(loadView({ ...downloading, loaded: 39_000_000 })).toMatchObject({
      fraction: 1,
      percent: 100,
      loadedMb: '38.0',
    });
    expect(loadView({ ...downloading, loaded: 37_999_999 })).toMatchObject({ percent: 99 });
  });

  it('formats bytes as decimal megabytes with one digit', () => {
    expect(megabytes(9_473_744)).toBe('9.5');
    expect(megabytes(49_999)).toBe('0.0');
  });
});
