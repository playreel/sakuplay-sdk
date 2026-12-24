import { describe, expect, it } from 'vitest';
import { reviewPackage } from '../src/index.js';

const encoder = new TextEncoder();
const manifest = JSON.stringify({ title: 'Tap', genre: 'arcade', orientation: 'portrait' });

function codes(html: string, others: readonly string[] = []) {
  const review = reviewPackage([
    { path: 'sakuplay.json', bytes: encoder.encode(manifest) },
    { path: 'index.html', bytes: encoder.encode(html) },
    ...others.map((path) => ({ path, bytes: encoder.encode('1;') })),
  ]);
  return review.ok ? [] : review.problems.map(({ code, line }) => [code, line]);
}

describe('scripts index.html links', () => {
  it.each([
    '<p></p>\n<script src="game.js"></script>',
    '<p></p>\n<script type="module" src="./js/Game.js"></script>',
    '<p></p>\n<script defer src="/game.js?v=2"></script>',
  ])('refuses %j when the file is missing', (html) => {
    expect(codes(html, ['js/game.js'])).toEqual([['script_missing', 2]]);
  });

  it.each([
    ['<script src="./js/my%20game.js?v=1"></script>', 'js/my game.js'],
    ['<script src="/game.js"></script>', 'game.js'],
    ['<!-- <script src="old.js"></script> -->', 'game.js'],
    ['<script type="text/template" src="x.html"></script>', 'game.js'],
    ['<script src="/__sakuplay/load"></script>', 'game.js'],
    ['<base href="js/"><script src="game.js"></script>', 'js/game.js'],
  ])('accepts %j', (html, path) => {
    expect(codes(html, [path])).toEqual([]);
  });
});
