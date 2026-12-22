---

description: "Task list for restore safety and honest removal outcomes"
---

# Tasks: Restore never moves aside, and results say what really happened

**Input**: Design documents from `/specs/20261219-235718-restore-safety/`

**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/restore-and-outcomes.md

**Tests**: requested. The spec asks for a test that restores the same run twice (SC-002) and
states an independent test per story; the constitution asks for tests with every change, `yarn
smoke` for removal changes, and `yarn e2e` with a test in `apps/desktop/e2e/` for window changes.
All tests run on fake homes.

**Organization**: grouped by user story. All paths are from the repository root.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies)
- **[Story]**: Which user story this task belongs to (US1 to US4)

---

## Phase 1: Setup (Shared test fixtures)

**Purpose**: a run made before this change (with a "replaced on restore" entry), which new code
can no longer create, for the tests of US1 and US2

- [X] T001 [P] Add `writeLegacyRun(home, …)` to packages/core/src/removal/test-fixture.ts: writes a quarantine run in the fake home whose manifest (version 1) holds a `removal` item and a `replaced-on-restore` entry for the same original place, each with a stored entry under `items/<n>` whose device and inode match its record (data-model.md Manifest item.origin; the removal item's state is a parameter: `moved` or `restored`)
- [X] T002 [P] Add the same legacy-run writer for the e2e fake home to apps/desktop/e2e/fixtureHome.ts (written inside the fixture home only)

**Checkpoint**: tests can build a legacy run without the old restore code.

---

## Phase 2: Foundational

None: each story changes its own part of the removal module. US1 and US2 both change
`restore.ts`, so do US1 before US2.

---

## Phase 3: User Story 1 - Restore never moves aside what stands at the original place (Priority: P1) 🎯 MVP

**Goal**: anything at an item's original place skips the item with the `~` reason; nothing in a
run folder can make restore move it.

**Independent Test**: quarantine a Safe item on a fake home, recreate its folder, restore the run:
the recreated folder is untouched, the item stays in Quarantine, the reason names the place with `~`.

- [X] T003 [US1] Tests in packages/core/src/removal/restore.test.ts, replacing "moves what the tool recreated into quarantine…" and "never moves aside what a program has open…": a folder, a file and a dangling link at the original place each skip the item with `Something now stands at its original place (~/…); move it away, then restore again.`, leave that thing unchanged, add no manifest item and write one `skip` log line and no `error` line; a run written by the test naming an existing folder of the fake home (stored entry matching its record) moves nothing and leaves the quarantine as it was (SC-001); after moving the blocker away, restoring again works; with T001, a `replaced-on-restore` entry named by number is restored when its place is free and skipped with the same reason while the restored item stands there
- [X] T004 [US1] In packages/core/src/removal/restore.ts remove the swap-aside branch, the `openFiles` option and `RestoreResult.replaced`; when `lstat` finds anything at the original place, skip through `skip()` with the reason built with `tildify(item.originalPath, home)`; keep the check order of contracts/restore-and-outcomes.md (data-model.md Restore result.replaced, Restore result.skipped; Manifest item.origin is never written by restore)
- [X] T005 [P] [US1] Stop passing `openFiles` in `restoreChecked` in apps/desktop/src/main/removalService.ts; adjust apps/desktop/src/main/removalService.test.ts if it relies on it
- [X] T006 [P] [US1] Command line: in apps/cli/src/core-removal.ts stop passing `openFiles` and return `replaced: []`; in apps/cli/src/commands/quarantine.ts drop the "recreated in the meantime" line; say in the `replaced` comment of apps/cli/src/removal-port.ts that it is always empty (research.md 2)
- [X] T007 [US1] Test in apps/cli/src/core-removal.test.ts: `restore <run-id>` with a folder at the original place prints the reason with `~`, moves nothing and exits 3

**Checkpoint**: restore can no longer move anything into the quarantine.

---

## Phase 4: User Story 2 - Restoring a whole run takes only what the removal moved (Priority: P1)

**Goal**: Undo, Restore its data and `restore <run-id>` take only `removal` items; a replaced
entry comes back only when named by itself; restoring twice is harmless.

**Independent Test**: with T001's legacy run (removal item `restored`), restore the run twice
with no items: the restored item stays at its place both times, the entry stays in Quarantine.

- [X] T008 [US2] Tests in packages/core/src/removal/restore.test.ts: a fresh run restored twice as a whole leaves every place holding the same object after the second restore (SC-002); T001's legacy run restored as a whole twice moves nothing and lists no skipped item, with the removal item `restored` and with it `moved` (only the removal item goes back)
- [X] T009 [US2] In packages/core/src/removal/restore.ts, with no `items`, take only items with `origin: 'removal'` in state `moved`; named items keep today's handling (data-model.md Manifest item.origin; research.md 3)
- [X] T010 [P] [US2] Add a pure function to apps/desktop/src/renderer/src/model/quarantine.ts returning the choices a run tick, group tick or Select all covers (choicesOf without `origin === 'replaced-on-restore'`; data-model.md Quarantine page ticks) with tests in apps/desktop/src/renderer/src/model/quarantine.test.ts
- [X] T011 [US2] In apps/desktop/src/renderer/src/pages/QuarantinePage.tsx make the run checkbox, the group checkbox and Select all (with its count) use T010's function; the item's own checkbox stays for every choice (contracts/restore-and-outcomes.md, Window API)
- [X] T012 [US2] E2e in apps/desktop/e2e/quarantine.spec.ts with T002's legacy run: Select all and the run checkbox leave the replaced entry unticked; ticking it alone and pressing Restore shows the skip reason with `~` in `quarantine-note` while the restored item stands at its place
- [X] T013 [P] [US2] Test in apps/cli/src/core-removal.test.ts: `restore <run-id>` run twice; the second prints "Nothing was restored." and exits 0, and the first restore's items are still at their places

**Checkpoint**: the printed undo command can be run any number of times.

---

## Phase 5: User Story 3 - An item that never moved says "Skipped" (Priority: P2)

**Goal**: skipped for every item that never left its place; failed only where something may be
gone or misplaced; one log line per item.

**Independent Test**: change a found folder right before its move, and give a Trash stand-in that
throws with the item in place: both are skipped with reasons and unchanged.

- [X] T014 [US3] Tests in packages/core/src/removal/guard.test.ts and packages/core/src/removal/quarantine.test.ts for every row of the outcome table in contracts/restore-and-outcomes.md except the swapped put-back failure (US4): status, reason, one `skip` line for skipped and one `error` line for failed, whatever stood at the place right before the move still there, as the same object, when skipped (SC-003); update today's expectations of `failed` for the other disk and "still in its place" cases; a Trash log failure gives `aborted` "Could not write the action log, so nothing was moved to the Trash (…)" with every item skipped
- [X] T015 [US3] In packages/core/src/removal/quarantine.ts and packages/core/src/removal/moves.ts: `moveEntry` throws its refusals as a distinct refusal error; every refusal before the rename (the identity check, another disk, `moveEntry`'s refusals) is skipped with its reason; after an error of `rename` itself, `stillInPlace` (not a link, the checked device and inode) gives skipped with the error's text, otherwise failed; a swapped object put back successfully is skipped with "The moved item was not the one checked; it was put back"; write the `error` log line only for failed outcomes; keep manifest state `failed` with the reason for items that never moved with tests for the refusal error in packages/core/src/removal/moves.test.ts (data-model.md Manifest item.state, Item outcome.status; research.md 5)
- [X] T016 [US3] In packages/core/src/removal/guard.ts make `moveToTrash` return `{ items, aborted? }`: a `request` line that cannot be written aborts with every item skipped "Nothing was removed"; the identity check before `trash()` is a refusal (skipped); after `trash()` throws or returns with the item still there, check it again as in T015 (still in place: skipped; otherwise failed with an `error` line); `removePaths` passes `aborted` on (research.md 7; data-model.md Item outcome.status)
- [X] T017 [P] [US3] Test in packages/core/src/removal/apps.test.ts: an app's data folder that changed right before its move is skipped, logged with one `skip` line and no `error` line
- [X] T018 [P] [US3] Test in apps/cli/src/core-removal.test.ts: a removal item skipped right before its move prints its reason without the `failed:` prefix

**Checkpoint**: "Did not finish, part of it may be gone" shows only where it is true.

---

## Phase 6: User Story 4 - An object moved by mistake stays restorable (Priority: P2)

**Goal**: a swapped object whose put-back failed is recorded as itself, Needs review, moved:
restorable and never purged automatically.

**Independent Test**: swap the item between the check and the move and make the put-back fail
(stand-ins): failed result, Quarantine shows it as Needs review with the reason, Restore puts it
back, the automatic purge leaves it.

- [X] T019 [US4] Tests in packages/core/src/removal/quarantine.test.ts: swap the item between the check and the rename and block the put-back (for example by creating something at the original place after the swap): the result is failed with "Not the item that was checked; it is in Quarantine because it could not be put back"; `listRuns` shows the record with the stored object's identity, `list` `review`, state `moved`, `bytes` the swapped folder's measured size; `restoreItems` puts the swapped object back once its place is free; `purgeExpired` past the retention leaves it; in permanent mode the delete step leaves it (SC-004)
- [X] T020 [US4] In packages/core/src/removal/quarantine.ts, when the put-back of a swapped object fails, measure the stored object (read only, `measure()` as the re-check does), rewrite the record to describe it and write the manifest; result failed with one `error` line (data-model.md Manifest item.device, Manifest item.inode, Manifest item.kind, Manifest item.bytes, Manifest item.list, Manifest item.state, Manifest item.reason; research.md 6)

**Checkpoint**: Mac Cleaner never holds an object the user cannot restore.

---

## Phase 7: Polish & Cross-Cutting Concerns

- [X] T021 [P] SECURITY.md: under "What counts", a quarantine run folder and its manifest are checked like any other input; a way to make restore or purge move or delete anything other than the run's own stored entries is a vulnerability (spec FR-013)
- [X] T022 [P] docs/cli.md: `restore <run-id>` takes only the items the removal moved; an item whose place is taken is skipped with the reason; `mac-cleaner.restore`'s `replaced` is always `[]`; skipped versus `failed:` in the removal output
- [X] T023 [P] docs/architecture.md: add this spec to the Features table; remove the follow-up bullet about an item whose put-back fails
- [X] T024 [P] .claude/skills/clean-my-mac/SKILL.md: in the restore step, say that restore skips an item when something stands at its place and that the user moves it away first
- [X] T025 [P] specs/20261127-160114-command-line/spec.md: User Story scenario 2 ("moved aside") and FR-017 ("what was moved aside") point to this spec
- [X] T026 [P] specs/20261127-160314-guarded-removal/plan.md, data-model.md, research.md, quickstart.md and contracts/window-api.md (`restore(runId, items?)`: the whole run means the items the removal moved): where they describe restore's swap-aside, `replaced-on-restore` entries, the `replaced` log line or failed outcomes, add a short note pointing to this spec (spec.md already points here)
- [X] T027 `yarn check`, `yarn smoke`, `yarn e2e`; then `/speckit-converge`

---

## Dependencies & Execution Order

- Phase 1 (T001, T002) first; both [P].
- US1 (T003 to T007) before US2 (T008, T009): both change `restore.ts`. T005 and T006 can run
  beside T004 once its signature is decided.
- US2's window part (T010 to T012) needs only T002 and can run beside T008 and T009.
- US3 (T014 to T018) and US4 (T019, T020) both change `quarantine.ts`: do T015 before T020.
  US3 and US4 do not depend on US1 or US2.
- Polish (T021 to T026) can start any time; T027 last.

## Parallel Examples

- Setup: T001 and T002 together.
- US1: after T004, T005 and T006 together, then T007.
- US2: T010 beside T008/T009; T013 beside T011.
- US3: T017 and T018 beside T015/T016.
- Polish: T021 to T026 together.

## Implementation Strategy

1. MVP: Phase 1 and US1. This closes the security hole (a written run moving a protected folder
   into the quarantine); ship nothing less.
2. US2: makes the printed undo command safe to repeat.
3. US3 and US4: honest results and the last stranded-object case.
4. Polish, `yarn check`, `yarn smoke`, `yarn e2e`, `/speckit-converge`.

## Phase 8: Convergence

- [X] T028 Add a test in packages/core/src/removal/quarantine.test.ts for a swapped move whose put-back failed and whose record cannot be written (an `io` whose `writeFileAtomic` fails after the run's first write): the object stays in the run folder, the record reads back as not moved, neither `purgeExpired` nor a permanent run deletes it, and the `error` line names the item per spec Edge Cases (partial)
- [X] T029 In docs/cli.md, list an object that could not be put back among the `failed:` cases per FR-010 (partial)

## Phase 9: Final removal review fixes

Done in the final removal review (after Phase 8).

- [X] T030 [US3] Remove app: after Finder's move of the bundle reports an error, check the bundle again (device and inode taken right before the move); the same bundle still in place keeps the app, a bundle gone counts as trashed and the data folders follow, with tests in packages/core/src/removal/apps.test.ts (spec Edge Cases, Remove app)
- [X] T031 [US1] In packages/core/src/removal/restore.ts log every refusal before the move as a `skip` line (place not allowed, stored entry not the recorded object, place taken, a `moveEntry` refusal) and skip an item whose stored entry is gone with "It is no longer in quarantine", with tests in packages/core/src/removal/restore.test.ts (FR-011, FR-015)
- [X] T032 [US1] In packages/core/src/removal/restore.ts create missing parents one level at a time, each checked to be a plain folder at its path, and remove the folders it created when the move does not happen, each only while it is still that folder (same device and inode) (FR-015)
- [X] T033 In packages/core/src/removal/purge.ts record an item in state moved whose stored entry is gone while the recorded object stands at its original place as restored, skipped "It was restored already", never purged or counted as freed, with a test in packages/core/src/removal/purge.test.ts (FR-016)
- [X] T034 [US4] In packages/core/src/removal/quarantine.ts record a stranded object that is a symbolic link as not moved (state failed) with the link reason, never restorable or purged, with a test in packages/core/src/removal/quarantine.test.ts (FR-012, SC-004)

## Phase 10: Late review fixes

Done in the late review (after Phase 9).

- [X] T035 [US3] Remove app: after the bundle's move (the Trash with or without an error, Homebrew), count the app as gone only when `lstat` of its place answers ENOENT; the same bundle keeps the app as before, another object or any other `lstat` error keeps the app with an `error` line and leaves every data folder in place, with tests in packages/core/src/removal/apps.test.ts (spec Edge Cases, Remove app; FR-010)
- [X] T036 [US1] Test in packages/core/src/removal/restore.test.ts that restore's clean-up leaves a folder on the way that was replaced by another empty folder since it made it (device and inode guard of FR-015; fails without the guard)
- [X] T037 Tests in packages/core/src/removal/purge.test.ts that an item whose stored entry is gone while a recreated folder or a link stands at its original place is purged with "It was already gone from quarantine", never recorded as restored (FR-016)
- [X] T038 [US1] Tests in packages/core/src/removal/restore.test.ts: the raced-link test named after what it proves (the folder made through the link is taken back), and a folder on the way made by another program during the restore (EEXIST) is never taken back (FR-015)
- [X] T039 [US4] In packages/core/src/removal/quarantine.test.ts, a stored link named by number is neither restored nor purged, Review items allowed (FR-012)
