import { mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Problem } from '@sakuplay/game-lint';
import {
  checkIntroReel,
  checkPoster,
  checkVideoBytes,
  introReelSpec,
  limits,
  posterSpec,
} from '@sakuplay/game-lint';
import type { Io } from './io.js';
import { CliRefusal } from './refusal.js';

export interface IntroReel {
  video: Uint8Array<ArrayBuffer>;
  poster: Uint8Array<ArrayBuffer>;
  transcoded: boolean;
}

const notFixedByTranscoding = new Set(['video_too_short', 'video_too_long', 'video_not_portrait']);

const posterQualities = [4, 10, 20];

export const transcodeArgs = (input: string, output: string): string[] => [
  '-y',
  '-loglevel',
  'error',
  '-i',
  input,
  '-map',
  '0:v:0',
  '-map',
  '0:a:0?',
  '-vf',
  `scale=w='min(${limits.videoMaxShortSide},iw)':h='min(${limits.videoMaxLongSide},ih)':force_original_aspect_ratio=decrease:force_divisible_by=2`,
  '-c:v',
  'libx264',
  '-profile:v',
  'high',
  '-pix_fmt',
  'yuv420p',
  '-preset',
  'medium',
  '-crf',
  '23',
  '-maxrate',
  '2400k',
  '-bufsize',
  '4800k',
  '-c:a',
  'aac',
  '-b:a',
  '128k',
  '-ac',
  '2',
  '-t',
  String(limits.videoMaxSeconds),
  '-movflags',
  '+faststart',
  output,
];

export const posterArgs = (input: string, output: string, quality: number): string[] => [
  '-y',
  '-loglevel',
  'error',
  '-i',
  input,
  '-frames:v',
  '1',
  '-q:v',
  String(quality),
  output,
];

async function sizeOf(path: string, code: string, what: string): Promise<number> {
  try {
    return (await stat(path)).size;
  } catch (error) {
    throw new CliRefusal(code, `Cannot read the ${what} ${path}: ${(error as Error).message}`);
  }
}

async function readBytes(path: string): Promise<Uint8Array<ArrayBuffer>> {
  return new Uint8Array(await readFile(path));
}

async function probe(
  path: string,
): Promise<{ bytes?: Uint8Array<ArrayBuffer>; problems: Problem[] }> {
  const size = await sizeOf(path, 'video_unreadable', 'Intro Reel');
  const tooLarge = checkVideoBytes(size);
  if (tooLarge.length > 0) return { problems: tooLarge };
  const bytes = await readBytes(path);
  const checked = checkIntroReel(bytes);
  return { bytes, problems: checked.ok ? [] : checked.problems };
}

async function ffmpeg(io: Io, args: string[], missing: () => CliRefusal): Promise<void> {
  const ran = io.runTool ? await io.runTool('ffmpeg', args) : { status: 'missing' as const };
  if (ran.status === 'missing') throw missing();
  if (ran.status === 'failed') {
    throw new CliRefusal('ffmpeg_failed', `ffmpeg failed: ${ran.output.trim() || 'no output'}`);
  }
}

function needsFfmpeg(path: string, problems: readonly Problem[]): CliRefusal {
  return new CliRefusal(
    'ffmpeg_missing',
    `${path} does not meet the Intro Reel spec and ffmpeg is not on PATH to convert it. Install ffmpeg, or pass ${introReelSpec}.`,
    1,
    problems,
  );
}

async function transcoded(io: Io, path: string, work: string, problems: Problem[]) {
  io.stderr(`Converting the Intro Reel to the spec with ffmpeg (${problems[0]?.code})...\n`);
  const output = join(work, 'intro.mp4');
  await ffmpeg(io, transcodeArgs(path, output), () => needsFfmpeg(path, problems));
  const bytes = await readBytes(output);
  const checked = checkIntroReel(bytes);
  if (!checked.ok) throw CliRefusal.fromProblems(checked.problems);
  return { bytes, path: output };
}

export async function readPoster(path: string): Promise<Uint8Array<ArrayBuffer>> {
  await sizeOf(path, 'poster_invalid', 'poster');
  const bytes = await readBytes(path);
  const problems = checkPoster(bytes);
  if (problems.length > 0) throw CliRefusal.fromProblems(problems);
  return bytes;
}

const posterNeedsFfmpeg = () =>
  new CliRefusal(
    'ffmpeg_missing',
    `Pass --poster <file> (${posterSpec}), or install ffmpeg to take it from the first frame.`,
  );

async function firstFrame(io: Io, video: string, work: string): Promise<Uint8Array<ArrayBuffer>> {
  const output = join(work, 'poster.jpg');
  async function attempt(qualities: readonly number[]): Promise<Uint8Array<ArrayBuffer>> {
    const [quality = 31, ...rest] = qualities;
    await ffmpeg(io, posterArgs(video, output, quality), posterNeedsFfmpeg);
    const bytes = await readBytes(output);
    const problems = checkPoster(bytes);
    if (problems.length === 0) return bytes;
    if (rest.length === 0) throw CliRefusal.fromProblems(problems);
    return attempt(rest);
  }
  return attempt(posterQualities);
}

export async function prepareIntroReel(
  io: Io,
  videoPath: string,
  posterPath: string | undefined,
): Promise<IntroReel> {
  const probed = await probe(videoPath);
  const unfixable = probed.problems.filter((found) => notFixedByTranscoding.has(found.code));
  if (unfixable.length > 0) throw CliRefusal.fromProblems(probed.problems);
  const work = await mkdtemp(join(tmpdir(), 'sakuplay-reel-'));
  try {
    const video =
      probed.bytes && probed.problems.length === 0
        ? { bytes: probed.bytes, path: videoPath }
        : await transcoded(io, videoPath, work, probed.problems);
    const poster =
      posterPath === undefined
        ? await firstFrame(io, video.path, work)
        : await readPoster(posterPath);
    return { video: video.bytes, poster, transcoded: video.path !== videoPath };
  } finally {
    await rm(work, { recursive: true, force: true });
  }
}
