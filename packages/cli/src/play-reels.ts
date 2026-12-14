import { formatBytes } from '@sakuplay/game-lint';
import type { GlobalOptions } from './api.js';
import { asPlayer, withBearer } from './api.js';
import { prepareIntroReel } from './intro-reel.js';
import type { Io } from './io.js';
import { putTo } from './uploads.js';

export interface PlayReelRequest {
  gameId: string;
  video: string;
  poster: string | undefined;
}

export async function publishPlayReel(
  io: Io,
  options: GlobalOptions,
  request: PlayReelRequest,
): Promise<unknown> {
  const reel = await prepareIntroReel(io, request.video, request.poster);
  const draft = await asPlayer(io, options, (client) =>
    client.createPlayReel({ gameId: request.gameId, videoBytes: reel.video.byteLength }),
  );
  io.stderr(`Uploading the Play Reel (${formatBytes(reel.video.byteLength)}) and its poster...\n`);
  await withBearer(io, options, async ({ apiUrl, token }) => {
    const base = `${apiUrl.replace(/\/+$/, '')}/reels/${draft.reelId}`;
    await putTo(io, token, `${base}/video`, 'video', reel.video);
    await putTo(io, token, `${base}/poster`, 'poster', reel.poster);
  });
  return asPlayer(io, options, (client) => client.publishPlayReel({ reelId: draft.reelId }));
}
