import { copyFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const bundle = join(here, '..', 'dist', 'sakuplay-sdk.js');
const target = join(here, '..', '..', '..', 'games', 'examples', 'sdk-sample', 'game', 'generated');

mkdirSync(target, { recursive: true });
copyFileSync(bundle, join(target, 'sakuplay-sdk.js'));
console.log(`copied ${bundle} to ${target}`);
