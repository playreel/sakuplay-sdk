import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { scanRepository } from './source-policy.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const issues = scanRepository(root);
if (issues.length) {
  console.error(
    'source policy: code comments, React effect hooks, files over 1000 lines and devDependency imports from */src/ are prohibited',
  );
  for (const item of issues) {
    console.error(
      `${item.path}:${item.line}:${item.column} ${item.kind}: ${item.token.replace(/\s+/g, ' ').slice(0, 100)}`,
    );
  }
  process.exitCode = 1;
} else {
  console.log('source policy: ok');
}
