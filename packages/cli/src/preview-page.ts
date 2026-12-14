import { menuCapsule } from '@sakuplay/game-protocol';

const widths = [360, 390, 430];
const copy = {
  en: { title: 'SakuPlay Game preview', width: 'Viewport width', capsule: 'Reserved menu corner' },
  ja: {
    title: 'SakuPlay ゲームプレビュー',
    width: 'ビューポートの幅',
    capsule: 'メニューの予約領域',
  },
};

export function previewPage(gameUrl: string, acceptLanguage: string | undefined): string {
  const lang = acceptLanguage?.startsWith('ja') ? 'ja' : 'en';
  const labels = copy[lang];
  return `<!doctype html>
<html lang="${lang}"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${labels.title}</title><link rel="stylesheet" href="/preview.css">
<label>${labels.width}
<select id="width">${widths.map((width) => `<option${width === 390 ? ' selected' : ''}>${width}</option>`).join('')}</select>
</label>
<main><iframe title="${labels.title}" data-src="${gameUrl}" sandbox="allow-scripts allow-same-origin"></iframe>
<div class="capsule" role="img" aria-label="${labels.capsule}" title="${labels.capsule}"><span>···</span><span>◉</span></div></main>
<script src="/preview.js"></script></html>`;
}

export const previewCss = `
html{color-scheme:dark;font:16px system-ui;background:#151821;color:#f5f5f5}
body{margin:0;display:grid;justify-items:center;gap:12px;padding:12px 0}
select{margin-inline-start:8px;font:inherit}
main{position:relative;width:min(390px,100vw);height:min(calc(100dvh - 58px),860px);background:#08090b}
iframe{width:100%;height:100%;display:block;border:0}
.capsule{position:absolute;top:${menuCapsule.inset}px;right:${menuCapsule.inset}px;width:${menuCapsule.width}px;height:${menuCapsule.height}px;border-radius:16px;background:#1d2129e8;color:white;display:flex;align-items:center;justify-content:space-evenly;pointer-events:none}
.capsule span+span{border-left:1px solid #ffffff50;padding-left:10px}`;

export const hostScript = `
const frame = document.querySelector('iframe');
const origin = new URL(frame.dataset.src).origin;
const width = document.querySelector('#width');
let revision;
let generation = 0;
function reload() {
  generation += 1;
  frame.src = frame.dataset.src;
}
width.addEventListener('change', () => {
  frame.parentElement.style.width = 'min(' + width.value + 'px, 100vw)';
  reload();
});
window.addEventListener('message', async (event) => {
  if (event.origin !== origin || event.source !== frame.contentWindow) return;
  const source = event.source;
  const current = generation;
  try {
    const response = await fetch('/event', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ width: frame.clientWidth, data: event.data }),
    });
    if (response.ok && response.status !== 204) {
      const text = await response.text();
      if (current === generation && source === frame.contentWindow) source.postMessage(text, origin);
    }
  } catch {}
});
reload();
setInterval(async () => {
  try {
    const next = await (await fetch('/revision')).text();
    if (revision !== undefined && revision !== next) reload();
    revision = next;
  } catch {}
}, 500);
`;

export const gameObserver = `
(() => {
  const send = (event) => window.parent.postMessage({ preview: event }, '*');
  window.addEventListener('securitypolicyviolation', (event) => send({
    kind: 'csp',
    directive: event.effectiveDirective,
    blocked: event.blockedURI,
    source: event.sourceFile,
    line: event.lineNumber,
  }));
  window.addEventListener('error', (event) => send({
    kind: 'console', level: 'error', message: event.message || event.target?.src || 'Resource error',
  }), true);
  window.addEventListener('unhandledrejection', (event) => send({
    kind: 'console', level: 'error', message: String(event.reason),
  }));
  for (const level of ['log', 'info', 'warn', 'error']) {
    const original = console[level];
    console[level] = (...args) => {
      original.apply(console, args);
      send({ kind: 'console', level, message: args.map(String).join(' ').slice(0, 2048) });
    };
  }
})();
`;
