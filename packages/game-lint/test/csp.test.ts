import { describe, expect, it } from 'vitest';
import { findCspErrors, findCspWarnings } from '../src/index.js';

describe('findCspErrors', () => {
  const blocked = [
    ['inline_script', 'index.html', '<script>startGame()</script>'],
    ['inline_script', 'index.html', '<script type="module">import "./a.js"</script>'],
    ['inline_script', 'index.html', '<SCRIPT type=text/javascript>go()</SCRIPT>'],
    ['inline_style', 'index.html', '<style>body { margin: 0 }</style>'],
    ['inline_style', 'index.html', '<div style="overflow:hidden"></div>'],
    ['inline_style', 'index.html', "<body onload='start()'>"],
    ['inline_style', 'index.htm', '<button type=button onClick=go()>Go</button>'],
    ['data_url', 'index.html', '<img alt="" src="data:image/png;base64,AAAA">'],
    ['data_url', 'index.html', "<link rel=icon href='data:image/x-icon;base64,AA'>"],
    ['data_url', 'index.html', '<img alt="" srcset="a.png 1x, data:image/png;base64,AA 2x">'],
    ['blob_url', 'index.html', '<video src="blob:https://x.example/1"></video>'],
    ['data_url', 'style.css', "body { background: url('data:image/png;base64,AAAA') }"],
    ['data_url', 'style.css', '@font-face { src: url( data:font/woff2;base64,AA ) }'],
    ['blob_url', 'style.css', 'body { background: url("blob:abc") }'],
  ] as const;

  it.each(blocked)('reports %s in %s: %s', (code, path, text) => {
    expect(findCspErrors(path, text)).toEqual([
      expect.objectContaining({ code, path, line: 1, message: expect.stringContaining(path) }),
    ]);
  });

  it('reports CSS data: URLs inside a <style> block and a style attribute too', () => {
    const text = '<style>\nb { background: url(data:image/png;base64,A) }\n</style>';
    expect(findCspErrors('index.html', text).map(({ code, line }) => [code, line])).toEqual([
      ['inline_style', 1],
      ['data_url', 2],
    ]);
    const attribute = '<p style="background:url(data:image/png;base64,A)"></p>';
    expect(findCspErrors('index.html', attribute).map(({ code }) => code)).toEqual([
      'inline_style',
      'data_url',
    ]);
  });

  const allowed = [
    ['index.html', '<script src="game.js"></script><link rel=stylesheet href="style.css">'],
    ['index.html', '<script src="game.js">\n</script>'],
    ['index.html', '<script type="application/json">{"level":1}</script>'],
    ['index.html', '<script type="text/template"><div style="x"></div></script>'],
    ['index.html', '<a href="data:text/plain,hi">download</a>'],
    ['index.html', '<!-- <script>go()</script> <div style="x"> -->'],
    ['index.html', '<script src="a.js">/* nothing */</script>'],
    ['index.html', '<p>style="x" onload=y is text</p>'],
    ['index.html', '<img alt="" src="sprites/data.png" data-src="data:x">'],
    ['style.css', "/* url('data:image/png;base64,AAAA') */ body { background: url(bg.png) }"],
    ['game.js', '<script>go()</script>'],
    ['image.svg', '<svg><style>circle { fill: red }</style></svg>'],
  ] as const;

  it.each(allowed)('allows %s: %s', (path, text) => {
    expect(findCspErrors(path, text)).toEqual([]);
  });

  it('reports each line of a multi-line page', () => {
    const text = '<!doctype html>\n<body>\n<div style="a"></div>\n<script>\ngo()\n</script>';
    expect(findCspErrors('index.html', text)).toEqual([
      expect.objectContaining({ code: 'inline_style', line: 3 }),
      expect.objectContaining({ code: 'inline_script', line: 4 }),
    ]);
  });
});

describe('findCspWarnings', () => {
  const risky = [
    ['network_call', "fetch('levels/1.json')"],
    ['network_call', 'await window.fetch(url)'],
    ['network_call', 'const xhr = new XMLHttpRequest()'],
    ['network_call', 'navigator.sendBeacon("score", data)'],
    ['worker', "new Worker('physics.js')"],
    ['worker', 'new SharedWorker(url)'],
    ['worker', "importScripts('lib.js')"],
    ['worker', "navigator.serviceWorker.register('sw.js')"],
    ['dynamic_code', 'eval(source)'],
    ['dynamic_code', "const f = new Function('a', 'return a')"],
    ['dynamic_code', "Function('return this')()"],
    ['dynamic_code', 'await WebAssembly.instantiate(bytes)'],
    ['dynamic_code', 'WebAssembly.compileStreaming(response)'],
    ['dynamic_code', "setTimeout('tick()', 10)"],
    ['blocked_dialog', "alert('Game over')"],
    ['blocked_dialog', 'if (window.confirm("Restart?")) restart()'],
    ['blocked_dialog', 'const name = prompt("Name?")'],
    ['blocked_dialog', "window.open('help.html')"],
    ['data_url', "image.src = 'data:image/png;base64,AAAA'"],
    ['data_url', 'const sound = `data:audio/wav;base64,${wav}`'],
    ['blob_url', 'img.src = URL.createObjectURL(blob)'],
    ['blob_url', "if (url.startsWith('blob:')) revoke(url)"],
  ] as const;

  it.each(risky)('warns %s: %s', (code, text) => {
    expect(findCspWarnings('game.js', text)).toEqual([
      expect.objectContaining({ code, path: 'game.js', line: 1 }),
    ]);
  });

  const allowed = [
    'cache.fetch(key); loader.eval(x); dialog.alert(); obj.open("x")',
    'const retrieve = fetchLevel(1); evaluate(); alerted = true;',
    'el.style.width = "10px"; el.dataset.src = "data.json"',
    "// fetch('levels/1.json')\n/* new Worker('a.js'); eval(x) */ go()",
    'setTimeout(tick, 10); setInterval(() => step(), 16)',
    "const label = 'metadata:'",
  ];

  it.each(allowed)('allows %s', (text) => {
    expect(findCspWarnings('game.js', text)).toEqual([]);
  });

  it('reports one warning per code and file, at the first line, with the count', () => {
    const text = "const a = 1;\nfetch('a.json');\nfetch('b.json');\nfetch('c.json')";
    expect(findCspWarnings('lib/three.js', text)).toEqual([
      expect.objectContaining({
        code: 'network_call',
        path: 'lib/three.js',
        line: 2,
        message: expect.stringContaining('2 more'),
      }),
    ]);
  });

  it('scans inline script bodies in HTML but not markup text', () => {
    const text = '<p>Call fetch(here) or alert(me)</p>\n<script>\nalert(1)\n</script>';
    expect(findCspWarnings('index.html', text)).toEqual([
      expect.objectContaining({ code: 'blocked_dialog', path: 'index.html', line: 3 }),
    ]);
  });

  it('skips files that are not scripts or markup', () => {
    expect(findCspWarnings('notes.txt', 'fetch("a")')).toEqual([]);
    expect(findCspWarnings('style.css', 'fetch("a")')).toEqual([]);
  });
});
