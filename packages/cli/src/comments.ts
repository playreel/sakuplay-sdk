import { isGameId, isUuid } from '@sakuplay/game-lint/paths';
import type { GlobalOptions } from './api.js';
import { asPlayer } from './api.js';
import { anonymous } from './feed.js';
import type { Io } from './io.js';
import { CliRefusal } from './refusal.js';
import { reportReasonFrom } from './safety.js';

function gameIdOnly(target: string): string {
  if (isGameId(target)) return target;
  throw new CliRefusal('invalid_target', `${target} is not a gameId.`, 2);
}

function commentIdOnly(target: string, what = 'comment'): string {
  if (isUuid(target)) return target;
  throw new CliRefusal('invalid_target', `${target} is not a ${what} id (UUID).`, 2);
}

export function listComments(
  io: Io,
  options: GlobalOptions,
  target: string,
  cursor: string | undefined,
) {
  const gameId = gameIdOnly(target);
  return anonymous(io, options, (client) =>
    client.listComments({ gameId, ...(cursor ? { cursor } : {}) }),
  );
}

export function postComment(
  io: Io,
  options: GlobalOptions,
  target: string,
  body: string | undefined,
) {
  const gameId = gameIdOnly(target);
  if (!body?.trim()) throw new CliRefusal('usage', 'Pass the comment with --body <text>.', 2);
  return asPlayer(io, options, (client) => client.postComment({ gameId, body }));
}

export function removeComment(io: Io, options: GlobalOptions, target: string) {
  const commentId = commentIdOnly(target);
  return asPlayer(io, options, (client) => client.removeComment({ commentId }));
}

export function reportComment(
  io: Io,
  options: GlobalOptions,
  target: string,
  request: { reason: string | undefined; note: string | undefined },
) {
  const commentId = commentIdOnly(target);
  const reason = reportReasonFrom(request.reason);
  return asPlayer(io, options, (client) =>
    client.reportComment({ commentId, reason, ...(request.note ? { note: request.note } : {}) }),
  );
}

export function listCommentReports(io: Io, options: GlobalOptions) {
  return asPlayer(io, options, (client) => client.listCommentReports());
}

export function dismissCommentReport(io: Io, options: GlobalOptions, target: string) {
  const reportId = commentIdOnly(target, 'comment report');
  return asPlayer(io, options, (client) => client.dismissCommentReport({ reportId }));
}
