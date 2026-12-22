import { isUuid } from '@sakuplay/game-lint/paths';
import type { GlobalOptions } from './api.js';
import { asPlayer } from './api.js';
import type { Io } from './io.js';
import { CliRefusal } from './refusal.js';

const followLookupLimit = 30;

interface PageRequest {
  limit: string | undefined;
  cursor: string | undefined;
}

function playerOnly(target: string): string {
  if (isUuid(target)) return target;
  throw new CliRefusal('invalid_target', `${target} is not a Player id (UUID).`, 2);
}

function paging({ limit, cursor }: PageRequest) {
  if (limit !== undefined && !/^\d+$/.test(limit)) {
    throw new CliRefusal('usage', 'Pass --limit as a whole number.', 2);
  }
  return {
    ...(limit === undefined ? {} : { limit: Number(limit) }),
    ...(cursor === undefined ? {} : { cursor }),
  };
}

export function followCreator(io: Io, options: GlobalOptions, target: string, follow: boolean) {
  const playerId = playerOnly(target);
  return asPlayer(io, options, (client) =>
    follow ? client.followCreator({ playerId }) : client.unfollowCreator({ playerId }),
  );
}

export function listFollowing(
  io: Io,
  options: GlobalOptions,
  request: PageRequest & { targets: readonly string[] },
) {
  if (request.targets.length > followLookupLimit) {
    throw new CliRefusal('usage', `Pass at most ${followLookupLimit} Player ids.`, 2);
  }
  const creatorIds = request.targets.map(playerOnly).join(',');
  const page = paging(request);
  return asPlayer(io, options, (client) =>
    client.listMyFollowing({ ...(creatorIds === '' ? {} : { creatorIds }), ...page }),
  );
}

export function listFollowingGames(io: Io, options: GlobalOptions, request: PageRequest) {
  const page = paging(request);
  return asPlayer(io, options, (client) => client.listFollowingGames(page));
}
