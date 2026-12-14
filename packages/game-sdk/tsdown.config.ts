import { defineConfig } from 'tsdown';
import { sdkBanner } from './src/version.ts';

export default defineConfig([
  {
    entry: ['src/index.ts', 'src/preview.ts', 'src/version.ts'],
    format: 'esm',
    platform: 'browser',
    dts: { generator: 'oxc' },
    deps: { alwaysBundle: ['@sakuplay/game-protocol'], onlyImport: [] },
  },
  {
    entry: { 'sakuplay-sdk': 'src/global.ts' },
    format: 'iife',
    platform: 'browser',
    minify: true,
    dts: false,
    clean: false,
    deps: { alwaysBundle: ['@sakuplay/game-protocol'], onlyImport: [] },
    outputOptions: { entryFileNames: '[name].js' },
    banner: { js: sdkBanner },
  },
]);
