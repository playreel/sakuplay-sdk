export const leaderboardPeriods = ['day', 'week', 'month'] as const;
export type LeaderboardPeriod = (typeof leaderboardPeriods)[number];
export type BoardPeriod = LeaderboardPeriod | 'all';

export const periodZone = { name: 'Asia/Tokyo', offsetMinutes: 9 * 60 } as const;

const dayMs = 24 * 60 * 60 * 1000;
const offsetMs = periodZone.offsetMinutes * 60 * 1000;

export const periodRetentionMs: Record<LeaderboardPeriod, number> = {
  day: 7 * dayMs,
  week: 8 * 7 * dayMs,
  month: 366 * dayMs,
};

export interface PeriodWindow {
  period: LeaderboardPeriod;
  key: string;
  startsAt: number;
  endsAt: number;
}

const pad = (value: number, width = 2) => String(value).padStart(width, '0');

function localMidnight(at: number): Date {
  const local = new Date(at + offsetMs);
  return new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate()));
}

const toUtc = (local: Date) => local.getTime() - offsetMs;

function isoWeek(monday: Date): { year: number; week: number } {
  const thursday = new Date(monday.getTime() + 3 * dayMs);
  const year = thursday.getUTCFullYear();
  const firstThursday = new Date(Date.UTC(year, 0, 1));
  const shift = (4 - firstThursday.getUTCDay() + 7) % 7;
  firstThursday.setUTCDate(1 + shift);
  const week = 1 + Math.round((thursday.getTime() - firstThursday.getTime()) / (7 * dayMs));
  return { year, week };
}

export function periodWindow(period: LeaderboardPeriod, at: number): PeriodWindow {
  const midnight = localMidnight(at);
  if (period === 'day') {
    const key = `day:${midnight.getUTCFullYear()}-${pad(midnight.getUTCMonth() + 1)}-${pad(midnight.getUTCDate())}`;
    return { period, key, startsAt: toUtc(midnight), endsAt: toUtc(midnight) + dayMs };
  }
  if (period === 'week') {
    const monday = new Date(midnight.getTime() - ((midnight.getUTCDay() + 6) % 7) * dayMs);
    const { year, week } = isoWeek(monday);
    const startsAt = toUtc(monday);
    return { period, key: `week:${year}-W${pad(week)}`, startsAt, endsAt: startsAt + 7 * dayMs };
  }
  const year = midnight.getUTCFullYear();
  const month = midnight.getUTCMonth();
  const first = new Date(Date.UTC(year, month, 1));
  const next = new Date(Date.UTC(year, month + 1, 1));
  return {
    period,
    key: `month:${year}-${pad(month + 1)}`,
    startsAt: toUtc(first),
    endsAt: toUtc(next),
  };
}

export function previousWindow(window: PeriodWindow): PeriodWindow {
  return periodWindow(window.period, window.startsAt - 1);
}

export function currentWindows(at: number): PeriodWindow[] {
  return leaderboardPeriods.map((period) => periodWindow(period, at));
}

export const isLeaderboardPeriod = (value: string): value is LeaderboardPeriod =>
  (leaderboardPeriods as readonly string[]).includes(value);
