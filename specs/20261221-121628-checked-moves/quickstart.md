# Quickstart: checked moves

All commands run from the repository root, on fake homes in the temporary folder only.

1. `yarn install`, then `yarn check` (lint, typecheck, tests, build).
2. Unit tests of the walk: `yarn vitest run packages/core/src/removal/move-walk.test.ts`
   (swaps at each step through the test hooks; a test per check, each failing in an altered copy).
3. The race experiments (session scratchpad, `checked-moves/`):
   - the reviewer's `race-quarantine.mjs` against this branch: 0 protected objects moved of 300,
     with both moved and refused outcomes;
   - the same harness against the commit before this feature: more than 0;
   - `race-quarantine-items.mjs` (the run's `items` swapped), `race-restore.mjs` (the original
     place's folder swapped, and the run's `items` swapped), `race-staging.mjs` (the staging name
     swapped): 0 protected objects moved or planted, no item lost.
4. `yarn smoke`, `yarn e2e`, `yarn package` and `yarn workspace @mac-cleaner/desktop smoke:packaged`:
   removals, Remove app and restores through the app's utility process keep their results.
