import { expect, it } from 'vitest';
import { reviewPackage } from '../src/index.js';

const encoder = new TextEncoder();
const js = encoder.encode(' '.repeat(160 * 1024));

function warnings(html: string) {
  return reviewPackage([
    { path: 'index.html', bytes: encoder.encode(html) },
    {
      path: 'sakuplay.json',
      bytes: encoder.encode('{"title":"Tap","genre":"arcade","orientation":"portrait","sdk":1}'),
    },
    { path: 'a.js', bytes: js },
    { path: 'b.js', bytes: js },
    { path: 'boot.js', bytes: encoder.encode('void window.sakuplay.ready();') },
  ]).warnings;
}

it('warns when synchronous assets before ready exceed 300 KiB together', () => {
  expect(
    warnings(
      '<script src="./a.js?v=1"></script>\n<script src="b.js"></script><script src="boot.js"></script>',
    ),
  ).toEqual([
    expect.objectContaining({ code: 'large_blocking_scripts', path: 'index.html', line: 2 }),
  ]);
});

it('skips deferred, module, async and post-ready assets', () => {
  expect(
    warnings(
      [
        '<!-- <script src="b.js"></script> -->',
        '<script src="a.js"></script>',
        '<script src="b.js" async></script>',
        '<script src="b.js" defer></script>',
        '<script src="b.js" type="module"></script>',
        '<script src="boot.js"></script>',
        '<script src="b.js"></script>',
      ].join('\n'),
    ),
  ).toEqual([]);
});
