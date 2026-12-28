import { configDefaults, defineConfig } from 'vitest/config';

// Numbers and dates follow the system locale (packages/core/src/format.ts). Tests expect en-US
// text, so the test processes, started after this file runs, read en-US whatever this Mac's region.
process.env['LC_ALL'] = 'en_US.UTF-8';

// Test files that need macOS itself: folders reached by identity (/.vol), APFS names, dates and
// change times, or macOS tools. They run on every Mac; the Linux job in CI
// (.github/workflows/ci.yml) leaves them out and the Mac job (ci-mac.yml) runs them. A new test
// that fails only on Linux belongs here.
const macOnly = [
  'apps/cli/src/cli.test.ts',
  'apps/cli/src/core-removal.test.ts',
  'apps/cli/src/exclusions.test.ts',
  'apps/cli/src/plan.test.ts',
  'apps/desktop/src/main/removalService.test.ts',
  'apps/desktop/src/main/removalViews.test.ts',
  'apps/desktop/src/main/runMode.test.ts',
  'apps/desktop/src/main/settings.test.ts',
  'apps/desktop/src/main/systemProbe.test.ts',
  'apps/desktop/src/main/walkCountStore.test.ts',
  'packages/core/src/exclusions.test.ts',
  'packages/core/src/measure/measure.test.ts',
  'packages/core/src/measure/tree.test.ts',
  'packages/core/src/realpath.test.ts',
  'packages/core/src/removal/apps.test.ts',
  'packages/core/src/removal/commands.test.ts',
  'packages/core/src/removal/data-files.test.ts',
  'packages/core/src/removal/delete-walk.test.ts',
  'packages/core/src/removal/guard.test.ts',
  'packages/core/src/removal/journal.test.ts',
  'packages/core/src/removal/lock.test.ts',
  'packages/core/src/removal/log.test.ts',
  'packages/core/src/removal/purge.test.ts',
  'packages/core/src/removal/quarantine.test.ts',
  'packages/core/src/removal/restore.test.ts',
  'packages/core/src/rules/review/app-leftovers.test.ts',
  'packages/core/src/rules/review/project-artifacts.test.ts',
  'packages/core/src/rules/review/stale-node-modules.test.ts',
  'packages/core/src/rules/review/tool-cache-parts.test.ts',
  'packages/core/src/rules/shared/projects/walk.test.ts',
  'packages/core/src/scan-process/scan-process.test.ts',
  'packages/core/src/scanner.test.ts',
  'packages/core/src/stats/history.test.ts',
  'packages/core/src/stats/stats.test.ts',
  'packages/core/src/system/probe.test.ts',
];

export default defineConfig({
  test: {
    include: ['packages/*/src/**/*.test.ts', 'apps/*/src/**/*.test.ts'],
    exclude: [...configDefaults.exclude, ...(process.platform === 'darwin' ? [] : macOnly)],
    environment: 'node',
    // The default 5 s is too short on a busy machine: tests that walk or measure fake homes can
    // time out and pass when run again.
    testTimeout: 20_000,
  },
});
