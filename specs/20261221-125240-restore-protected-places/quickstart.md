# Quickstart: restore and protected places; deletes that deleted nothing

1. `yarn check`.
2. `yarn vitest run packages/core/src/removal/protected-places.test.ts packages/core/src/removal/restore.test.ts packages/core/src/removal/purge.test.ts packages/core/src/removal/delete-walk.test.ts`.
3. The reviewer's `forged-restore.mjs` (session scratchpad, `checked-moves/`, unchanged copy):
   nothing restored, no folder created in the container. `forged-restore-best.mjs`: the forger
   picks `app-leftovers/containers` and a new folder directly in `~/Library/Containers`: restored
   (the remaining case, reported), and a deep path with the same rule: refused.
4. `yarn smoke`, `yarn e2e`, `yarn package`, `yarn workspace @mac-cleaner/desktop smoke:packaged`.

## Amendment 2026-12-21

5. `yarn vitest run packages/core/src/removal/restore.test.ts packages/core/src/privacy-places.test.ts apps/desktop/src/main/removalService.test.ts`.
6. `yarn e2e` includes the confirmation test (Cancel, Restore the others only, Restore).
