import { isGameId } from '@sakuplay/game-lint/paths';
import type { GlobalOptions } from './api.js';
import { asPlayer } from './api.js';
import type { Io } from './io.js';
import { CliRefusal } from './refusal.js';

const collectionIdPattern = /^[a-z0-9][a-z0-9-]{0,39}$/;

function collectionOnly(target: string): string {
  if (collectionIdPattern.test(target)) return target;
  throw new CliRefusal(
    'invalid_target',
    `${target} is not a collection id (1-40 lowercase letters, digits and dashes).`,
    2,
  );
}

export function putCollection(
  io: Io,
  options: GlobalOptions,
  target: string,
  request: {
    title: string | undefined;
    description: string | undefined;
    position: string | undefined;
    draft: boolean;
    games: string | undefined;
  },
) {
  const collectionId = collectionOnly(target);
  if (request.title === undefined) throw new CliRefusal('usage', 'Pass --title.', 2);
  if (request.position !== undefined && !/^\d+$/.test(request.position)) {
    throw new CliRefusal('usage', 'Pass --position as a whole number.', 2);
  }
  const gameIds = (request.games ?? '').split(',').filter((id) => id !== '');
  const bad = gameIds.find((id) => !isGameId(id));
  if (bad !== undefined) throw new CliRefusal('invalid_target', `${bad} is not a gameId.`, 2);
  return asPlayer(io, options, (client) =>
    client.putCollection({
      collectionId,
      title: request.title ?? '',
      description: request.description ?? null,
      position: request.position === undefined ? 0 : Number(request.position),
      published: !request.draft,
      gameIds,
    }),
  );
}

export function deleteCollection(io: Io, options: GlobalOptions, target: string) {
  const collectionId = collectionOnly(target);
  return asPlayer(io, options, (client) => client.deleteCollection({ collectionId }));
}
