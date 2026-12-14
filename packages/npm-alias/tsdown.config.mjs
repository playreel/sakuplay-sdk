import { defineConfig } from 'tsdown';

export default defineConfig({
  entry: ['src/bin.mjs'],
  format: 'esm',
  platform: 'node',
  target: 'node22',
  dts: false,
  deps: { neverBundle: ['@sakuplay/cli/bin'] },
  banner: { js: '#!/usr/bin/env node' },
});
