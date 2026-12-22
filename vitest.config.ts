import { defineConfig } from 'vitest/config';

// Numbers and dates follow the system locale (packages/core/src/format.ts). Tests expect en-US
// text, so the test processes, started after this file runs, read en-US whatever this Mac's region.
process.env['LC_ALL'] = 'en_US.UTF-8';

export default defineConfig({
  test: {
    include: ['packages/*/src/**/*.test.ts', 'apps/*/src/**/*.test.ts'],
    environment: 'node',
    // The default 5 s is too short on a busy machine: tests that walk or measure fake homes can
    // time out and pass when run again.
    testTimeout: 20_000,
  },
});
