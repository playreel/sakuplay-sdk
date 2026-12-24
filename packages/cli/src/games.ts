import type { PublishedGame } from '@sakuplay/api-client';
import type { PackageReview } from '@sakuplay/game-lint';
import { formatBytes, reviewPackage, zipPackage } from '@sakuplay/game-lint';
import type { GlobalOptions } from './api.js';
import { asPlayer, withBearer } from './api.js';
import type { Io } from './io.js';
import type { IntroReel } from './intro-reel.js';
import { prepareIntroReel, readPoster } from './intro-reel.js';
import { readPackageDir } from './package-dir.js';
import { CliRefusal, refusalCode, toCliRefusal } from './refusal.js';
import { putFile } from './uploads.js';

export type PublishOptions =
  | {
      resume?: undefined;
      dir: string;
      video: string;
      poster: string | undefined;
      title: string | undefined;
    }
  | {
      resume: string;
      dir: string | undefined;
      video: string | undefined;
      poster: string | undefined;
      title: string | undefined;
    };

const retryPollMs = 3000;
const retryWaitMs = 10 * 60 * 1000;
const retriedCodes = new Set(['publish_in_progress']);

async function reviewDir(dir: string): Promise<Extract<PackageReview, { ok: true }>> {
  const review = reviewPackage(await readPackageDir(dir));
  if (!review.ok) throw CliRefusal.fromProblems(review.problems, review.warnings);
  return review;
}

export async function lintGame(dir: string) {
  const review = await reviewDir(dir);
  return {
    ok: true,
    manifest: review.manifest,
    files: review.files.length,
    bytes: review.files.reduce((sum, file) => sum + file.bytes.byteLength, 0),
    warnings: review.warnings,
  };
}

export function listGames(io: Io, options: GlobalOptions): Promise<unknown> {
  return asPlayer(io, options, (client) => client.listMyGames());
}

export function showGame(io: Io, options: GlobalOptions, gameId: string): Promise<unknown> {
  return asPlayer(io, options, (client) => client.getGame({ gameId }));
}

async function publishWhenReady(
  io: Io,
  options: GlobalOptions,
  gameId: string,
  waitedMs = 0,
): Promise<PublishedGame> {
  try {
    return await asPlayer(io, options, (client) => client.publishGame({ gameId }));
  } catch (error) {
    const code = refusalCode(error);
    if (code === undefined || !retriedCodes.has(code) || waitedMs >= retryWaitMs) throw error;
    io.stderr(`${code}; retrying publish...\n`);
    await io.sleep(retryPollMs);
    return publishWhenReady(io, options, gameId, waitedMs + retryPollMs);
  }
}

async function uploadPackage(io: Io, options: GlobalOptions, gameId: string, dir: string) {
  const zip = zipPackage((await reviewDir(dir)).files);
  io.stderr(`Uploading the Game Package (${formatBytes(zip.byteLength)}) for ${gameId}...\n`);
  await withBearer(io, options, (bearer) => putFile(io, bearer, gameId, 'package', zip));
}

function summary(published: PublishedGame) {
  return {
    gameId: published.gameId,
    title: published.title,
    status: published.status,
    shareUrl: published.shareUrl,
    gameUrl: published.gameUrl,
    reelId: published.reelId,
    publishedAt: published.publishedAt,
  };
}

async function finishDraft(
  io: Io,
  options: GlobalOptions,
  gameId: string,
  steps: () => Promise<void>,
): Promise<unknown> {
  try {
    await steps();
    io.stderr('Running checks and publishing...\n');
    return summary(await publishWhenReady(io, options, gameId));
  } catch (error) {
    throw toCliRefusal(error).withGameId(gameId);
  }
}

async function uploadIntroReel(io: Io, options: GlobalOptions, gameId: string, reel: IntroReel) {
  io.stderr(`Uploading the Intro Reel (${formatBytes(reel.video.byteLength)}) and its poster...\n`);
  await withBearer(io, options, (bearer) => putFile(io, bearer, gameId, 'video', reel.video));
  await withBearer(io, options, (bearer) => putFile(io, bearer, gameId, 'poster', reel.poster));
}

async function publishNew(
  io: Io,
  options: GlobalOptions,
  request: Extract<PublishOptions, { resume?: undefined }>,
): Promise<unknown> {
  await reviewDir(request.dir);
  const reel = await prepareIntroReel(io, request.video, request.poster);
  const draft = await asPlayer(io, options, (client) =>
    client.createGameDraft({
      videoBytes: reel.video.byteLength,
      ...(request.title === undefined ? {} : { title: request.title }),
    }),
  );
  return finishDraft(io, options, draft.gameId, async () => {
    await uploadPackage(io, options, draft.gameId, request.dir);
    await uploadIntroReel(io, options, draft.gameId, reel);
  });
}

async function resumeDraft(
  io: Io,
  options: GlobalOptions,
  request: Extract<PublishOptions, { resume: string }>,
): Promise<unknown> {
  const gameId = request.resume;
  const reel =
    request.video === undefined
      ? undefined
      : await prepareIntroReel(io, request.video, request.poster);
  const posterOnly =
    request.video === undefined && request.poster !== undefined
      ? await readPoster(request.poster)
      : undefined;
  return finishDraft(io, options, gameId, async () => {
    const game = await asPlayer(io, options, (client) => client.getGame({ gameId }));
    if (game.status !== 'draft') {
      const changes = request.dir ?? request.video ?? request.poster;
      if (changes === undefined) return;
      throw new CliRefusal(
        'not_a_draft',
        `Game ${gameId} is already ${game.status} and nothing was changed. Publish the changed Game as a new one without --game-id; for a new promo video, use reels publish --intro.`,
      );
    }
    if (request.dir !== undefined) await uploadPackage(io, options, gameId, request.dir);
    if (reel) await uploadIntroReel(io, options, gameId, reel);
    if (posterOnly) {
      await withBearer(io, options, (bearer) => putFile(io, bearer, gameId, 'poster', posterOnly));
    }
  });
}

export async function uploadPoster(
  io: Io,
  options: GlobalOptions,
  gameId: string,
  path: string,
): Promise<unknown> {
  const poster = await readPoster(path);
  return withBearer(io, options, (bearer) => putFile(io, bearer, gameId, 'poster', poster));
}

export function publishGame(
  io: Io,
  options: GlobalOptions,
  request: PublishOptions,
): Promise<unknown> {
  if (request.resume !== undefined) {
    if (request.title !== undefined) {
      throw new CliRefusal('usage', 'A Draft keeps the title it was created with.', 2);
    }
    return resumeDraft(io, options, request);
  }
  return publishNew(io, options, request);
}
