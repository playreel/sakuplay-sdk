import { configDefaults, defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['scripts/test/**/*.test.mjs'],
    exclude: [...configDefaults.exclude, '.agents/**', '.claude/**', '.humanlayer/**'],
  },
});
