import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['test/**/*.test.mts'],
    environment: 'node',
    globals: true,
    // Some tests start real node and git processes. The clock only ends a test that hangs.
    testTimeout: 60_000,
  },
});
