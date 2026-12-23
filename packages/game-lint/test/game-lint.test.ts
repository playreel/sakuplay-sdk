import { zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import type { PackageFile } from '../src/index.js';
import {
  genres,
  isGenre,
  checkVideo,
  contentTypeFor,
  findExternalUrls,
  isGameId,
  limits,
  newGameId,
  parseManifest,
  reviewPackage,
  reviewPackageZip,
  zipPackage,
} from '../src/index.js';

const encoder = new TextEncoder();

function file(path: string, text: string): PackageFile {
  return { path, bytes: encoder.encode(text) };
}

const manifest = { title: 'Tap Tower', genre: 'arcade', orientation: 'portrait' };

function samplePackage(overrides: Record<string, string> = {}): PackageFile[] {
  const files: Record<string, string> = {
    'sakuplay.json': JSON.stringify(manifest),
    'index.html': '<!doctype html><script src="game.js"></script>',
    'game.js': 'localStorage.setItem("best", "1");',
    ...overrides,
  };
  return Object.entries(files).map(([path, text]) => file(path, text));
}

function codes(files: PackageFile[]): string[] {
  const review = reviewPackage(files);
  return review.ok ? [] : review.problems.map((found) => found.code);
}

describe('reviewPackage', () => {
  it('accepts a no-SDK Game and returns its Manifest', () => {
    const review = reviewPackage(samplePackage());
    expect(review).toMatchObject({ ok: true, manifest, warnings: [] });
  });

  it('refuses markup the Game CSP blocks', () => {
    const files = samplePackage({
      'index.html': '<!doctype html>\n<body onload="go()">\n<script>go()</script>',
      'style.css': 'body { background: url(data:image/png;base64,AA) }',
    });
    expect(codes(files)).toEqual(['inline_style', 'inline_script', 'data_url']);
  });

  it('passes a Game whose scripts only risk the CSP, with warnings', () => {
    const review = reviewPackage(
      samplePackage({
        'game.js': "fetch('levels.json');\nalert('hi')",
        'generated/sakuplay-sdk.js': 'Object.assign(globalThis,{sakuplay:a,SakuPlayError:b})',
      }),
    );
    expect(review).toMatchObject({ ok: true, manifest });
    expect(review.warnings.map(({ code, path, line }) => ({ code, path, line }))).toEqual([
      { code: 'network_call', path: 'game.js', line: 1 },
      { code: 'blocked_dialog', path: 'game.js', line: 2 },
      { code: 'stale_sdk', path: 'generated/sakuplay-sdk.js', line: 1 },
    ]);
  });

  it('keeps warnings next to the problems of a refused package', () => {
    const review = reviewPackage(
      samplePackage({ 'index.html': '<script>go()</script>', 'game.js': 'eval(x)' }),
    );
    expect(review).toMatchObject({
      ok: false,
      problems: [{ code: 'inline_script' }],
      warnings: [{ code: 'dynamic_code', path: 'game.js' }],
    });
  });

  it('refuses a package without index.html', () => {
    const files = samplePackage().filter((found) => found.path !== 'index.html');
    expect(codes(files)).toEqual(['index_html_missing']);
  });

  it('refuses a package over 10MB', () => {
    const big = { path: 'assets/big.bin', bytes: new Uint8Array(limits.packageBytes + 1) };
    expect(codes([...samplePackage(), big])).toEqual(['package_too_large']);
  });

  it('refuses too many files and unsafe paths', () => {
    const many = Array.from({ length: limits.packageFiles }, (_, i) => file(`a/${i}.txt`, ''));
    expect(codes([...samplePackage(), ...many])).toEqual(['package_too_many_files']);
    expect(codes([...samplePackage(), file('../escape.js', '')])).toEqual(['package_invalid_path']);
  });

  it('refuses a missing, malformed or landscape Manifest', () => {
    const without = samplePackage().filter((found) => found.path !== 'sakuplay.json');
    expect(codes(without)).toEqual(['manifest_missing']);
    expect(codes(samplePackage({ 'sakuplay.json': '{' }))).toEqual(['manifest_invalid']);
    expect(
      codes(
        samplePackage({
          'sakuplay.json': JSON.stringify({
            title: 'x',
            genre: 'arcade',
            orientation: 'landscape',
          }),
        }),
      ),
    ).toEqual(['manifest_not_portrait']);
    expect(
      codes(samplePackage({ 'sakuplay.json': JSON.stringify({ title: 'x', genre: 'arcade' }) })),
    ).toEqual(['manifest_not_portrait']);
  });

  it('reports every problem at once', () => {
    const files = samplePackage({
      'sakuplay.json': JSON.stringify({ orientation: 'landscape' }),
      'game.js': 'fetch("https://api.example.com/score")',
    }).filter((found) => found.path !== 'index.html');
    expect(codes(files)).toEqual([
      'index_html_missing',
      'manifest_not_portrait',
      'manifest_invalid',
      'external_url',
    ]);
  });
});

describe('parseManifest', () => {
  it('needs one Genre from the fixed list and names them when it is missing or unknown', () => {
    const base = { title: 'x', orientation: 'portrait' };
    const ok = parseManifest(JSON.stringify({ ...base, genre: ' Puzzle ' }));
    expect(ok).toMatchObject({ ok: true, manifest: { genre: 'puzzle' } });
    for (const genre of [undefined, 42, 'platformer']) {
      const refused = parseManifest(JSON.stringify({ ...base, genre }));
      expect(refused.ok).toBe(false);
      if (refused.ok) continue;
      expect(refused.problems).toHaveLength(1);
      expect(refused.problems[0]?.code).toBe('manifest_invalid');
      expect(refused.problems[0]?.message).toContain(genres.join(', '));
    }
    expect(genres.every(isGenre)).toBe(true);
    expect(isGenre('platformer')).toBe(false);
  });

  it('keeps a trimmed description and how to play within their limits', () => {
    const base = { title: 'x', genre: 'arcade', orientation: 'portrait' };
    expect(
      parseManifest(
        JSON.stringify({ ...base, description: ' Stack blocks. ', howToPlay: 'Tap to drop.' }),
      ),
    ).toMatchObject({
      ok: true,
      manifest: { description: 'Stack blocks.', howToPlay: 'Tap to drop.' },
    });
    for (const extra of [
      { description: '' },
      { description: 'x'.repeat(301) },
      { howToPlay: '   ' },
      { howToPlay: 'x'.repeat(501) },
    ]) {
      expect(parseManifest(JSON.stringify({ ...base, ...extra })).ok).toBe(false);
    }
  });

  it('accepts up to 8 credits with a known role', () => {
    const base = { title: 'x', genre: 'arcade', orientation: 'portrait' };
    const credit = { by: ' Claude Opus 5.5 ', role: 'lead', what: 'Wrote the game loop.' };
    expect(parseManifest(JSON.stringify({ ...base, credits: [credit] }))).toMatchObject({
      ok: true,
      manifest: {
        credits: [{ by: 'Claude Opus 5.5', role: 'lead', what: 'Wrote the game loop.' }],
      },
    });
    for (const credits of [
      [],
      [{ by: 'x', role: 'boss' }],
      [{ by: '', role: 'fix' }],
      [{ by: 'x', role: 'fix', what: 'x'.repeat(121) }],
      [{ by: 'x', role: 'fix', tokens: 3 }],
      Array.from({ length: 9 }, () => ({ by: 'x', role: 'fix' })),
    ]) {
      expect(parseManifest(JSON.stringify({ ...base, credits })).ok).toBe(false);
    }
  });

  it('accepts the ADR-0004 data shape with the SDK', () => {
    const result = parseManifest(
      JSON.stringify({
        ...manifest,
        sdk: 1,
        genre: 'arcade',
        data: {
          save: { schema: { type: 'object' } },
          stats: [{ key: 'coins', kind: 'counter' }],
          leaderboards: [{ key: 'score', order: 'desc', showcase: true, min: 0, max: 9999 }],
        },
      }),
    );
    expect(result).toMatchObject({ ok: true, manifest: { data: { save: { maxBytes: 65536 } } } });
  });

  it('refuses data without the SDK, duplicate keys, unknown fields and an empty title', () => {
    const invalid = [
      { ...manifest, data: { stats: [] } },
      {
        ...manifest,
        sdk: 1,
        data: {
          leaderboards: [
            { key: 'score', order: 'desc' },
            { key: 'score', order: 'asc' },
          ],
        },
      },
      {
        ...manifest,
        sdk: 1,
        data: {
          leaderboards: [
            { key: 'score', order: 'desc', showcase: true },
            { key: 'time', order: 'asc', showcase: true },
          ],
        },
      },
      {
        ...manifest,
        sdk: 1,
        data: { leaderboards: [{ key: 'score', order: 'desc', min: 5, max: 1 }] },
      },
      { ...manifest, colour: 'red' },
      { ...manifest, title: ' ' },
      { ...manifest, sdk: 2 },
    ];
    for (const value of invalid) {
      expect(parseManifest(JSON.stringify(value))).toMatchObject({
        ok: false,
        problems: [{ code: 'manifest_invalid' }],
      });
    }
  });

  it('refuses a Save schema the Durable Objects would not run', () => {
    const [usable, ...unusable] = [
      { type: 'object' },
      { type: 'string', pattern: '^(a+)+$' },
      { $ref: 'https://example.com/schema.json' },
      { $ref: '#/$defs/missing' },
    ].map((schema) =>
      JSON.stringify({ ...manifest, sdk: 1, data: { save: { schema, maxBytes: 64 } } }),
    );
    expect(parseManifest(usable ?? '')).toMatchObject({ ok: true });
    for (const text of unusable) {
      expect(parseManifest(text)).toMatchObject({
        ok: false,
        problems: [
          { code: 'manifest_invalid', message: expect.stringContaining('data.save.schema') },
        ],
      });
    }
  });
});

describe('findExternalUrls', () => {
  const external = [
    ['index.html', '<script src="https://cdn.example.com/phaser.js"></script>'],
    ['index.html', "<link rel=stylesheet href='//fonts.example.com/a.css'>"],
    ['index.html', '<img alt="" src=http://example.com/a.png>'],
    ['index.html', '<style>body { background: url(https://example.com/bg.png) }</style>'],
    ['game.js', 'import confetti from "https://esm.sh/confetti";'],
    ['game.js', 'const m = await import(`https://esm.sh/x`);'],
    ['game.js', "fetch('https://api.example.com/score', { method: 'POST' })"],
    ['game.js', "const ws = new WebSocket('wss://live.example.com')"],
    ['game.js', "xhr.open('GET', 'https://api.example.com/x')"],
    ['game.js', "image.src = 'https://example.com/hero.png'"],
    ['game.js', "el.setAttribute('src', '//example.com/x.js')"],
    ['style.css', '@import "https://fonts.example.com/inter.css";'],
    ['style.css', "@font-face { src: url('https://example.com/f.woff2') }"],
    ['index.html', '<meta http-equiv="refresh" content="0; url=https://elsewhere.example/">'],
    ['index.html', "<meta content='5;URL=//elsewhere.example' http-equiv=Refresh>"],
    ['game.js', "location = 'https://elsewhere.example'"],
    ['game.js', "window.location.href = 'https://elsewhere.example'"],
    ['game.js', 'location.assign("https://elsewhere.example")'],
    ['game.js', 'window.location.replace(`//elsewhere.example`)'],
  ] as const;

  it.each(external)('flags %s: %s', (path, text) => {
    expect(findExternalUrls(path, text)).toEqual([
      expect.objectContaining({ code: 'external_url', path, line: 1 }),
    ]);
  });

  const allowed = [
    ['index.html', '<script src="game.js"></script><link rel=stylesheet href="./style.css">'],
    ['index.html', '<a href="https://sakuplay.example">credits</a>'],
    ['game.js', "document.createElementNS('http://www.w3.org/2000/svg', 'svg')"],
    ['game.js', "throw new Error('see https://github.com/example/lib/issues')"],
    ['game.js', "fetch('levels/1.json'); import('./chunk.js')"],
    ['style.css', "body { background: url('assets/bg.png') }"],
    ['readme.txt', 'fetch("https://example.com")'],
    ['game.js', "// fetch('https://api.example.com/score')\nconst a = 'https://not-a-load'"],
    ['game.js', '/* import("https://esm.sh/x")\n   location = "https://x.example" */ run()'],
    ['index.html', '<!-- <script src="https://cdn.example.com/x.js"></script> -->'],
    ['index.html', '<script>/* fetch("https://x.example") */ go()</script>'],
    ['style.css', "/* @import 'https://fonts.example.com/a.css'; */ body {}"],
    ['index.html', '<meta http-equiv="refresh" content="30">'],
  ] as const;

  it.each(allowed)('allows %s: %s', (path, text) => {
    expect(findExternalUrls(path, text)).toEqual([]);
  });

  it('reports the line of each reference', () => {
    const found = findExternalUrls('game.js', "const a = 1;\n\nfetch('https://x.example/y')");
    expect(found).toEqual([expect.objectContaining({ line: 3 })]);
  });

  it('keeps line numbers after multi-line comments and keeps // inside strings', () => {
    const text = "/* one\n two */\nconst u = 'http://a.example'; // x\nfetch('https://b.example')";
    expect(findExternalUrls('game.js', text)).toEqual([
      expect.objectContaining({ line: 4, message: expect.stringContaining('https://b.example') }),
    ]);
  });
});

describe('zip round trip', () => {
  it('reviews a zipped package the same way as the files', () => {
    const review = reviewPackageZip(zipPackage(samplePackage()));
    expect(review).toMatchObject({ ok: true, manifest });
    const paths = review.ok ? review.files.map((found) => found.path).toSorted() : [];
    expect(paths).toEqual(['game.js', 'index.html', 'sakuplay.json']);
  });

  it('refuses bytes that are not a zip', () => {
    expect(reviewPackageZip(encoder.encode('not a zip'))).toMatchObject({
      ok: false,
      problems: [{ code: 'package_invalid_zip' }],
      warnings: [],
    });
  });

  it('refuses a zip whose content inflates past 10MB without inflating it', () => {
    const bomb = zipSync({ 'zeros.bin': new Uint8Array(limits.packageBytes + 1) }, { level: 9 });
    expect(bomb.byteLength).toBeLessThan(limits.packageBytes);
    expect(reviewPackageZip(bomb)).toMatchObject({
      ok: false,
      problems: [{ code: 'package_too_large' }],
    });
  });

  it('stops inflating once the real output passes 10MB, even when the sizes are forged', () => {
    const bomb = zipSync(
      { 'index.html': new Uint8Array(limits.packageBytes * 4) },
      { level: 9, mtime: new Date('2000-01-01T00:00:00Z') },
    );
    const view = new DataView(bomb.buffer, bomb.byteOffset, bomb.byteLength);
    view.setUint32(22, 100, true);
    const central = bomb.findLastIndex(
      (_, i) => i + 3 < bomb.length && view.getUint32(i, true) === 0x02014b50,
    );
    expect(central).toBeGreaterThan(0);
    view.setUint32(central + 24, 100, true);
    expect(reviewPackageZip(bomb)).toMatchObject({
      ok: false,
      problems: [{ code: 'package_too_large' }],
    });
  });

  it('refuses a truncated zip', () => {
    const noise = crypto.getRandomValues(new Uint8Array(20_000));
    const zip = zipPackage([{ path: 'index.html', bytes: noise }]);
    expect(reviewPackageZip(zip.subarray(0, zip.byteLength / 2))).toMatchObject({
      ok: false,
      problems: [{ code: 'package_invalid_zip' }],
    });
  });

  it('refuses a zip with a path that escapes the package', () => {
    const files = [...samplePackage(), file('../../etc/passwd', 'x')];
    const zip = zipSync(Object.fromEntries(files.map((found) => [found.path, found.bytes])));
    expect(reviewPackageZip(zip)).toMatchObject({
      ok: false,
      problems: [{ code: 'package_invalid_path' }],
    });
  });
});

describe('checkVideo', () => {
  const portrait = { durationSeconds: 12, width: 720, height: 1280 };

  it('accepts a 5-60s portrait video up to 720x1280 and 20MB', () => {
    expect(checkVideo(portrait)).toEqual([]);
    expect(checkVideo({ ...portrait, durationSeconds: 5, bytes: limits.videoBytes })).toEqual([]);
    expect(checkVideo({ ...portrait, durationSeconds: 60 })).toEqual([]);
  });

  it.each([
    [{ ...portrait, durationSeconds: 4.9 }, 'video_too_short'],
    [{ ...portrait, durationSeconds: 60.5 }, 'video_too_long'],
    [{ ...portrait, width: 1280, height: 720 }, 'video_not_portrait'],
    [{ ...portrait, width: 720, height: 720 }, 'video_not_portrait'],
    [{ ...portrait, width: 1080, height: 1920 }, 'video_dimensions'],
    [{ ...portrait, width: 721, height: 1280 }, 'video_dimensions'],
    [{ ...portrait, bytes: limits.videoBytes + 1 }, 'video_too_large'],
  ])('refuses %o with %s', (video, code) => {
    expect(checkVideo(video).map((found) => found.code)).toEqual([code]);
  });
});

describe('gameId', () => {
  it('is 12 lowercase base32 characters from the random source', () => {
    const id = newGameId((length) => Uint8Array.from({ length }, (_, i) => i * 7));
    expect(id).toMatch(/^[a-z2-7]{12}$/);
    expect(isGameId(id)).toBe(true);
    expect(newGameId((length) => new Uint8Array(length))).toBe('aaaaaaaaaaaa');
  });

  it('accepts 10-12 characters and nothing else', () => {
    expect(
      ['abcdefghij', 'abcdefghijk2', 'abc', 'ABCDEFGHIJKL', 'abcdefghij01', 'abcdefghijklm'].map(
        isGameId,
      ),
    ).toEqual([true, true, false, false, false, false]);
  });
});

describe('contentTypeFor', () => {
  it('maps common game asset extensions', () => {
    expect(contentTypeFor('index.html')).toBe('text/html; charset=utf-8');
    expect(contentTypeFor('js/game.MJS')).toBe('text/javascript; charset=utf-8');
    expect(contentTypeFor('a/b.wasm')).toBe('application/wasm');
    expect(contentTypeFor('LICENSE')).toBe('application/octet-stream');
    expect(contentTypeFor('a.dir/LICENSE')).toBe('application/octet-stream');
  });
});
