import { describe, expect, it } from 'vitest';
import { checkScore, periodWindow, previousWindow, showcaseLeaderboard } from '../src/index.js';

const at = (iso: string) => Date.parse(iso);

describe('periodWindow', () => {
  it('starts a day at midnight in Tokyo', () => {
    expect(periodWindow('day', at('2026-11-26T14:59:59Z')).key).toBe('day:2026-11-26');
    const next = periodWindow('day', at('2026-11-26T15:00:00Z'));
    expect(next).toEqual({
      period: 'day',
      key: 'day:2026-11-27',
      startsAt: at('2026-11-26T15:00:00Z'),
      endsAt: at('2026-11-27T15:00:00Z'),
    });
  });

  it('starts a week on Monday with ISO week numbers', () => {
    const week = periodWindow('week', at('2026-11-26T03:00:00Z'));
    expect(week.key).toBe('week:2026-W48');
    expect(week.startsAt).toBe(at('2026-11-22T15:00:00Z'));
    expect(week.endsAt).toBe(at('2026-11-29T15:00:00Z'));
    expect(periodWindow('week', at('2027-01-01T03:00:00Z')).key).toBe('week:2026-W53');
    expect(periodWindow('week', at('2025-12-30T03:00:00Z')).key).toBe('week:2026-W01');
  });

  it('starts a month on the first in Tokyo', () => {
    const month = periodWindow('month', at('2026-11-30T15:30:00Z'));
    expect(month.key).toBe('month:2026-12');
    expect(month.startsAt).toBe(at('2026-11-30T15:00:00Z'));
    expect(month.endsAt).toBe(at('2026-12-31T15:00:00Z'));
  });

  it('steps back to the previous period', () => {
    const now = at('2026-11-26T03:00:00Z');
    expect(previousWindow(periodWindow('day', now)).key).toBe('day:2026-11-25');
    expect(previousWindow(periodWindow('week', now)).key).toBe('week:2026-W47');
    expect(previousWindow(periodWindow('month', at('2026-01-10T03:00:00Z'))).key).toBe(
      'month:2025-12',
    );
  });
});

describe('leaderboard bounds', () => {
  it('refuses scores outside the declared min and max', () => {
    const board = { key: 'time', min: 0, max: 600 };
    expect(checkScore(12.5, board)).toEqual({ ok: true, value: 12.5 });
    expect(checkScore(-1, board)).toMatchObject({ refusal: { code: 'score_invalid' } });
    expect(checkScore(601, board)).toMatchObject({ refusal: { code: 'score_invalid' } });
  });

  it('finds the showcase leaderboard', () => {
    const boards = [
      { key: 'score', order: 'desc' as const },
      { key: 'time', order: 'asc' as const, showcase: true },
    ];
    expect(showcaseLeaderboard({ leaderboards: boards })?.key).toBe('time');
    expect(showcaseLeaderboard({ leaderboards: boards.slice(0, 1) })).toBeUndefined();
  });
});
