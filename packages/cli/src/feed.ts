import { isGameId } from '@sakuplay/game-lint/paths';
import { writeFile } from 'node:fs/promises';
import type { Client } from '@sakuplay/api-client';
import type { GlobalOptions } from './api.js';
import { clientFor, resolveApiUrl } from './api.js';
import type { Io } from './io.js';
import { CliRefusal } from './refusal.js';
import { readSession } from './session-store.js';
import { refusalFromResponse } from './uploads.js';

export async function anonymous<T>(
  io: Io,
  options: GlobalOptions,
  call: (client: Client) => Promise<T>,
): Promise<T> {
  const session = await readSession(io.configDir).catch(() => undefined);
  return call(clientFor(io, resolveApiUrl(io, options, session)));
}

function parseLimit(raw: string | undefined): number | undefined {
  if (raw === undefined) return undefined;
  if (!/^\d+$/.test(raw)) {
    throw new CliRefusal('usage', 'Pass --limit as a whole number of Reels.', 2);
  }
  return Number(raw);
}

export function listFeed(
  io: Io,
  options: GlobalOptions,
  page: {
    cursor: string | undefined;
    limit: string | undefined;
    genre: string | undefined;
    gameId: string | undefined;
    creatorId: string | undefined;
  },
): Promise<unknown> {
  const limit = parseLimit(page.limit);
  return anonymous(io, options, (client) =>
    client.getFeed({
      ...(page.cursor === undefined ? {} : { cursor: page.cursor }),
      ...(limit === undefined ? {} : { limit }),
      ...(page.genre === undefined ? {} : { genre: page.genre }),
      ...(page.gameId === undefined ? {} : { gameId: page.gameId }),
      ...(page.creatorId === undefined ? {} : { creatorId: page.creatorId }),
    }),
  );
}

const catalogSorts = ['popular', 'today', 'week', 'rising', 'new'] as const;
type CatalogSort = (typeof catalogSorts)[number];
const isCatalogSort = (value: string): value is CatalogSort =>
  catalogSorts.some((sort) => sort === value);

export function searchCatalog(
  io: Io,
  options: GlobalOptions,
  request: {
    query: string;
    genre: string | undefined;
    sort: string | undefined;
    games: string | undefined;
    limit: string | undefined;
    cursor: string | undefined;
  },
): Promise<unknown> {
  const { query, genre, sort, cursor } = request;
  const gameIds = request.games?.split(',').filter((id) => id !== '');
  const bad = gameIds?.find((id) => !isGameId(id));
  if (bad !== undefined) throw new CliRefusal('invalid_target', `${bad} is not a gameId.`, 2);
  if (sort !== undefined && !isCatalogSort(sort)) {
    throw new CliRefusal('usage', `Pass --sort with one of: ${catalogSorts.join(', ')}.`, 2);
  }
  const limit = parseLimit(request.limit);
  const words = query.trim();
  return anonymous(io, options, (client) =>
    client.searchGames({
      ...(words === '' ? {} : { q: words }),
      ...(genre === undefined ? {} : { genre }),
      ...(sort === undefined ? {} : { sort }),
      ...(gameIds === undefined || gameIds.length === 0 ? {} : { gameIds: gameIds.join(',') }),
      ...(limit === undefined ? {} : { limit }),
      ...(cursor === undefined ? {} : { cursor }),
    }),
  );
}

export function launchGame(io: Io, options: GlobalOptions, gameId: string): Promise<unknown> {
  return anonymous(io, options, (client) => client.launchGame({ gameId }));
}

export function showCreator(io: Io, options: GlobalOptions, playerId: string): Promise<unknown> {
  return anonymous(io, options, (client) => client.getCreator({ playerId }));
}

export function shareGame(io: Io, options: GlobalOptions, gameId: string): Promise<unknown> {
  return anonymous(io, options, (client) => client.getGameShare({ gameId }));
}

const reelFiles = new Set(['video', 'poster']);

export async function downloadReelFile(
  io: Io,
  options: GlobalOptions,
  request: { reelId: string; file: string | undefined; out: string | undefined },
): Promise<unknown> {
  const { reelId, file, out } = request;
  if (file === undefined || !reelFiles.has(file) || out === undefined) {
    throw new CliRefusal(
      'usage',
      'Run sakuplay reels download <reelId> video|poster --out <file>.',
      2,
    );
  }
  const session = await readSession(io.configDir).catch(() => undefined);
  const apiUrl = resolveApiUrl(io, options, session).replace(/\/+$/, '');
  const response = await io.fetch(`${apiUrl}/reels/${encodeURIComponent(reelId)}/${file}`);
  if (!response.ok) throw await refusalFromResponse(response, 'download_failed');
  const bytes = new Uint8Array(await response.arrayBuffer());
  try {
    await writeFile(out, bytes);
  } catch (error) {
    throw new CliRefusal('output_unwritable', `Cannot write ${out}: ${(error as Error).message}`);
  }
  return {
    reelId,
    file,
    path: out,
    bytes: bytes.byteLength,
    contentType: response.headers.get('content-type'),
    etag: response.headers.get('etag'),
  };
}
