const canvas = document.getElementById('stage');
const context = canvas.getContext('2d');
const scoreLabel = document.getElementById('score');
const bestLabel = document.getElementById('best');
const banner = document.getElementById('banner');

const storageKey = 'tap-tower:progress';
const palette = ['#ff6b6b', '#ffd166', '#06d6a0', '#4cc9f0', '#b388eb', '#f78c6b'];

function loadProgress() {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey) ?? '{}');
    return { best: Number(saved.best) || 0, plays: Number(saved.plays) || 0 };
  } catch {
    return { best: 0, plays: 0 };
  }
}

function saveProgress(progress) {
  try {
    localStorage.setItem(storageKey, JSON.stringify(progress));
  } catch {
    return;
  }
}

const progress = loadProgress();
const view = { width: 0, height: 0, block: 0 };
let state;

function resize() {
  const ratio = window.devicePixelRatio || 1;
  view.width = window.innerWidth;
  view.height = window.innerHeight;
  view.block = Math.max(18, Math.round(view.height / 22));
  canvas.width = Math.round(view.width * ratio);
  canvas.height = Math.round(view.height * ratio);
  context.setTransform(ratio, 0, 0, ratio, 0, 0);
}

function newRound() {
  const width = view.width * 0.6;
  state = {
    stack: [{ x: (view.width - width) / 2, width }],
    moving: { x: 0, width, direction: 1 },
    speed: view.width / 1.6,
    over: false,
    camera: 0,
  };
  scoreLabel.textContent = '0';
  bestLabel.textContent = `Best ${progress.best}`;
  banner.textContent = 'Tap to drop the block';
  banner.classList.remove('hidden');
}

function finishRound() {
  state.over = true;
  const score = state.stack.length - 1;
  progress.plays += 1;
  progress.best = Math.max(progress.best, score);
  saveProgress(progress);
  bestLabel.textContent = `Best ${progress.best}`;
  banner.textContent = `Tower of ${score}. Tap to play again`;
  banner.classList.remove('hidden');
}

function drop() {
  if (state.over) {
    newRound();
    return;
  }
  banner.classList.add('hidden');
  const top = state.stack.at(-1);
  const { moving } = state;
  const left = Math.max(top.x, moving.x);
  const right = Math.min(top.x + top.width, moving.x + moving.width);
  if (right <= left) {
    finishRound();
    return;
  }
  state.stack.push({ x: left, width: right - left });
  moving.width = right - left;
  moving.x = moving.direction > 0 ? 0 : view.width - moving.width;
  state.speed *= 1.04;
  scoreLabel.textContent = String(state.stack.length - 1);
}

function step(seconds) {
  if (state.over) return;
  const { moving } = state;
  moving.x += moving.direction * state.speed * seconds;
  if (moving.x <= 0) {
    moving.x = 0;
    moving.direction = 1;
  }
  if (moving.x + moving.width >= view.width) {
    moving.x = view.width - moving.width;
    moving.direction = -1;
  }
  const towerTop = state.stack.length * view.block;
  const target = Math.max(0, towerTop - view.height * 0.55);
  state.camera += (target - state.camera) * Math.min(1, seconds * 6);
}

function blockY(level) {
  return view.height - (level + 1) * view.block + state.camera;
}

function draw() {
  context.fillStyle = '#1d1b3a';
  context.fillRect(0, 0, view.width, view.height);
  state.stack.forEach((block, level) => {
    context.fillStyle = palette[level % palette.length];
    context.fillRect(block.x, blockY(level), block.width, view.block - 2);
  });
  if (!state.over) {
    const level = state.stack.length;
    context.fillStyle = palette[level % palette.length];
    context.fillRect(state.moving.x, blockY(level), state.moving.width, view.block - 2);
  }
}

let last = performance.now();

function frame(now) {
  step(Math.min(0.05, (now - last) / 1000));
  last = now;
  draw();
  requestAnimationFrame(frame);
}

window.addEventListener('resize', () => {
  resize();
  newRound();
});
window.addEventListener('pointerdown', (event) => {
  event.preventDefault();
  drop();
});
window.addEventListener('keydown', (event) => {
  if (event.code === 'Space' || event.code === 'Enter') drop();
});

resize();
newRound();
requestAnimationFrame(frame);
