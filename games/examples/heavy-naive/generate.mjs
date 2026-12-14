import { copyFile, mkdir, writeFile } from 'node:fs/promises';
import { createCipheriv } from 'node:crypto';
import { crc32, deflateSync } from 'node:zlib';

const cipher = createCipheriv('aes-128-ctr', Buffer.alloc(16), Buffer.alloc(16));
const fixtureBytes = (bytes) => cipher.update(Buffer.alloc(bytes));
const reportProgress = !process.argv.includes('--without-progress');

const output = new URL('./game/', import.meta.url);
await mkdir(output, { recursive: true });
const write = (name, contents) => writeFile(new URL(name, output), contents);

function pngChunk(name, data) {
  const chunk = Buffer.alloc(data.length + 12);
  chunk.writeUInt32BE(data.length);
  chunk.write(name, 4);
  data.copy(chunk, 8);
  chunk.writeUInt32BE(crc32(chunk.subarray(4, -4)), chunk.length - 4);
  return chunk;
}

function texture(width, height, detailBytes, hue) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = 6;
  const stride = 1 + width * 4;
  const pixels = Buffer.alloc(stride * height);
  const detail = fixtureBytes(detailBytes);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const at = y * stride + 1 + x * 4;
      const shade = ((x >> 5) ^ (y >> 5)) * 7;
      pixels[at] = hue + shade;
      pixels[at + 1] = 80 + shade;
      pixels[at + 2] = 150 + shade;
      pixels[at + 3] = 255;
    }
  }
  for (let i = 0; i < detail.length; i++) {
    const row = Math.floor(i / (width * 4));
    pixels[i + row + 1] = detail[i];
  }
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', header),
    pngChunk('IDAT', deflateSync(pixels)),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function tone(bytes, pitch) {
  const wav = Buffer.alloc(bytes + 44);
  wav.write('RIFF');
  wav.writeUInt32LE(wav.length - 8, 4);
  wav.write('WAVEfmt ', 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(16_000, 24);
  wav.writeUInt32LE(32_000, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write('data', 36);
  wav.writeUInt32LE(bytes, 40);
  for (let i = 0; i < bytes / 2; i++) {
    const sample = Math.sin((i * pitch * Math.PI) / 8_000) * Math.exp(-(i % 8000) / 3000);
    wav.writeInt16LE(Math.round(sample * 3000), 44 + 2 * i);
  }
  return wav;
}

const assets = [];
const images = [];
for (const [label, count, width, height, bytes] of [
  ['atlas', 4, 2048, 2048, 665_000],
  ['scene', 6, 1080, 1920, 105_000],
  ['portrait', 120, 512, 512, 6200],
]) {
  for (let i = 0; i < count; i++) {
    const name = `${label}-${i}.png`;
    images.push(name);
    assets.push(write(name, texture(width, height, bytes, 23 + i * 17)));
  }
}

const sounds = [];
for (const [label, count, bytes] of [
  ['music', 2, 990_000],
  ['effect', 40, 7000],
]) {
  for (let i = 0; i < count; i++) {
    const name = `${label}-${i}.wav`;
    sounds.push(name);
    assets.push(write(name, tone(bytes, 220 + i * 31)));
  }
}

const scripts = ['engine.js', 'level-0.js', 'level-1.js', 'level-2.js', 'game.js'];
function dataScript(name, bytes, suffix = '') {
  const data = fixtureBytes(bytes).toString('base64');
  return write(name, `globalThis[${JSON.stringify(name)}] = "${data}";\n${suffix}`);
}
await dataScript('engine.js', 750_000);
await Promise.all([...assets, ...[0, 1, 2].map((i) => dataScript(`level-${i}.js`, 37_500))]);

await mkdir(new URL('generated/', output), { recursive: true });
await copyFile(
  new URL('../sdk-sample/game/generated/sakuplay-sdk.js', import.meta.url),
  new URL('generated/sakuplay-sdk.js', output),
);
await write(
  'sakuplay.json',
  JSON.stringify({
    title: 'Heavy Naive',
    genre: 'arcade',
    orientation: 'portrait',
    sdk: 1,
  }),
);
await write(
  'index.html',
  `<!doctype html>
<html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Heavy Naive</title><link rel="stylesheet" href="style.css">
<main><h1>Heavy Naive</h1><p id="status">Loading cards…</p><button id="card" type="button" disabled>Draw a card</button><div id="portrait"></div></main>
<script defer src="generated/sakuplay-sdk.js"></script>
${scripts.map((name) => `<script defer src="${name}"></script>`).join('\n')}
</html>`,
);
await write(
  'style.css',
  `html { color-scheme: dark; font: 100% system-ui; } main { text-align: center; padding: 4rem 1rem; } img { width: min(65vw, 260px); } button { padding: 1rem; }`,
);

await dataScript(
  'game.js',
  225_000,
  `
async function image(name) {
  const element = new Image();
  element.alt = '';
  element.src = name;
  try {
    await element.decode();
    return element;
  } catch {
    return null;
  }
}

function sound(name) {
  const element = new Audio();
  element.preload = 'auto';
  element.src = name;
  return element;
}

async function start() {
  const sounds = ${JSON.stringify(sounds)}.map(sound);
  const imageNames = ${JSON.stringify(images)};
  const report = ${reportProgress ? 'sakuplay.loadingProgress' : '() => {}'};
  let decoded = 0;
  report(0);
  const images = await Promise.all(imageNames.map(async (name) => {
    const result = await image(name);
    report(++decoded / (imageNames.length + 1));
    return result;
  }));
  const cards = images.slice(10).filter(Boolean);
  const status = document.querySelector('#status');
  const button = document.querySelector('#card');
  const portrait = document.querySelector('#portrait');
  let draws = 0;
  button.addEventListener('click', () => {
    if (cards.length) portrait.replaceChildren(cards[draws % cards.length]);
    void sounds[2 + draws % 40].play().catch(() => undefined);
    draws++;
    status.textContent = 'Cards drawn: ' + draws;
  });
  status.textContent = 'Tap to draw';
  if (cards.length) portrait.replaceChildren(cards[0]);
  button.disabled = false;
  requestAnimationFrame(() => requestAnimationFrame(() => {
    const resources = performance.getEntriesByType('resource');
    globalThis.heavyBoot = {
      timeOrigin: performance.timeOrigin,
      readyAt: performance.now(),
      bootRequests: resources.length,
      bootBytes: resources.reduce((bytes, entry) => bytes + entry.encodedBodySize, 0),
      cacheHits: resources.filter((entry) => entry.transferSize === 0).length,
    };
    void sakuplay.ready();
  }));
}

void start().catch(() => {
  document.querySelector('#status').textContent = 'Could not load cards';
});
`,
);
