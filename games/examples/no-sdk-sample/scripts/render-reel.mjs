import { spawnSync } from 'node:child_process';
import { readFileSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const width = 720;
const height = 1280;
const seconds = 8;
const block = 56;
const base = 160;
const levels = 10;
const palette = ['ff6b6b', 'ffd166', '06d6a0', '4cc9f0', 'b388eb', 'f78c6b'];
const dropEvery = seconds / (levels + 1);

const output = resolve(
  process.argv[2] ?? join(dirname(fileURLToPath(import.meta.url)), '..', 'intro.mp4'),
);
const poster = join(dirname(output), 'poster.jpg');
const posterLimit = 300 * 1024;
const videoLimit = 20 * 1024 * 1024;

function towerBlock(level) {
  const blockWidth = Math.round(width * 0.6 - level * 14);
  const x = Math.round((width - blockWidth) / 2 + (level % 2 === 0 ? 1 : -1) * level * 3);
  const y = height - base - (level + 1) * block;
  const color = palette[level % palette.length];
  return `drawbox=x=${x}:y=${y}:w=${blockWidth}:h=${block - 4}:color=0x${color}:t=fill:enable='gte(t,${(level * dropEvery).toFixed(2)})'`;
}

const slider = `overlay=${[
  `x='(${width}-300)/2+200*sin(2*PI*t/${dropEvery.toFixed(2)})'`,
  `y='${height - base - 2 * block}-${block}*floor(t/${dropEvery.toFixed(2)})'`,
  'eval=frame',
  'shortest=1',
].join(':')}`;

const ground = `drawbox=x=0:y=${height - base}:w=${width}:h=${base}:color=0x2b2950:t=fill`;
const tower = [ground, ...Array.from({ length: levels }, (_, level) => towerBlock(level))];
const graph = `[0:v]${tower.join(',')}[tower];[tower][1:v]${slider}[out]`;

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
  `color=c=0x1d1b3a:s=${width}x${height}:r=30:d=${seconds}`,
  '-f',
  'lavfi',
  '-i',
  `color=c=0xffffff:s=300x${block - 4}:r=30:d=${seconds}`,
  '-filter_complex',
  graph,
  '-map',
  '[out]',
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
