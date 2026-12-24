import type { Client } from '@sakuplay/api-client';
import { isGameId, isUuid } from '@sakuplay/game-lint/paths';
import { untilSettled } from './admin.js';
import type { GlobalOptions } from './api.js';
import { asPlayer } from './api.js';
import type { Io } from './io.js';
import { CliRefusal } from './refusal.js';

const maxDays = 90;

function gameOnly(target: string): string {
  if (isGameId(target)) return target;
  throw new CliRefusal('invalid_target', `${target} is not a gameId.`, 2);
}

function reelOnly(target: string): string {
  if (isUuid(target)) return target;
  throw new CliRefusal('invalid_target', `${target} is not a Reel id (UUID).`, 2);
}

function requireYes(confirmed: boolean, what: string): void {
  if (!confirmed) {
    throw new CliRefusal('usage', `Deleting ${what} cannot be undone. Pass --yes to confirm.`, 2);
  }
}

function daysFrom(raw: string | undefined): { days?: number } {
  if (raw === undefined) return {};
  const days = Number(raw);
  if (!Number.isInteger(days) || days < 1 || days > maxDays) {
    throw new CliRefusal('usage', `Pass --days as a whole number from 1 to ${maxDays}.`, 2);
  }
  return { days };
}

const onlyGame = (target: string | undefined) =>
  target === undefined ? {} : { gameId: gameOnly(target) };

export function hideGame(io: Io, options: GlobalOptions, target: string, hide: boolean) {
  const gameId = gameOnly(target);
  const change = (client: Client) =>
    hide ? client.hideGame({ gameId }) : client.unhideGame({ gameId });
  return untilSettled(io, options, change);
}

export function deleteGame(io: Io, options: GlobalOptions, target: string, confirmed: boolean) {
  const gameId = gameOnly(target);
  requireYes(confirmed, `Game ${gameId}`);
  return untilSettled(io, options, (client) => client.deleteGame({ gameId }));
}

export function showInsights(
  io: Io,
  options: GlobalOptions,
  target: string | undefined,
  rawDays: string | undefined,
): Promise<unknown> {
  const days = daysFrom(rawDays);
  if (target === undefined) {
    return asPlayer(io, options, (client) => client.getMyInsights(days));
  }
  const gameId = gameOnly(target);
  return asPlayer(io, options, (client) => client.getGameInsights({ gameId, ...days }));
}

export function setIntroReel(io: Io, options: GlobalOptions, target: string, reel: string) {
  const gameId = gameOnly(target);
  const reelId = reelOnly(reel);
  return asPlayer(io, options, (client) => client.setIntroReel({ gameId, reelId }));
}

export function listMyReels(io: Io, options: GlobalOptions, target: string | undefined) {
  const only = onlyGame(target);
  return asPlayer(io, options, (client) => client.listMyReels(only));
}

export function deleteReel(io: Io, options: GlobalOptions, target: string, confirmed: boolean) {
  const reelId = reelOnly(target);
  requireYes(confirmed, `Reel ${reelId}`);
  return asPlayer(io, options, (client) => client.deletePlayReel({ reelId }));
}

export function listReceivedComments(
  io: Io,
  options: GlobalOptions,
  { gameId, cursor }: { gameId: string | undefined; cursor: string | undefined },
) {
  const request = { ...onlyGame(gameId), ...(cursor === undefined ? {} : { cursor }) };
  return asPlayer(io, options, (client) => client.listReceivedComments(request));
}
