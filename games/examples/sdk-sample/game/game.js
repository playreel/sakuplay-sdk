const sdk = globalThis.sakuplay;
const roundSeconds = 15;
const dotSize = 72;

const stage = document.getElementById('stage');
const dot = document.getElementById('dot');
const scoreLabel = document.getElementById('score');
const clockLabel = document.getElementById('clock');
const intro = document.getElementById('intro');
const bestLabel = document.getElementById('best');
const results = document.getElementById('results');
const finalLabel = document.getElementById('final');
const recordLabel = document.getElementById('record');
const rankLabel = document.getElementById('rank');
const leaders = document.getElementById('leaders');
const statusLabel = document.getElementById('status');
const signInButton = document.getElementById('signin');

const progress = { best: 0, rounds: 0 };
let round;
let canSignIn = true;

function codeOf(error) {
  return error && typeof error.code === 'string' ? error.code : 'host_error';
}

function show(element, visible) {
  element.classList.toggle('hidden', !visible);
}

function safeTop() {
  const reserved = getComputedStyle(document.documentElement).getPropertyValue(
    '--sakuplay-safe-top',
  );
  return Math.max(80, Number.parseFloat(reserved) || 0);
}

function placeDot() {
  const top = safeTop();
  const x = Math.random() * Math.max(0, window.innerWidth - dotSize);
  const y = top + Math.random() * Math.max(0, window.innerHeight - dotSize - top - 40);
  dot.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
}

function tick() {
  if (!round) return;
  const left = Math.max(0, roundSeconds - (performance.now() - round.startedAt) / 1000);
  clockLabel.textContent = left.toFixed(1);
  if (left <= 0) {
    finish();
    return;
  }
  round.frame = requestAnimationFrame(tick);
}

function start() {
  round = { score: 0, startedAt: performance.now(), frame: 0 };
  scoreLabel.textContent = '0';
  show(intro, false);
  show(results, false);
  show(dot, true);
  placeDot();
  round.frame = requestAnimationFrame(tick);
}

function hit(event) {
  event.stopPropagation();
  if (!round) return;
  round.score += 1;
  scoreLabel.textContent = String(round.score);
  placeDot();
}

function miss() {
  if (round) finish();
}

function leaderRow(entry) {
  const item = document.createElement('li');
  item.value = entry.rank;
  item.textContent = `${entry.name} ${entry.score}${entry.you ? ' (you)' : ''}`;
  if (entry.you) item.classList.add('you');
  return item;
}

function drawLeaders({ top, around }) {
  const rows = top.map(leaderRow);
  const last = top.at(-1);
  if (around.length > 0 && last && around[0].rank > last.rank + 1) {
    const gap = document.createElement('li');
    gap.textContent = '…';
    gap.classList.add('gap');
    rows.push(gap);
  }
  rows.push(...around.map(leaderRow));
  if (rows.length === 0) {
    const empty = document.createElement('li');
    empty.textContent = 'No scores yet';
    empty.classList.add('empty');
    rows.push(empty);
  }
  leaders.replaceChildren(...rows);
}

function rankText(result) {
  if (result.status === 'offline') return 'Offline: not ranked this time';
  if (result.status === 'unranked') return 'Sign in to SakuPlay to rank';
  const beaten = Math.round(result.percentile * 100);
  const rank = `Rank #${result.rank} of ${result.players}`;
  const best = result.newBest ? ' · New best' : '';
  return result.players > 1 ? `${rank} · beat ${beaten}%${best}` : `${rank}${best}`;
}

async function report(score) {
  const notes = [];
  progress.best = Math.max(progress.best, score);
  progress.rounds += 1;
  recordLabel.textContent = `Best ${progress.best}`;
  bestLabel.textContent = `Best ${progress.best}`;
  const [saved, ended] = await Promise.allSettled([
    sdk.data.save({ best: progress.best, rounds: progress.rounds }),
    sdk.round.end({ score, top: 5, around: 1 }),
  ]);
  if (saved.status === 'rejected') notes.push(`Save: ${codeOf(saved.reason)}`);
  if (ended.status === 'fulfilled') {
    rankLabel.textContent = rankText(ended.value);
    drawLeaders(ended.value);
    show(signInButton, canSignIn && !ended.value.you.signedIn && ended.value.status !== 'offline');
  } else {
    notes.push(`Round: ${codeOf(ended.reason)}`);
  }
  statusLabel.textContent = notes.join(' · ');
  results.dataset.state = 'reported';
}

function finish() {
  const { score, frame } = round;
  cancelAnimationFrame(frame);
  round = undefined;
  show(dot, false);
  finalLabel.textContent = `Score ${score}`;
  rankLabel.textContent = '';
  statusLabel.textContent = '';
  leaders.replaceChildren();
  show(signInButton, false);
  results.dataset.state = 'reporting';
  show(results, true);
  void report(score);
}

async function boot() {
  try {
    const saved = await sdk.data.load();
    if (saved) {
      progress.best = saved.best;
      progress.rounds = saved.rounds;
    }
  } catch (error) {
    statusLabel.textContent = `Save: ${codeOf(error)}`;
  }
  bestLabel.textContent = `Best ${progress.best}`;
  document.body.dataset.state = 'ready';
  await sdk.ready().catch(() => undefined);
}

async function signIn() {
  try {
    const player = await sdk.player.signIn();
    show(signInButton, false);
    rankLabel.textContent = `Signed in as ${player.name}`;
    const board = await sdk.leaderboards.entries('score', { count: 5 });
    drawLeaders({ top: board.entries, around: [] });
  } catch (error) {
    const code = codeOf(error);
    if (code === 'sign_in_cancelled') return;
    if (code === 'sign_in_unavailable') {
      canSignIn = false;
      show(signInButton, false);
      return;
    }
    statusLabel.textContent = `Sign in: ${code}`;
  }
}

dot.addEventListener('pointerdown', hit);
signInButton.addEventListener('pointerdown', (event) => {
  event.stopPropagation();
  void signIn();
});
stage.addEventListener('pointerdown', miss);
document.getElementById('start').addEventListener('pointerdown', (event) => {
  event.stopPropagation();
  start();
});
document.getElementById('again').addEventListener('pointerdown', (event) => {
  event.stopPropagation();
  start();
});
void boot();
