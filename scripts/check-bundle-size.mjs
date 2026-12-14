import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

const budgets = [
  { bundle: 'packages/game-sdk/dist/sakuplay-sdk.js', maxBytes: 5 * 1024, selfContained: true },
  { bundle: 'packages/cli/dist/main.mjs', maxBytes: 512 * 1024, selfContained: true },
];

const workspaceImport = /["']@sakuplay\/[\w/-]+["']/;

let failed = false;
for (const { bundle, maxBytes, selfContained } of budgets) {
  const file = join(root, bundle);
  if (!existsSync(file)) {
    console.error(`${bundle}: missing; run \`pnpm build\` first`);
    failed = true;
    continue;
  }
  const bytes = readFileSync(file);
  const gzip = gzipSync(bytes).byteLength;
  const line = `${bundle}: ${bytes.byteLength} bytes (gzip ${gzip}), budget ${maxBytes}`;
  const leaked = selfContained ? workspaceImport.exec(bytes.toString('utf8'))?.[0] : undefined;
  if (bytes.byteLength > maxBytes) {
    console.error(`${line}: over budget`);
    failed = true;
  } else if (leaked) {
    console.error(`${line}: still imports ${leaked}; bundle it (tsdown deps.alwaysBundle)`);
    failed = true;
  } else {
    console.log(line);
  }
}
if (failed) process.exitCode = 1;
