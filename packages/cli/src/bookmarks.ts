import { isGameId } from '@sakuplay/game-lint/paths';
import type { GlobalOptions } from './api.js';
import { asPlayer } from './api.js';
import type { Io } from './io.js';
import { CliRefusal } from './refusal.js';

const bookmarkLookupLimit = 30;

function gameOnly(target: string): string {
  if (isGameId(target)) return target;
  throw new CliRefusal('invalid_target', `${target} is not a gameId.`, 2);
}

export function bookmarkGame(io: Io, options: GlobalOptions, target: string, saved: boolean) {
  const gameId = gameOnly(target);
  return asPlayer(io, options, (client) =>
    saved ? client.bookmarkGame({ gameId }) : client.unbookmarkGame({ gameId }),
  );
}

export function listBookmarks(
  io: Io,
  options: GlobalOptions,
  request: { targets: readonly string[]; limit: string | undefined; cursor: string | undefined },
) {
  const { targets, cursor } = request;
  if (targets.length > bookmarkLookupLimit) {
    throw new CliRefusal('usage', `Pass at most ${bookmarkLookupLimit} gameIds.`, 2);
  }
  if (request.limit !== undefined && !/^\d+$/.test(request.limit)) {
    throw new CliRefusal('usage', 'Pass --limit as a whole number of Games.', 2);
  }
  const gameIds = targets.map(gameOnly).join(',');
  return asPlayer(io, options, (client) =>
    client.listMyBookmarks({
      ...(gameIds === '' ? {} : { gameIds }),
      ...(request.limit === undefined ? {} : { limit: Number(request.limit) }),
      ...(cursor === undefined ? {} : { cursor }),
    }),
  );
}
