# Quickstart: validating "never follows a link in its own data folders"

Prerequisites: Node 24 first on PATH, `yarn install`, Electron installed
(`node node_modules/electron/install.js`). Nothing here touches the real home.

1. Unit tests: `yarn vitest run packages/core/src/removal/data-files.test.ts` and the callers'
   tests (`journal`, `lock`, `quarantine`, `stats`, `history`, `exclusions`,
   `apps/desktop/src/main/{settings,walkCountStore,runMode}.test.ts`, `apps/cli/src/plan.test.ts`).
   Expect every refusal case to leave the planted target unchanged.
2. The review's experiment against the new helper: `node symlink-write-after.mjs <repo>` (scratchpad)
   writes the walk count, a manifest and the action log through planted links via
   `writeDataFile`/`appendDataFile`; expect "refused" three times and the target still
   `PRECIOUS DATA`.
3. The swap racer: `node race-helper.mjs <repo> 20000` (scratchpad); expect 0 protected files
   replaced and 0 other names in the protected folder.
4. Altered copies: for each check (folder link, owner, `/.vol` identity, `O_NOFOLLOW`, `nlink`,
   `O_NONBLOCK`, the old-name check, the fixture identity and `/System/Volumes/` checks) a copy of
   the source without it makes at least one named test fail.
5. `yarn check`, `yarn smoke`, `yarn e2e`, `yarn package` and
   `yarn workspace @mac-cleaner/desktop smoke:packaged`: green, nothing left running.
6. F5: `node firmlink-fixture.mjs <repo>` (the review's script) now ends with the refusal.
