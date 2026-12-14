import { describe, expect, it } from 'vitest';
import { packageFileList, reviewPackage } from '../src/index.js';

const encoder = new TextEncoder();

function filesWith(preload: string[]) {
  return Object.entries({
    'sakuplay.json': JSON.stringify({
      title: 'Cards',
      genre: 'arcade',
      orientation: 'portrait',
      preload,
    }),
    'index.html': '<!doctype html>',
    'art/card.png': 'one',
    'art/deck/card.png': 'two',
    'sound/card.wav': 'three',
  }).map(([path, content]) => ({ path, bytes: encoder.encode(content) }));
}

describe('package preload', () => {
  it('expands nested globs and exact paths without duplicating assets', () => {
    const files = filesWith(['art/**/*.png', 'art/card.png', 'sound/card.wav']);
    const reviewed = reviewPackage(files);
    if (!reviewed.ok) throw new Error(JSON.stringify(reviewed.problems));
    expect(packageFileList(reviewed.files, reviewed.manifest.preload).preload).toEqual([
      'art/card.png',
      'art/deck/card.png',
      'sound/card.wav',
    ]);
  });

  it.each(['../art/*.png', 'art/*.webp'])('refuses invalid or unmatched pattern %s', (pattern) => {
    expect(reviewPackage(filesWith([pattern]))).toMatchObject({
      ok: false,
      problems: [{ code: 'manifest_invalid', path: 'sakuplay.json' }],
    });
  });
});
