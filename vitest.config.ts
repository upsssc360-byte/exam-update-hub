import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/unit/**/*.test.ts'],
    // Prevent concurrent Miniflare/workerd cold-start contention across D1 test suites.
    fileParallelism: false,
    testTimeout: 30000,
    hookTimeout: 45000,
  },
});
