import { execFileSync, execSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const generated = ['packages/api-client/src/generated', 'games/examples/sdk-sample/game/generated'];

try {
  execSync('pnpm install --frozen-lockfile --offline --ignore-scripts', {
    cwd: root,
    stdio: 'inherit',
  });
} catch {
  console.error(
    'pnpm-lock.yaml does not match the workspace: run `pnpm install` and commit the lockfile',
  );
  process.exit(1);
}

execSync('pnpm --filter @sakuplay/api-client generate', { cwd: root, stdio: 'inherit' });
execSync('pnpm --filter @sakuplay/game-sdk generate', { cwd: root, stdio: 'inherit' });

const untracked = execFileSync(
  'git',
  ['ls-files', '--others', '--exclude-standard', '--', ...generated],
  { cwd: root },
)
  .toString('utf8')
  .trim();
let stale = untracked !== '';
try {
  execFileSync('git', ['diff', '--exit-code', '--stat', '--', ...generated], {
    cwd: root,
    stdio: 'inherit',
  });
} catch {
  stale = true;
}

if (stale) {
  console.error(
    `generated code is stale${untracked ? ` (untracked: ${untracked.replace(/\n/g, ', ')})` : ''}: run \`pnpm --filter @sakuplay/api-client generate\` and \`pnpm --filter @sakuplay/game-sdk generate\`, then commit the result`,
  );
  process.exit(1);
}
console.log('generated code: up to date');
