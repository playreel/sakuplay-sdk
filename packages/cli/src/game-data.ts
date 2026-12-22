import { readFile } from 'node:fs/promises';
import type { Client } from '@sakuplay/api-client';
import type { GlobalOptions } from './api.js';
import { asPlayer } from './api.js';
import { anonymous } from './feed.js';
import type { Io } from './io.js';
import { CliRefusal, refusalCode } from './refusal.js';

const usageExitCode = 2;

function usage(message: string): CliRefusal {
  return new CliRefusal('usage', message, usageExitCode);
}

function parseScore(raw: string | undefined): number {
  const score = raw === undefined || raw.trim() === '' ? Number.NaN : Number(raw);
  if (!Number.isFinite(score))
    throw usage('Pass the score as a number: games scores submit <gameId> <score>.');
  return score;
}

function parseWhole(raw: string | undefined, option: string): number | undefined {
  if (raw === undefined) return undefined;
  if (!/^\d+$/.test(raw)) throw usage(`Pass ${option} as a whole number.`);
  return Number(raw);
}

function parseRange(raw: string | undefined): 'global' | 'around' | undefined {
  if (raw === undefined || raw === 'global' || raw === 'around') return raw;
  throw usage('Pass --range global or --range around.');
}

const periods = ['all', 'day', 'week', 'month'] as const;
type Period = (typeof periods)[number];

function parsePeriod(raw: string | undefined): Period | undefined {
  if (raw === undefined) return undefined;
  const found = periods.find((period) => period === raw);
  if (found) return found;
  throw usage('Pass --period all, day, week or month.');
}

function defined<T extends Record<string, unknown>>(
  fields: T,
): { [K in keyof T]?: Exclude<T[K], undefined> } {
  return Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined)) as {
    [K in keyof T]?: Exclude<T[K], undefined>;
  };
}

async function asViewer<T>(
  io: Io,
  options: GlobalOptions,
  call: (client: Client) => Promise<T>,
): Promise<T> {
  try {
    return await asPlayer(io, options, call);
  } catch (error) {
    if (refusalCode(error) !== 'not_signed_in') throw error;
    return anonymous(io, options, call);
  }
}

export interface ScoreOptions {
  leaderboard: string | undefined;
  limit: string | undefined;
  start: string | undefined;
  range: string | undefined;
  period?: string | undefined;
  previous?: boolean | undefined;
}

export function scoresCommand(
  io: Io,
  options: GlobalOptions,
  args: readonly string[],
  { leaderboard, limit, start, range, period, previous }: ScoreOptions,
): Promise<unknown> {
  const [action, gameId, value, ...extra] = args;
  if (!gameId || extra.length > 0)
    throw usage(
      'Run games scores submit <gameId> <score> or games scores top <gameId> <leaderboard>.',
    );
  if (action === 'submit') {
    const score = parseScore(value);
    return asPlayer(io, options, (client) =>
      client.submitScore({ gameId, score, ...(leaderboard === undefined ? {} : { leaderboard }) }),
    );
  }
  if (action === 'top') {
    const board = value ?? leaderboard;
    if (!board) throw usage('Name the leaderboard: games scores top <gameId> <leaderboard>.');
    const query = defined({
      limit: parseWhole(limit, '--limit'),
      start: parseWhole(start, '--start'),
      range: parseRange(range),
      period: parsePeriod(period),
      previous: previous ? ('true' as const) : undefined,
    });
    if (query.previous && (query.period ?? 'all') === 'all') {
      throw usage('--previous needs --period day, week or month.');
    }
    return asViewer(io, options, (client) =>
      client.getLeaderboard({ gameId, leaderboard: board, ...query }),
    );
  }
  throw usage('Unknown games scores command. Run sakuplay --help.');
}

export interface RoundOptions {
  leaderboard: string | undefined;
  top: string | undefined;
  around: string | undefined;
}

export function roundsCommand(
  io: Io,
  options: GlobalOptions,
  args: readonly string[],
  { leaderboard, top, around }: RoundOptions,
): Promise<unknown> {
  const [action, gameId, value, ...extra] = args;
  if (action !== 'end' || !gameId || extra.length > 0) {
    throw usage('Run games rounds end <gameId> <score> [--leaderboard <key>].');
  }
  const score = parseScore(value);
  const body = defined({
    leaderboard,
    top: parseWhole(top, '--top'),
    around: parseWhole(around, '--around'),
  });
  return asPlayer(io, options, (client) => client.endRound({ gameId, score, ...body }));
}

export function playerCommand(
  io: Io,
  options: GlobalOptions,
  args: readonly string[],
): Promise<unknown> {
  const [gameId, ...extra] = args;
  if (!gameId || extra.length > 0) throw usage('Run games player <gameId>.');
  return asPlayer(io, options, (client) => client.getGamePlayer({ gameId }));
}

export interface SaveOptions {
  data: string | undefined;
  dataFile: string | undefined;
}

async function saveText(io: Io, { data, dataFile }: SaveOptions): Promise<string> {
  if ((data === undefined) === (dataFile === undefined)) {
    throw usage('Pass the Save as --data <json> or --data-file <path> (- reads stdin).');
  }
  if (data !== undefined) return data;
  if (dataFile === '-') return io.readStdin();
  try {
    return await readFile(dataFile ?? '', 'utf8');
  } catch (error) {
    throw new CliRefusal(
      'data_file_unreadable',
      `Cannot read ${dataFile}: ${(error as Error).message}`,
    );
  }
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    throw new CliRefusal('invalid_json', 'The Save is not valid JSON.', usageExitCode);
  }
}

export interface SyncOptions {
  stream: string | undefined;
  base: string | undefined;
  seq: string | undefined;
  stats: string | undefined;
}

function parseSteps(raw: string | undefined): Record<string, number> | undefined {
  if (raw === undefined) return undefined;
  let steps: unknown;
  try {
    steps = JSON.parse(raw);
  } catch {
    steps = undefined;
  }
  if (
    typeof steps !== 'object' ||
    steps === null ||
    Array.isArray(steps) ||
    !Object.values(steps).every((by) => Number.isSafeInteger(by) && by > 0)
  ) {
    throw usage('Pass --stats as a JSON object of whole steps above 0, like {"coins":3}.');
  }
  return steps as Record<string, number>;
}

async function syncCommand(
  io: Io,
  options: GlobalOptions,
  gameId: string,
  save: SaveOptions,
  { stream, base, seq, stats }: SyncOptions,
): Promise<unknown> {
  if (!stream) throw usage('Name the installation: games data sync <gameId> --stream <uuid>.');
  const sequence = parseWhole(seq, '--seq');
  const steps = parseSteps(stats);
  const hasSave = save.data !== undefined || save.dataFile !== undefined;
  if (sequence === undefined && (hasSave || steps)) {
    throw usage('Number the batch with --seq <n> to send a Save or --stats.');
  }
  const data = hasSave ? { data: parseJson(await saveText(io, save)) } : undefined;
  const batch =
    sequence === undefined
      ? undefined
      : { seq: sequence, ...(data ? { save: data } : {}), ...(steps ? { stats: steps } : {}) };
  return asPlayer(io, options, (client) =>
    client.syncGameData({
      gameId,
      stream,
      base: parseWhole(base, '--base') ?? 0,
      ...(batch ? { batch } : {}),
    }),
  );
}

export async function dataCommand(
  io: Io,
  options: GlobalOptions,
  args: readonly string[],
  save: SaveOptions,
  sync: SyncOptions,
): Promise<unknown> {
  const [action, gameId, ...extra] = args;
  if (!gameId || extra.length > 0)
    throw usage('Run games data load <gameId> or games data save <gameId> --data <json>.');
  if (action === 'load') return asPlayer(io, options, (client) => client.loadSave({ gameId }));
  if (action === 'save') {
    const data = parseJson(await saveText(io, save));
    return asPlayer(io, options, (client) => client.writeSave({ gameId, data }));
  }
  if (action === 'sync') return syncCommand(io, options, gameId, save, sync);
  throw usage('Unknown games data command. Run sakuplay --help.');
}

export function statsCommand(
  io: Io,
  options: GlobalOptions,
  args: readonly string[],
  by: string | undefined,
): Promise<unknown> {
  const [action, gameId, key, ...extra] = args;
  if (action === 'show' && gameId && key === undefined) {
    return asPlayer(io, options, (client) => client.getStats({ gameId }));
  }
  if (action === 'add' && gameId && key && extra.length === 0) {
    const step = parseWhole(by, '--by');
    return asPlayer(io, options, (client) =>
      client.incrementStat({ gameId, key, ...(step === undefined ? {} : { by: step }) }),
    );
  }
  throw usage('Run games stats show <gameId> or games stats add <gameId> <key> [--by <n>].');
}
