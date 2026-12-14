import { spawnSync } from 'node:child_process';
import { readFileSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const width = 720;
const height = 1280;
const seconds = 8;
const dot = 96;
const hits = 12;
const every = seconds / hits;

const output = resolve(
  process.argv[2] ?? join(dirname(fileURLToPath(import.meta.url)), '..', 'intro.mp4'),
);
const poster = join(dirname(output), 'poster.jpg');
const posterLimit = 300 * 1024;
const videoLimit = 20 * 1024 * 1024;

function position(index) {
  const x = Math.round(((index * 397) % (width - dot - 80)) + 40);
  const y = Math.round(((index * 571) % (height - dot - 360)) + 200);
  return { x, y };
}

function flash(index) {
  const { x, y } = position(index);
  const from = (index * every).toFixed(2);
  const to = ((index + 1) * every).toFixed(2);
  return `drawbox=x=${x}:y=${y}:w=${dot}:h=${dot}:color=0xffd166:t=fill:enable='between(t,${from},${to})'`;
}

function tally(index) {
  const x = 40 + index * 52;
  return `drawbox=x=${x}:y=80:w=40:h=40:color=0x06d6a0:t=fill:enable='gte(t,${((index + 1) * every).toFixed(2)})'`;
}

const filters = [
  ...Array.from({ length: hits }, (_, index) => flash(index)),
  ...Array.from({ length: hits }, (_, index) => tally(index)),
];

function run(command, args) {
  const result = spawnSync(command, args, { encoding: 'utf8' });
  if (result.error) {
    console.error(`${command} is required: ${result.error.message}`);
    process.exit(1);
  }
  if (result.status !== 0) {
    console.error(result.stderr);
    process.exit(result.status ?? 1);
  }
  return result.stdout;
}

run('ffmpeg', [
  '-hide_banner',
  '-loglevel',
  'error',
  '-y',
  '-f',
  'lavfi',
  '-i',
  `color=c=0x102a43:s=${width}x${height}:r=30:d=${seconds}`,
  '-vf',
  filters.join(','),
  '-c:v',
  'libx264',
  '-profile:v',
  'high',
  '-preset',
  'slow',
  '-crf',
  '30',
  '-pix_fmt',
  'yuv420p',
  '-movflags',
  '+faststart',
  output,
]);

run('ffmpeg', [
  '-hide_banner',
  '-loglevel',
  'error',
  '-y',
  '-i',
  output,
  '-frames:v',
  '1',
  '-q:v',
  '4',
  poster,
]);

const probe = JSON.parse(
  run('ffprobe', [
    '-v',
    'error',
    '-select_streams',
    'v:0',
    '-show_entries',
    'stream=codec_name,width,height:format=duration',
    '-of',
    'json',
    output,
  ]),
);
const stream = probe.streams[0];
const report = {
  output,
  poster,
  codec: stream.codec_name,
  width: stream.width,
  height: stream.height,
  durationSeconds: Number(probe.format.duration),
  bytes: statSync(output).size,
  posterBytes: statSync(poster).size,
};
console.log(JSON.stringify(report));
const file = readFileSync(output);
const faststart = file.indexOf('moov') !== -1 && file.indexOf('moov') < file.indexOf('mdat');
const fits =
  report.codec === 'h264' &&
  faststart &&
  report.width <= 720 &&
  report.height <= 1280 &&
  report.height > report.width &&
  report.durationSeconds >= 5 &&
  report.durationSeconds <= 60 &&
  report.bytes <= videoLimit &&
  report.posterBytes <= posterLimit;
if (!fits) {
  console.error('the rendered Intro Reel misses the spec (docs/adr/0012-reel-videos-in-r2.md)');
  process.exit(1);
}
