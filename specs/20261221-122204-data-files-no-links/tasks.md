---

description: "Tasks for: Mac Cleaner never follows a link in its own data folders"
---

# Tasks: Mac Cleaner never follows a link in its own data folders

**Input**: Design documents from `specs/20261221-122204-data-files-no-links/`

**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/data-files.md

**Tests**: required by the spec (FR-010: every check has a test on a fake home that fails without
it; each proven with an altered copy in the scratchpad).

**Organization**: grouped by user story; US1 and US2 share the helper built in Phase 2.

## Format: `[ID] [P?] [Story] Description`

## Phase 1: Setup

- [X] T001 Point `.specify/feature.json` at this feature and confirm Node 24, `yarn install` and Electron are in place (no file change in the repo)

---

## Phase 2: Foundational (the shared helper)

- [X] T002 Create `packages/core/src/removal/data-files.ts` per contracts/data-files.md: path check against the three data folders (data-model.md "Validation rules" 1), home `stat` plus the `/.vol` probe (research R6), the name-by-name walk through `/.vol/<dev>/<ino>/<name>` with the folder rules (data-model.md "Data folders", rule 2), `O_NOFOLLOW|O_NONBLOCK` opens with the `fstat` file rules (rule 3), whole-file writes with a random `O_EXCL` temp and rename (rule 4, research R4), append, exclusive create, read, remove, rmdir, list, `DataPlaceRefused` with the FR-006 message, and the test-only `dataFileHooks` (`uid`, `afterLook`, `volRoot`)
- [X] T003 Export the helper's functions and `DataPlaceRefused` / `isDataPlaceRefused` from `packages/core/src/removal/index.ts`
- [X] T004 Write `packages/core/src/removal/data-files.test.ts` on fake homes: a link at each file kind and at each folder level (target unchanged, nothing created), a hard link, a named pipe (via `/usr/bin/mkfifo`) for read and append (returns at once), a wrong owner (`dataFileHooks.uid`), the old-name check before a rename, the swap seam (`afterLook` swaps a checked folder for a link to an outside folder; the write still lands in the real folder), a disk without `/.vol` refused (`dataFileHooks.volRoot` pointing nowhere), a path outside the data folders refused, temp file taken back on a failed rename, normal writes/appends/reads/lists working
- [X] T005 Allow `packages/core/src/removal/data-files.test.ts` to start `/usr/bin/mkfifo` in `eslint.config.js` (CHILD_PROCESS_FILES.coreTests), with a comment

**Checkpoint**: the helper is proven on its own; callers can move.

---

## Phase 3: User Story 1 - A link never redirects a write (Priority: P1) 🎯 MVP

**Goal**: every write into the data folders goes through the helper (FR-001 to FR-006).

**Independent Test**: links planted at each data file and folder; each write refused, target unchanged.

- [X] T006 [US1] `realIo.writeFileAtomic` → `writeDataFile`, `realIo.appendLine` → `appendDataFile`; drop `atomicTempFile` in `packages/core/src/removal/journal.ts`
- [X] T007 [US1] `plainQuarantineRoot` through `ensureDataFolder` (keep its device result and owner check), the run folder and `items` through `createDataFolder`, and `removeEmptyRun` through `removeDataFile` / `removeDataFolder` in `packages/core/src/removal/quarantine.ts` (folders only; agent A owns the moves)
- [X] T008 [US1] The run lock: create with `createDataFile`, remove with `removeDataFile` in `packages/core/src/removal/lock.ts` (a refused place counts as no lock, data-model.md "Data files" `.lock`)
- [X] T009 [P] [US1] `SettingsStore.write` → `writeDataFile`; drop its ESLint exception in `apps/desktop/src/main/settings.ts`; `apps/desktop/src/main/testServices.ts` keeps settings in the fake home's settings folder
- [X] T010 [P] [US1] `WalkCountStore.save` → `writeDataFile` (now whole-file, not in place) in `apps/desktop/src/main/walkCountStore.ts`
- [X] T011 [P] [US1] `PlanStore.save` → `writeDataFile`, `claim` → `createDataFile` with folders in `apps/cli/src/plan.ts`; `apps/cli/src/commands/plan.ts` and `apps/cli/src/commands/remove.ts` refuse with exit code 3 and the FR-006 message on `DataPlaceRefused`
- [X] T012 [US1] Tests that fail without the change: journal manifest/log through a planted link (`packages/core/src/removal/journal.test.ts` on a fake home), a linked quarantine root and run lock (`lock.test.ts`), settings save through a linked `settings.json` and linked folder (`apps/desktop/src/main/settings.test.ts`), the walk count (`walkCountStore.test.ts`), plan save/claim/markUsed and the CLI refusal (`apps/cli/src/plan.test.ts`, `cli.test.ts`)

**Checkpoint**: SC-001 holds; `yarn test` green.

---

## Phase 4: User Story 2 - A link is never read through (Priority: P1)

**Goal**: every read in the data folders goes through the helper (FR-007).

**Independent Test**: links/pipes at each data file Mac Cleaner reads; each read reports unreadable.

- [X] T013 [US2] `readManifest` → `readDataFile` (refused or missing → null) and `listRuns` → `listDataFolder` in `packages/core/src/removal/journal.ts`
- [X] T014 [US2] The lock's holder read → `readDataFile` (refused → left over) in `packages/core/src/removal/lock.ts`
- [X] T015 [P] [US2] `readActionLog` in `packages/core/src/stats/history.ts` and `readCleanupStats` in `packages/core/src/stats/stats.ts` → `readDataFile` (refused → no entries)
- [X] T016 [P] [US2] `readExclusions` → `readDataFile` in `packages/core/src/exclusions.ts` (refused → `{ ok: false }` with the FR-006 text)
- [X] T017 [P] [US2] `SettingsStore.load` and `WalkCountStore.load` → `readDataFile` in `apps/desktop/src/main/settings.ts` and `walkCountStore.ts`; `PlanStore.load` → `readDataFile` (refused → damaged) in `apps/cli/src/plan.ts`
- [X] T018 [US2] Tests: each read above through a planted link reads nothing (`journal`/`lock`/`history`/`stats`/`exclusions`/`settings`/`walkCountStore`/`plan` tests)

**Checkpoint**: User Stories 1 and 2 complete.

---

## Phase 5: User Story 3 - Electron's data folder (Priority: P2)

**Goal**: FR-008.

**Independent Test**: a smoke run on a fake home with a linked settings folder ends with the message.

- [X] T019 [US3] In `apps/desktop/src/main/index.ts`, run `ensureDataFolderSync` on the settings folder before `app.setPath` (app and fixture runs); on refusal end the app (console; dialog outside a test run)
- [X] T020 [US3] Prove it once by hand with a fixture smoke run whose settings folder is a link (scratchpad), and record the result in the report

---

## Phase 6: User Story 4 - The fixture home by identity (Priority: P2)

**Goal**: FR-009.

**Independent Test**: firmlink, case variant, inside and above spellings refused; a separate fixture accepted.

- [X] T021 [US4] `checkFixtureHome` takes `identityOf` and refuses `/System/Volumes/` spellings, unreadable identities and any identity match between the fixture (and folders above it) and the real home (and folders above it) in `apps/desktop/src/main/runMode.ts`; `RunModeInput.fixture.identityOf`
- [X] T022 [US4] `apps/desktop/src/main/index.ts` passes an `identityOf` built on `statSync`
- [X] T023 [US4] Tests in `apps/desktop/src/main/runMode.test.ts` on temp folders: firmlink spelling, case variant, inside, above refused; a separate fixture accepted; existing cases keep passing (fake identities for their made-up paths)

---

## Phase 7: Polish & Cross-Cutting

- [X] T024 [P] SECURITY.md: the data folders are reached by identity and links are refused; residual risks (Chromium's own files, disks without `/.vol`, TMPDIR)
- [X] T025 [P] `docs/architecture.md`: the data-files helper and the fixture identity check
- [X] T026 [P] Pointer lines in the amended specs: guarded-removal, restore-safety, command-line, exclusions, large-folders `spec.md`
- [X] T027 Search the repository for any remaining file operation on a data folder outside the helper (SC-003); record it
- [X] T028 Experiments in the scratchpad: the review's `symlink-write.mjs` against the helper, the swap racer against the helper (SC-002), `firmlink-fixture.mjs`
- [X] T029 Altered copies in the scratchpad: each check removed in turn, the named test fails; record which
- [X] T030 `yarn check`, `yarn smoke`, `yarn e2e`, `yarn package`, `yarn workspace @mac-cleaner/desktop smoke:packaged`; nothing left running; spec status Implemented

## Dependencies & Execution Order

- Phase 2 blocks everything. US1 (Phase 3) and US2 (Phase 4) touch the same files (journal.ts, lock.ts, settings.ts, walkCountStore.ts, plan.ts), so they run in order. US3 needs the helper only. US4 is independent of the helper.
- Polish after all stories.

## Parallel Opportunities

- T009, T010, T011 (different apps); T015, T016, T017; T024 to T026.
- US4 (T021 to T023) can run alongside US1 to US3.

## Implementation Strategy

MVP: Phase 2 + US1 (writes never follow a link). Then US2 (reads), US3, US4, polish.

## Results (2026-12-21)

- T020: a smoke run on a fake home whose `Mac Cleaner` folder is a link ends with exit code 1 and
  the FR-006 message, from source and packaged; nothing appears where the link points.
- T027: outside `data-files.ts`, the only file operations left in the data folders are the moves
  of the user's items into and out of `items/<n>` and their `lstat` checks (moves.ts, purge.ts,
  restore.ts, quarantine.ts's move step, the delete walk), which the final safety review's F2
  covers separately.
- T028: the review's three write patterns through a planted link: all three refused, the target
  unchanged (before: all three changed it). Swap racer against `writeDataFile`/`appendDataFile`:
  20,000 writes, 11,060 done, 8,940 refused, 0 protected files changed, 0 new names in the
  protected folder. The review's `firmlink-fixture.mjs` now ends with the refusal.
- T029: 31 altered copies (11 checks in `data-files.ts`, 17 callers, 3 fixture checks); each makes
  at least one named test fail.
- T030: `yarn check`, `yarn smoke`, `yarn e2e` (47 passed), `yarn package` and `smoke:packaged`
  green; frontmost app unchanged; nothing left running.
- Second round (after review): 13 more altered copies (temporary name `O_EXCL`, new data file
  `O_EXCL`, `createDataFolder` by identity, run-folder clean-up, lock read, release and left-over
  removal, plan claim, Electron's data folder check, the take-back after a failed rename). All
  proven except two caller-level ones (T034).
- T034: replacing `createDataFolder` with a path `mkdir` for the run folder or its `items` folder in
  `quarantine.ts` fails no test: the only moment to swap is between the root check and that mkdir,
  and `quarantine.ts` (agent A's) has no seam there. `createDataFolder` itself is proven by the swap
  test of `data-files.test.ts` (altered copy M14).

## Phase 8: Convergence

- [X] T031 Make FR-006 in `specs/20261221-122204-data-files-no-links/spec.md` name the window's real messages for a refused "Never suggest this" change ("It could not be hidden: …", "It could not be suggested again: …", each with the refusal text) per FR-006 (partial)

## Phase 9: Convergence

- [X] T032 Add a test seam right before the rename in `writeDataFile` and a test in `packages/core/src/removal/data-files.test.ts` that makes the rename fail and finds the old file intact and no temporary file left per FR-004 (partial)
- [X] T033 Record in the spec's Assumptions that the run lock's metadata look (`lstat`, is it a file, its age) stays by path, because it only decides when to try again and every read and removal after it goes through the shared check per FR-001 (partial)
- [X] T034 Record that the run and `items` folder creation in `quarantine.ts` is proven at the helper (`createDataFolder` swap test) but has no caller-level seam between the root check and the mkdir (agent A's file) per FR-010 (partial)

## Phase 10: Owner's decisions after the first review (2026-12-21)

- [X] T035 [US4] `apps/desktop/src/main/userTempFolder.ts` reads `getconf DARWIN_USER_TEMP_DIR` (fixed path, no shell, empty environment, timeout); `eslint.config.js` allows it to start that one program
- [X] T036 [US4] `fixtureTempFolder` in `apps/desktop/src/main/runMode.ts` (packaged: the per-user folder; from source: TMPDIR), used by `index.ts`; `checkFixtureHome` judges "inside the temporary folder" by device and inode and refuses an unreadable temporary folder per FR-011
- [X] T037 [US4] Tests in `apps/desktop/src/main/runMode.test.ts`: packaged refuses a fixture in a folder TMPDIR names and source accepts it; `fixtureTempFolder` picks the per-user folder only when packaged; `darwinUserTempFolder` names an existing folder; an unreadable temporary folder is refused. Altered copies F03 to F06 each fail a named test
- [X] T038 README's requirements say a home folder on a network disk is not supported; `docs/architecture.md`, spec (US4 scenario 4, FR-010, FR-011, SC-004, Assumptions), plan, research R9 follow
- [X] T039 `yarn check`, `yarn smoke`, `yarn e2e`, `yarn package` and `smoke:packaged`; the analyze and converge passes rerun

## Phase 11: Second review, 2026-12-21

- [X] T040 [US3] S0: `apps/desktop/src/main/index.ts` ends at once (`app.exit(1)`) when `runMode()` is refused, before Chromium starts; `firstInstance` needs a run mode. Test: `apps/desktop/e2e/guard.spec.ts` "a refused start writes nothing into Electron's data folder" (with `--user-data-dir` standing in for the default folder; on the old code Chromium left 18 entries there). Altered copy E01 proven per FR-008
- [X] T041 [US3] S1: the window uses an in-memory session (`WINDOW_PARTITION` in `window.ts`; `serveAppScheme` and the permission handler on that session); `sessionDataFolder` in `runMode.ts` gives Chromium's session data a new folder of each start (app: `mkdtemp` in the per-user temporary folder; test run: `Session-<hex>` inside the fixture's settings folder via `ensureDataFolderSync`). Smoke's and e2e's userData checks follow. Measured on a fake home: the settings folder held 20 Chromium entries before, only `Session-<hex>` after. Tests: `runMode.test.ts` sessionDataFolder, `e2e/settings.spec.ts` (the window's session is not persistent). Altered copies F09 and E02 proven per FR-012
- [X] T042 N1: the Quarantine page mark also matches the recorded path as the disk resolves it (deepest existing folder, `realpath.native`) in `apps/desktop/src/main/removalViews.ts`; the comment is corrected. Test in `removalViews.test.ts` (`Containerſ` and a linked folder). Altered copy N01 proven
- [X] T043 N2: `openError` in `data-files.ts` maps EOPNOTSUPP (-102), ENOTSUP (-45), EFTYPE and ENODEV to the FR-006 refusal. Test with a Unix socket at the action log. Altered copy N02 proven per FR-006
- [X] T044 N3: `RunMode.fixtureIdentity` and `fixtureUnchanged` in `runMode.ts`; the smoke run checks it right before its removal and purge steps (`smoke/run.ts`), and `index.ts` before the purge at start. Test in `runMode.test.ts`. Altered copy F08 proven per FR-013
- [X] T045 N4: a test for an unreadable real home in `runMode.test.ts`; altered copy F07 proven
- [X] T046 SECURITY.md, `docs/architecture.md`, spec (FR-006, FR-008, FR-010, FR-012, FR-013, Assumptions); analyze and converge rerun; `yarn check`, `yarn smoke`, `yarn e2e`, `yarn package`, `smoke:packaged`

## Phase 12: Convergence

- [X] T047 Record that `fixtureUnchanged` is proven (altered copy F08) but its three call sites (`smoke/run.ts` before removal and before purge, `index.ts` before the purge at start) have no test that fails without them: swapping the fixture in the middle of a hidden smoke run needs a seam inside that run per FR-010 (partial). Recorded here and in the report.

## Phase 13: Re-review nits (R1 to R3), 2026-12-21

- [X] T048 R1: `apps/desktop/src/main/removalViews.ts` resolves the disk only for items still held, starts at the place's parent, looks each folder up once per read (`known`), and keeps each place's answer across reads by its recorded spelling (`resolvedMarks`; a respelled record is a new key, so N1's guarantee stays). Measured on 10,000 held items in 200 project folders: 515 ms per read before, 368 ms on the first read and 123 ms after. Tests in `removalViews.test.ts` (one lookup per folder; held items only; a run resolved once; a respelled record still marked). Altered copies R1a, R1b, R1c proven
- [X] T049 R2: experiment in a scratch Electron 45 run (temporary `--user-data-dir`, never the real home): Chromium accepts `/.vol/<dev>/<ino>` as `sessionData` and writes its 18 entries there; after a rename-and-link swap of the folder, through the path all 18 went where the link pointed, through `/.vol` all stayed in the folder. `newSessionFolderIn` in `runMode.ts` (mkdtemp in the per-user temporary folder, a plain-folder-of-the-user's check, the `/.vol` name) is what the app's `inTemp` now uses; SECURITY.md and `docs/architecture.md` say so. Altered copies R2 and R3 proven per FR-012
- [X] T050 R3: `runMode.test.ts` runs `newSessionFolderIn` itself (mkdtemp, the check, the `/.vol` name, mode 0700, a new folder each time) on a temporary stand-in that the test's clean-up removes, and checks that the real per-user temporary folder `getconf` names is a folder of the user's (read only); `index.ts` only wires `darwinUserTempFolder()` into it
