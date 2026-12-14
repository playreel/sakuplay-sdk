import type { ReportReason } from '@sakuplay/api-client';
import { isUuid } from '@sakuplay/game-lint/paths';
import type { GlobalOptions } from './api.js';
import { asPlayer } from './api.js';
import type { Io } from './io.js';
import { CliRefusal } from './refusal.js';

const reasons: readonly ReportReason[] = [
  'spam',
  'sexual',
  'violent',
  'hateful',
  'illegal',
  'other',
];

function uuidOnly(target: string, what: string): string {
  if (isUuid(target)) return target;
  throw new CliRefusal('invalid_target', `${target} is not a ${what} id (UUID).`, 2);
}

export function reportReel(
  io: Io,
  options: GlobalOptions,
  target: string,
  request: { reason: string | undefined; note: string | undefined },
) {
  const reelId = uuidOnly(target, 'Reel');
  const reason = reasons.find((known) => known === request.reason);
  if (!reason) {
    throw new CliRefusal('usage', `Pass --reason with one of: ${reasons.join(', ')}.`, 2);
  }
  return asPlayer(io, options, (client) =>
    client.reportReel({ reelId, reason, ...(request.note ? { note: request.note } : {}) }),
  );
}

export function blockPlayer(io: Io, options: GlobalOptions, target: string, blocked: boolean) {
  const playerId = uuidOnly(target, 'Player');
  return asPlayer(io, options, (client) =>
    blocked ? client.blockPlayer({ playerId }) : client.unblockPlayer({ playerId }),
  );
}

export function listBlocks(io: Io, options: GlobalOptions) {
  return asPlayer(io, options, (client) => client.listMyBlocks());
}

export function listReports(io: Io, options: GlobalOptions) {
  return asPlayer(io, options, (client) => client.listReports());
}

export function dismissReport(io: Io, options: GlobalOptions, target: string) {
  const reportId = uuidOnly(target, 'report');
  return asPlayer(io, options, (client) => client.dismissReport({ reportId }));
}
