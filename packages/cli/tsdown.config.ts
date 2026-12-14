import { readFileSync } from 'node:fs';
import { defineConfig } from 'tsdown';

export default defineConfig({
  entry: ['src/main.ts'],
  format: 'esm',
  platform: 'node',
  dts: false,
  target: 'node22',
  minify: { codegen: true },
  define: {
    BUNDLED_SDK_SCRIPT: JSON.stringify(
      readFileSync(new URL(import.meta.resolve('@sakuplay/game-sdk/global')), 'utf8'),
    ),
  },
  deps: {
    onlyBundle: [
      '@cfworker/json-schema',
      'fflate',
      'htmlparser2',
      'entities',
      'yauzl',
      'pend',
      'zod',
    ],
    onlyImport: [],
    alwaysBundle: [
      '@sakuplay/api-client',
      '@sakuplay/game-bridge',
      '@sakuplay/game-protocol/security-headers',
      '@sakuplay/game-lint',
      '@sakuplay/game-lint/paths',
      '@sakuplay/game-data',
      '@sakuplay/game-protocol',
      '@sakuplay/game-sdk/package.json',
      '@cfworker/json-schema',
      'fflate',
      'htmlparser2',
      'entities',
      'yauzl',
      'pend',
      'zod',
    ],
  },
  banner: { js: '#!/usr/bin/env node' },
});
