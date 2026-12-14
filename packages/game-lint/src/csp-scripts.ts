import { blankScriptComments } from './comments.js';
import type { Finding } from './csp-markup.js';
import { inlineScriptBodies, urlAdvice } from './csp-markup.js';
import type { Problem, ProblemCode } from './problem.js';
import { problem } from './problem.js';
import { isScript, lineAt } from './source-text.js';

interface Rule {
  code: ProblemCode;
  says: string;
  pattern: RegExp;
}

const notMember = String.raw`(?<![\w$.])`;
const globalMember = String.raw`${notMember}(?:(?:window|self|globalThis)\s*\.\s*)?`;

function rule(code: ProblemCode, says: string, source: string): Rule {
  return { code, says, pattern: new RegExp(source, 'g') };
}

const rules: readonly Rule[] = [
  rule('network_call', 'calls fetch()', String.raw`${globalMember}fetch\s*\(`),
  rule('network_call', 'uses XMLHttpRequest', String.raw`\bXMLHttpRequest\b`),
  rule('network_call', 'calls sendBeacon()', String.raw`\bsendBeacon\s*\(`),
  rule(
    'network_call',
    'opens a WebSocket or EventSource',
    String.raw`\bnew\s+(?:WebSocket|EventSource)\s*\(`,
  ),
  rule('worker', 'starts a Worker', String.raw`\bnew\s+(?:Shared)?Worker\s*\(`),
  rule('worker', 'calls importScripts()', String.raw`${notMember}importScripts\s*\(`),
  rule('worker', 'registers a service worker', String.raw`\bserviceWorker\s*\.\s*register\s*\(`),
  rule('dynamic_code', 'calls eval()', String.raw`${globalMember}eval\s*\(`),
  rule(
    'dynamic_code',
    'builds a Function from a string',
    String.raw`${notMember}(?:new\s+)?Function\s*\(`,
  ),
  rule(
    'dynamic_code',
    'compiles WebAssembly',
    String.raw`\bWebAssembly\s*\.\s*(?:instantiate|instantiateStreaming|compile|compileStreaming)\s*\(|\bnew\s+WebAssembly\s*\.\s*Module\s*\(`,
  ),
  rule(
    'dynamic_code',
    'passes a string to a timer',
    String.raw`\bset(?:Timeout|Interval)\s*\(\s*['"\x60]`,
  ),
  rule(
    'blocked_dialog',
    'opens a dialog',
    String.raw`${globalMember}(?:alert|confirm|prompt)\s*\(`,
  ),
  rule('blocked_dialog', 'calls window.open()', String.raw`\bwindow\s*\.\s*open\s*\(`),
  rule('data_url', 'uses a data: URL', String.raw`['"\x60]data:`),
  rule('blob_url', 'calls URL.createObjectURL()', String.raw`\bURL\s*\.\s*createObjectURL\s*\(`),
  rule('blob_url', 'uses a blob: URL', String.raw`['"\x60]blob:`),
];

const advice: Partial<Record<ProblemCode, string>> = {
  network_call:
    "The Game CSP (connect-src 'none') blocks every network request, even for files in the Game Package; load assets with <img>, <audio>, <script> or <link> by a relative path, ship data as a .js file and use the SDK for Game Data.",
  worker: "The Game CSP (worker-src 'none') blocks workers; run the code on the main thread.",
  dynamic_code:
    "The Game CSP allows neither 'unsafe-eval' nor 'wasm-unsafe-eval', so this throws; ship the code as a .js file.",
  blocked_dialog:
    'The Game sandbox blocks dialogs and pop-ups, so this does nothing; draw the message inside the Game.',
  data_url: urlAdvice('data'),
  blob_url: urlAdvice('blob'),
};

const ignoreHint =
  'This is a warning: ignore it if the code never runs, for example an unused loader in a bundled library.';

function scan(text: string, offset: number): Finding[] {
  const source = blankScriptComments(text);
  return rules.flatMap(({ code, says, pattern }) =>
    Array.from(source.matchAll(pattern), (match) => ({
      code,
      index: offset + match.index,
      says,
      advice: advice[code] ?? '',
    })),
  );
}

function findingsFor(path: string, text: string): Finding[] {
  if (isScript(path)) return scan(text, 0);
  return inlineScriptBodies(path, text).flatMap(({ body, bodyIndex }) => scan(body, bodyIndex));
}

export function findCspWarnings(path: string, text: string): Problem[] {
  const byCode = new Map<ProblemCode, Finding[]>();
  for (const finding of findingsFor(path, text).toSorted((a, b) => a.index - b.index)) {
    const found = byCode.get(finding.code);
    if (found) found.push(finding);
    else byCode.set(finding.code, [finding]);
  }
  return Array.from(byCode.values(), (found) => {
    const [first, ...rest] = found as [Finding, ...Finding[]];
    const line = lineAt(text, first.index);
    const more = rest.length > 0 ? ` (and ${rest.length} more in this file)` : '';
    return problem(
      first.code,
      `${path}:${line} ${first.says}${more}. ${first.advice} ${ignoreHint}`,
      {
        path,
        line,
      },
    );
  }).toSorted((a, b) => (a.line ?? 0) - (b.line ?? 0));
}
