// End-to-end tests: `yarn e2e` builds the app and runs e2e/*.spec.ts against the hidden window.
import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: 'e2e',
  // Each test starts its own app; scans of the same Mac in parallel only compete for the disk.
  workers: 2,
  timeout: 90_000,
  expect: { timeout: 15_000 },
  reporter: [['list']],
  globalSetup: './e2e/globalSetup.ts',
  use: {
    trace: 'retain-on-failure',
  },
  outputDir: 'test-results',
});
