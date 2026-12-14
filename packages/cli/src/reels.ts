import { isUuid } from '@sakuplay/game-lint/paths';
import type { GlobalOptions } from './api.js';
import { asPlayer } from './api.js';
import { anonymous } from './feed.js';
import type { Io } from './io.js';
import { CliRefusal } from './refusal.js';

const likedLookupLimit = 30;

function reelOnly(target: string): string {
  if (isUuid(target)) return target;
  throw new CliRefusal('invalid_target', `${target} is not a Reel id (UUID).`, 2);
}

export function likeReel(io: Io, options: GlobalOptions, target: string, liked: boolean) {
  const reelId = reelOnly(target);
  return asPlayer(io, options, (client) =>
    liked ? client.likeReel({ reelId }) : client.unlikeReel({ reelId }),
  );
}

export function likedReels(io: Io, options: GlobalOptions, targets: readonly string[]) {
  if (targets.length === 0 || targets.length > likedLookupLimit) {
    throw new CliRefusal(
      'usage',
      `Run sakuplay reels liked <reelId>... with 1 to ${likedLookupLimit} Reel ids.`,
      2,
    );
  }
  const reelIds = targets.map(reelOnly).join(',');
  return asPlayer(io, options, (client) => client.listMyLikes({ reelIds }));
}

export interface PlayRequest {
  reel: string | undefined;
  playId: string | undefined;
  qualified: boolean;
}

export function recordPlay(io: Io, options: GlobalOptions, request: PlayRequest) {
  if (request.reel === undefined) {
    throw new CliRefusal(
      'usage',
      'Run sakuplay plays record --reel <reelId> [--play-id <uuid>] [--qualified].',
      2,
    );
  }
  const reelId = reelOnly(request.reel);
  const playId = request.playId ?? crypto.randomUUID();
  if (!isUuid(playId)) {
    throw new CliRefusal('invalid_target', `${playId} is not a Play id (UUID).`, 2);
  }
  return anonymous(io, options, (client) =>
    client.recordPlay({ playId, reelId, qualified: request.qualified }),
  );
}
