import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { checkIntroReel, checkPoster, limits, probeMp4 } from '../src/index.js';
import { maxBoxes } from '../src/mp4.js';
import type { Mp4Spec } from './mp4-builder.js';
import { box, buildJpeg, buildMp4 } from './mp4-builder.js';

const portrait: Mp4Spec = { seconds: 12, width: 720, height: 1280 };

function codes(spec: Mp4Spec): string[] {
  const checked = checkIntroReel(buildMp4(spec));
  return checked.ok ? [] : checked.problems.map((found) => found.code);
}

describe('probeMp4', () => {
  it('reads duration, display size, codecs and box order', () => {
    expect(probeMp4(buildMp4(portrait))).toEqual({
      ok: true,
      facts: {
        durationSeconds: 12,
        tracks: [
          { handler: 'vide', codec: 'avc1', width: 720, height: 1280 },
          { handler: 'soun', codec: 'mp4a', width: 0, height: 0 },
        ],
        faststart: true,
        fragmented: false,
      },
    });
  });

  it('reads version 1 mvhd and tkhd boxes', () => {
    const probed = probeMp4(buildMp4({ ...portrait, seconds: 7.5, version1: true }));
    expect(probed).toMatchObject({
      ok: true,
      facts: { durationSeconds: 7.5, tracks: [{ width: 720, height: 1280 }, {}] },
    });
  });

  it('swaps width and height for a quarter-turn display matrix', () => {
    const probed = probeMp4(buildMp4({ ...portrait, quarterTurn: true }));
    expect(probed).toMatchObject({
      ok: true,
      facts: { tracks: [{ width: 720, height: 1280 }, {}] },
    });
  });

  it('sees moov after mdat and a fragmented movie', () => {
    expect(probeMp4(buildMp4({ ...portrait, mdatFirst: true }))).toMatchObject({
      ok: true,
      facts: { faststart: false },
    });
    expect(probeMp4(buildMp4({ ...portrait, fragmented: true }))).toMatchObject({
      ok: true,
      facts: { fragmented: true },
    });
  });

  it('calls a file without ftyp not an MP4', () => {
    expect(probeMp4(new TextEncoder().encode('<!doctype html>'))).toMatchObject({
      ok: false,
      reason: 'not_mp4',
    });
    expect(probeMp4(new Uint8Array())).toMatchObject({ ok: false, reason: 'not_mp4' });
  });

  it('calls a truncated or box-less MP4 unreadable', () => {
    const whole = buildMp4(portrait);
    expect(probeMp4(whole.subarray(0, 60))).toMatchObject({ ok: false, reason: 'unreadable' });
    const ftyp = box('ftyp', new TextEncoder().encode('isom\0\0\0\0'));
    expect(probeMp4(ftyp)).toMatchObject({ ok: false, reason: 'unreadable' });
    const noMdat = new Uint8Array([...ftyp, ...box('moov', box('mvhd', new Uint8Array(100)))]);
    expect(probeMp4(noMdat)).toMatchObject({
      ok: false,
      reason: 'unreadable',
      detail: 'it has no mdat box',
    });
  });

  it('reads a 64-bit box size', () => {
    const plain = buildMp4(portrait);
    const ftypSize = new DataView(plain.buffer).getUint32(0);
    const mdatAt =
      plain.findIndex(
        (_, at) => at > ftypSize && String.fromCharCode(...plain.subarray(at, at + 4)) === 'mdat',
      ) - 4;
    const mdatSize = new DataView(plain.buffer).getUint32(mdatAt);
    const large = new Uint8Array(plain.byteLength + 8);
    large.set(plain.subarray(0, mdatAt));
    const view = new DataView(large.buffer);
    view.setUint32(mdatAt, 1);
    large.set(new TextEncoder().encode('mdat'), mdatAt + 4);
    view.setBigUint64(mdatAt + 8, BigInt(mdatSize + 8));
    large.set(plain.subarray(mdatAt + 8), mdatAt + 16);
    expect(probeMp4(large)).toMatchObject({ ok: true, facts: { faststart: true } });
  });
});

function seeded(seed: number) {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}

describe('probeMp4 on hostile input', () => {
  const ftyp = box('ftyp', new TextEncoder().encode('isom\0\0\0\0'));

  it('gives up on a file made of millions of tiny boxes without building them all', () => {
    const tiny = new Uint8Array(limits.videoBytes);
    const view = new DataView(tiny.buffer);
    tiny.set(ftyp);
    for (let at = ftyp.byteLength; at + 8 <= tiny.byteLength; at += 8) {
      view.setUint32(at, 8);
      tiny.set([0x66, 0x72, 0x65, 0x65], at + 4);
    }
    const started = performance.now();
    expect(probeMp4(tiny)).toEqual({
      ok: false,
      reason: 'unreadable',
      detail: `it has more than ${maxBoxes} boxes`,
    });
    expect(performance.now() - started).toBeLessThan(1000);
  });

  it('stops scanning the top level once moov and mdat are found', () => {
    const tail = new Uint8Array(8 * (maxBoxes + 10));
    const view = new DataView(tail.buffer);
    for (let at = 0; at < tail.byteLength; at += 8) {
      view.setUint32(at, 8);
      tail.set([0x66, 0x72, 0x65, 0x65], at + 4);
    }
    const file = new Uint8Array([...buildMp4(portrait), ...tail]);
    expect(probeMp4(file)).toMatchObject({ ok: true, facts: { durationSeconds: 12 } });
  });

  it('never throws on noise, mutations or truncations of a valid file', () => {
    const random = seeded(12);
    const valid = buildMp4(portrait);
    for (let round = 0; round < 3000; round += 1) {
      const input =
        round % 3 === 0
          ? Uint8Array.from({ length: Math.floor(random() * 512) }, () => random() * 256)
          : round % 3 === 1
            ? valid.map((byte) => (random() < 0.02 ? Math.floor(random() * 256) : byte))
            : valid.subarray(0, Math.floor(random() * valid.byteLength));
      if (round % 3 === 0) input.set(ftyp.subarray(0, Math.min(8, input.byteLength)));
      const probed = probeMp4(input);
      expect(['not_mp4', 'unreadable', undefined]).toContain(probed.ok ? undefined : probed.reason);
      expect(() => checkIntroReel(input)).not.toThrow();
    }
  });
});

describe('checkIntroReel', () => {
  it('accepts a spec MP4 with or without AAC audio and reports its facts', () => {
    const bytes = buildMp4(portrait);
    expect(checkIntroReel(bytes)).toEqual({
      ok: true,
      video: { durationSeconds: 12, width: 720, height: 1280, bytes: bytes.byteLength },
    });
    expect(codes({ ...portrait, audioCodec: null })).toEqual([]);
    expect(codes({ ...portrait, width: 540, height: 960, seconds: 5 })).toEqual([]);
    expect(codes({ ...portrait, seconds: 60 })).toEqual([]);
  });

  it.each([
    ['video_not_faststart', { mdatFirst: true }],
    ['video_not_faststart', { fragmented: true }],
    ['video_codec_unsupported', { videoCodec: 'hvc1' }],
    ['video_codec_unsupported', { audioCodec: 'Opus' }],
    ['video_not_portrait', { width: 1280, height: 720 }],
    ['video_dimensions', { width: 1080, height: 1920 }],
    ['video_too_short', { seconds: 4.9 }],
    ['video_too_long', { seconds: 60.5 }],
  ] satisfies [string, Partial<Mp4Spec>][])('refuses %s', (code, change) => {
    expect(codes({ ...portrait, ...change })).toEqual([code]);
  });

  it('refuses a file over 20MB before parsing it', () => {
    const checked = checkIntroReel(new Uint8Array(limits.videoBytes + 1));
    expect(checked).toMatchObject({ ok: false, problems: [{ code: 'video_too_large' }] });
  });

  it('refuses something that is not an MP4 and a broken MP4', () => {
    expect(checkIntroReel(new TextEncoder().encode('{"fakeVideo":true}'))).toMatchObject({
      ok: false,
      problems: [{ code: 'video_not_mp4' }],
    });
    expect(checkIntroReel(buildMp4(portrait).subarray(0, 60))).toMatchObject({
      ok: false,
      problems: [{ code: 'video_unreadable' }],
    });
  });

  it('lists every failed check at once', () => {
    expect(codes({ ...portrait, mdatFirst: true, videoCodec: 'vp09', seconds: 90 })).toEqual([
      'video_not_faststart',
      'video_codec_unsupported',
      'video_too_long',
    ]);
  });
});

describe('the sample Intro Reels rendered by ffmpeg', () => {
  it.each(['no-sdk-sample', 'sdk-sample'])('%s meets the spec', (sample) => {
    const dir = new URL(`../../../games/examples/${sample}/`, import.meta.url);
    const checked = checkIntroReel(new Uint8Array(readFileSync(new URL('intro.mp4', dir))));
    expect(checked).toMatchObject({ ok: true, video: { width: 720, height: 1280 } });
    expect(checkPoster(new Uint8Array(readFileSync(new URL('poster.jpg', dir))))).toEqual([]);
  });
});

describe('checkPoster', () => {
  it('accepts a JPEG up to 300KB', () => {
    expect(checkPoster(buildJpeg())).toEqual([]);
    expect(checkPoster(buildJpeg(limits.posterBytes))).toEqual([]);
  });

  it('refuses a non-JPEG and an oversize poster', () => {
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    expect(checkPoster(png).map((found) => found.code)).toEqual(['poster_invalid']);
    expect(checkPoster(new Uint8Array()).map((found) => found.code)).toEqual(['poster_invalid']);
    expect(checkPoster(buildJpeg(limits.posterBytes + 1)).map((found) => found.code)).toEqual([
      'poster_too_large',
    ]);
  });
});
