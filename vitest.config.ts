import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    setupFiles: ['./tests/vitest.setup.ts'],
    onConsoleLog(log: string): boolean | void {
      if (
        (log.includes('Failed to load iframe page') &&
          log.includes('Iframe page loading is disabled')) ||
        (log.includes('Failed to load script "https://www.youtube.com/iframe_api"') &&
          log.includes('JavaScript file loading is disabled'))
      ) {
        return false;
      }
    },
  },
});
