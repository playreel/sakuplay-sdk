import type { Client } from '@sakuplay/api-client';
import { isGameId, isUuid } from '@sakuplay/game-lint/paths';
import type { GlobalOptions } from './api.js';
import { asPlayer } from './api.js';
import type { Io } from './io.js';
import { CliRefusal } from './refusal.js';

const maxRounds = 500;

type Target = { gameId: string } | { reelId: string };

function requireReason(reason: string | undefined): string {
  if (reason === undefined || reason.trim() === '') {
    throw new CliRefusal('usage', 'Say why with --reason <text>; it is kept on the record.', 2);
  }
  return reason;
}

function gameOrReel(target: string): Target {
  if (isGameId(target)) return { gameId: target };
  if (isUuid(target)) return { reelId: target };
  throw new CliRefusal(
    'invalid_target',
    `${target} is neither a gameId (10-12 lowercase base32 characters) nor a Reel id (UUID).`,
    2,
  );
}

function gameOnly(target: string): string {
  if (isGameId(target)) return target;
  throw new CliRefusal('invalid_target', `${target} is not a gameId.`, 2);
}

function playerOnly(target: string): string {
  if (isUuid(target)) return target;
  throw new CliRefusal('invalid_target', `${target} is not a Player id (UUID).`, 2);
}

export async function untilSettled<T extends { remaining: number }>(
  io: Io,
  options: GlobalOptions,
  call: (client: Client) => Promise<T>,
  round = 1,
): Promise<T> {
  const result = await asPlayer(io, options, call);
  if (result.remaining === 0) return result;
  if (round >= maxRounds) {
    throw new CliRefusal(
      'moderation_unsettled',
      `${result.remaining} files or videos still have to follow; run the same command again.`,
    );
  }
  io.stderr(`${result.remaining} files or videos left to move; continuing...\n`);
  return untilSettled(io, options, call, round + 1);
}

export function takeDown(io: Io, options: GlobalOptions, target: string, reason?: string) {
  const why = requireReason(reason);
  const found = gameOrReel(target);
  return untilSettled(io, options, (client) =>
    'gameId' in found
      ? client.takeDownGame({ gameId: found.gameId, reason: why })
      : client.takeDownReel({ reelId: found.reelId, reason: why }),
  );
}

export function restore(io: Io, options: GlobalOptions, target: string) {
  const found = gameOrReel(target);
  return untilSettled(io, options, (client) =>
    'gameId' in found ? client.restoreGame(found) : client.restoreReel(found),
  );
}

export function purge(io: Io, options: GlobalOptions, target: string, reason?: string) {
  const why = requireReason(reason);
  const gameId = gameOnly(target);
  return untilSettled(io, options, (client) => client.purgeGame({ gameId, reason: why }));
}

export function ban(io: Io, options: GlobalOptions, target: string, reason?: string) {
  const why = requireReason(reason);
  const playerId = playerOnly(target);
  return untilSettled(io, options, (client) => client.banPlayer({ playerId, reason: why }));
}

export function unban(io: Io, options: GlobalOptions, target: string) {
  const playerId = playerOnly(target);
  return untilSettled(io, options, (client) => client.unbanPlayer({ playerId }));
}
