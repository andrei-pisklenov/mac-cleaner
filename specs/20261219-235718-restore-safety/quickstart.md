# Quickstart: Restore never moves aside, and results say what really happened

Everything runs on fake homes; never on the real home folder.

1. `yarn check` (lint, typecheck, Vitest, build). The new and changed tests:
   - `packages/core/src/removal/restore.test.ts`: a folder, a file and a dangling link at the
     original place each skip the item and stay untouched; a run written by the test naming an
     existing folder moves nothing; the same run restored twice; a legacy run with a "replaced on
     restore" entry: a whole-run restore leaves it, naming it restores it when its place is free.
   - `packages/core/src/removal/quarantine.test.ts`, `guard.test.ts`, `apps.test.ts`: the outcome
     table in [contracts/restore-and-outcomes.md](./contracts/restore-and-outcomes.md), one log
     line per item.
   - `apps/cli/src/core-removal.test.ts`: `restore <run-id>` twice, the second prints "Nothing was
     restored." and exits 0.
   - `apps/desktop/src/renderer/src/model/quarantine.test.ts`: bulk ticks leave replaced entries out.
2. `yarn smoke`: removal, Undo and restore on a fake home still work.
3. `yarn e2e`: `quarantine.spec.ts` with a legacy run: Select all leaves the replaced entry
   unticked; its own tick and Restore show the skip reason with `~`.
4. By eye (`yarn dev` on a fake home, see `apps/desktop/e2e/fixtureHome.ts`): quarantine a Safe
   item, recreate its folder, press Restore on the Quarantine page: the note says something now
   stands at its original place, and the recreated folder is still there.
