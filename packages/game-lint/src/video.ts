import { formatBytes, limits } from './limits.js';
import type { Mp4Facts } from './mp4.js';
import { probeMp4 } from './mp4.js';
import type { Problem } from './problem.js';
import { problem } from './problem.js';

export interface VideoFacts {
  durationSeconds: number;
  width: number;
  height: number;
  bytes?: number | undefined;
}

export interface CheckedVideo {
  durationSeconds: number;
  width: number;
  height: number;
  bytes: number;
}

export type IntroReelCheck = { ok: true; video: CheckedVideo } | { ok: false; problems: Problem[] };

export const introReelSpec = `an MP4 (ftyp first, moov before mdat: ffmpeg -movflags +faststart) with H.264 (avc1) video and, if any, AAC (mp4a) audio, portrait, at most ${limits.videoMaxShortSide}x${limits.videoMaxLongSide}, ${limits.videoMinSeconds}-${limits.videoMaxSeconds}s long and at most ${formatBytes(limits.videoBytes)}`;

export const posterSpec = `a JPEG of at most ${formatBytes(limits.posterBytes)}`;

const videoCodec = 'avc1';
const audioCodec = 'mp4a';

export function checkVideoBytes(bytes: number): Problem[] {
  if (bytes <= limits.videoBytes) return [];
  return [
    problem(
      'video_too_large',
      `The Intro Reel is ${formatBytes(bytes)}; the limit is ${formatBytes(limits.videoBytes)}.`,
    ),
  ];
}

function checkDuration(seconds: number): Problem[] {
  const shown = seconds.toFixed(1);
  if (seconds < limits.videoMinSeconds) {
    return [
      problem(
        'video_too_short',
        `The Intro Reel is ${shown}s; it must be at least ${limits.videoMinSeconds}s.`,
      ),
    ];
  }
  if (seconds > limits.videoMaxSeconds) {
    return [
      problem(
        'video_too_long',
        `The Intro Reel is ${shown}s; it must be at most ${limits.videoMaxSeconds}s.`,
      ),
    ];
  }
  return [];
}

function checkDimensions(width: number, height: number): Problem[] {
  const size = `${width}x${height}`;
  if (height <= width) {
    return [
      problem(
        'video_not_portrait',
        `The Intro Reel is ${size}; it must be portrait (taller than wide).`,
      ),
    ];
  }
  if (height > limits.videoMaxLongSide || width > limits.videoMaxShortSide) {
    return [
      problem(
        'video_dimensions',
        `The Intro Reel is ${size}; it must fit in ${limits.videoMaxShortSide}x${limits.videoMaxLongSide}.`,
      ),
    ];
  }
  return [];
}

export function checkVideo(video: VideoFacts): Problem[] {
  return [
    ...(video.bytes === undefined ? [] : checkVideoBytes(video.bytes)),
    ...checkDuration(video.durationSeconds),
    ...checkDimensions(video.width, video.height),
  ];
}

function checkContainer(facts: Mp4Facts): Problem[] {
  if (facts.fragmented) {
    return [
      problem(
        'video_not_faststart',
        'The Intro Reel is a fragmented MP4; write a plain one with ffmpeg -movflags +faststart.',
      ),
    ];
  }
  if (!facts.faststart) {
    return [
      problem(
        'video_not_faststart',
        'The Intro Reel has its moov box after mdat; move it to the front with ffmpeg -movflags +faststart.',
      ),
    ];
  }
  return [];
}

function checkCodecs(facts: Mp4Facts): Problem[] {
  const videos = facts.tracks.filter((track) => track.handler === 'vide');
  const audios = facts.tracks.filter((track) => track.handler === 'soun');
  const found: Problem[] = [];
  if (videos.length !== 1 || videos[0]?.codec !== videoCodec) {
    const codecs = videos.map((track) => track.codec ?? 'unknown').join(', ') || 'none';
    found.push(
      problem(
        'video_codec_unsupported',
        `The Intro Reel needs exactly one H.264 (avc1) video track; it has: ${codecs}.`,
      ),
    );
  }
  const otherAudio = audios.filter((track) => track.codec !== audioCodec);
  if (otherAudio.length > 0) {
    found.push(
      problem(
        'video_codec_unsupported',
        `The Intro Reel audio must be AAC (mp4a); it has: ${otherAudio.map((track) => track.codec ?? 'unknown').join(', ')}.`,
      ),
    );
  }
  return found;
}

export function checkIntroReel(bytes: Uint8Array): IntroReelCheck {
  const tooLarge = checkVideoBytes(bytes.byteLength);
  if (tooLarge.length > 0) return { ok: false, problems: tooLarge };
  const probed = probeMp4(bytes);
  if (!probed.ok) {
    const code = probed.reason === 'not_mp4' ? 'video_not_mp4' : 'video_unreadable';
    return {
      ok: false,
      problems: [problem(code, `The Intro Reel is not a usable MP4: ${probed.detail}.`)],
    };
  }
  const { facts } = probed;
  const shown = facts.tracks.find((track) => track.handler === 'vide');
  const video = {
    durationSeconds: facts.durationSeconds,
    width: shown?.width ?? 0,
    height: shown?.height ?? 0,
    bytes: bytes.byteLength,
  };
  const problems = [
    ...checkContainer(facts),
    ...checkCodecs(facts),
    ...(shown ? checkDimensions(video.width, video.height) : []),
    ...checkDuration(video.durationSeconds),
  ];
  return problems.length > 0 ? { ok: false, problems } : { ok: true, video };
}

const jpegMagic = [0xff, 0xd8, 0xff];

export function checkPoster(bytes: Uint8Array): Problem[] {
  if (bytes.byteLength > limits.posterBytes) {
    return [
      problem(
        'poster_too_large',
        `The poster is ${formatBytes(bytes.byteLength)}; the limit is ${formatBytes(limits.posterBytes)}.`,
      ),
    ];
  }
  if (!jpegMagic.every((byte, at) => bytes[at] === byte)) {
    return [
      problem('poster_invalid', 'The poster must be a JPEG image (it starts with FF D8 FF).'),
    ];
  }
  return [];
}
