---
description: "Tasks: checked moves"
---

# Tasks: Moves into and out of the quarantine never follow a folder swapped for a link

**Input**: Design documents from `specs/20261221-121628-checked-moves/`

**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/move-protocol.md

**Tests**: required. The spec's independent tests and success criteria need them, and every new
check gets a test that fails without it (shown with altered copies in the session scratchpad).

## Format: `[ID] [P?] [Story] Description`

## Phase 1: Setup

- [X] T001 Install dependencies (`yarn install`, Node 24) in the worktree and confirm `yarn check` passes before any change.

---

## Phase 2: Foundational (blocking)

- [X] T002 Write the walk `moveEntryHere(request, hooks)` with the request and reply types of contracts/move-protocol.md and the fields of data-model.md (Checked move: `home`, `homeDevice`, `homeInode`, `from.steps`, `from.name`, `to.steps`, `to.name`, `to.create`, `shared`, `staging`, `device`, `inode`) in packages/core/src/removal/move-walk.ts: synchronous calls only, plain names, the shared prefix, the destination walk with creation, the source walk, step one, the destination walk again, step two, put-back, removal of created folders, test hooks between every check and its step.
- [X] T003 Serve move requests (`op: 'move'`) next to deletes in packages/core/src/removal/delete-serve.ts.
- [X] T004 Add `moveEntry` to the deleter, `parseMoveReply`, and a one-minute limit per move in packages/core/src/removal/delete-protocol.ts.
- [X] T005 Replace `moveEntry`/`checkMove` with `moveChecked(home, move, mover)` in packages/core/src/removal/moves.ts: path checks as today, the request built from the paths, the reply mapped to the Move outcome of data-model.md, and the look-up and put-back by a new process when no answer comes (FR-007).
- [X] T006 [P] Add `**/removal/move-walk*` to `DELETE_PROCESS_PATTERN` in eslint.config.js.
- [X] T007 Tests of the walk in packages/core/src/removal/move-walk.test.ts: one deterministic test per check (each folder step, each identity check, the shared folder check on both sides, nothing at the destination, nothing at the staging name, the item check, the check after each step, put-back, creation and its clean-up), and a test through the forked process.
- [X] T008 Tests of `moveChecked` in packages/core/src/removal/moves.test.ts: the path checks, each reply mapped, no answer with the item at its place, at its destination and at the staging name.

**Checkpoint**: the checked move works on its own.

---

## Phase 3: User Story 1 - A removal moves only the checked item, only into the quarantine (P1)

**Goal**: removals and Remove app's data moves use the checked move (FR-001 to FR-005, FR-007, FR-008).

**Independent Test**: the race experiments with the item's folder and with the run's `items` swapped (SC-001, SC-002, SC-004).

- [X] T009 [US1] Use `moveChecked` in `moveIntoQuarantine` and open one deleter per run in packages/core/src/removal/quarantine.ts; drop the old put-back and the restorable stranded record; record another object left in the run as "Not moved" with FR-008's reason; name the place of a stranded item in its reason.
- [X] T010 [US1] Update packages/core/src/removal/quarantine.test.ts: the outcomes of data-model.md (Move outcome) for removals, FR-008's record, and that restore and purge never touch it.
- [X] T011 [US1] Check that Remove app's data moves keep their results in packages/core/src/removal/apps.test.ts.
- [X] T012 [US1] Run the reviewer's race-quarantine.mjs against this branch and against the commit before the feature, and a copy with the run's `items` swapped and one with the staging name swapped (session scratchpad).

**Checkpoint**: SC-001, SC-002 and SC-004 for removals.

---

## Phase 4: User Story 2 - Restore puts the item back only at its own place (P1)

**Goal**: restore uses the checked move; folder creation and clean-up happen in the walk (FR-006).

**Independent Test**: the restore race experiments (SC-003).

- [X] T013 [US2] Use `moveChecked` in packages/core/src/removal/restore.ts: count the missing folders (read only) and pass them as `to.create`; drop `makeParents`/`removeCreated`; map each outcome to a skip or an error line.
- [X] T014 [US2] Update packages/core/src/removal/restore.test.ts for the new outcomes, folder creation and its clean-up.
- [X] T015 [US2] Run restore race experiments with the original place's folder swapped and with the run's `items` swapped (session scratchpad).

**Checkpoint**: SC-003.

---

## Phase 5: User Story 3 - A move to the Trash that may have taken something else says so (P2)

**Goal**: FR-009 for finding removal and Remove app.

**Independent Test**: a stand-in Trash that reports success and moves nothing (or another object) gives failed with the reason.

- [X] T016 [US3] Add the Trash check (synchronous check right before Finder, after-check of place, folder and Trash) in packages/core/src/removal/quarantine.ts and use it in `trashOne` in packages/core/src/removal/guard.ts and for the app bundle in packages/core/src/removal/apps.ts.
- [X] T017 [US3] Tests in packages/core/src/removal/guard.test.ts and packages/core/src/removal/apps.test.ts: a success that leaves the item in place, a folder that became a link, a Trash that does not hold it, a Trash that cannot be read.

---

## Phase 6: Polish & cross-cutting

- [X] T018 [P] SECURITY.md: the checked moves and the Trash's remaining window under "Known and accepted" (FR-010, FR-011).
- [X] T019 [P] docs/architecture.md: the move walk and the deleting process serving moves.
- [X] T020 [P] Pointers in specs/20261127-160314-guarded-removal/spec.md (User Story 1 scenario 2, FR-016) and specs/20261219-235718-restore-safety/spec.md (FR-012, FR-015, the edge case about something appearing at the original place) (FR-011).
- [X] T023 [P] docs/cli.md (restore and removal results: no restorable "stranded" item any more, FR-008) and the pointer in specs/20261127-160314-guarded-removal/data-model.md (`list` row).
- [X] T021 Altered copies: remove each new check from a copy of move-walk.ts, quarantine.ts, moves.ts and the Trash check, run the tests, and record which fail (session scratchpad).
- [X] T022 `yarn check`, `yarn smoke`, `yarn e2e`, `yarn package` and `yarn workspace @mac-cleaner/desktop smoke:packaged`.

---

## Dependencies & Execution Order

- Phase 1 → Phase 2 → Phases 3, 4, 5 (3 and 4 share moves.ts but touch different callers; 5 is independent of 3 and 4) → Phase 6.
- T002 before T003-T008; T005 after T004.

## Parallel Example

- T006 alongside T002; T018, T019, T020 together.

## Implementation Strategy

MVP is Phase 2 + Phase 3 (the reviewer's finding). Phase 4 closes restore, Phase 5 the Trash's
detection; Phase 6 documents and proves each check.

## Phase 7: Review fixes (after the final self-review)

- [X] T024 Recognise an item at its staging name after an interrupted move in purge and restore per FR-012 (packages/core/src/removal/moves.ts `stagingLeftover`, purge.ts, restore.ts; test in purge.test.ts)
- [X] T025 Bring FR-004, the contract and the data model in line with the dropped checks and the reply's codes per plan (spec.md, contracts/move-protocol.md, data-model.md)
- [X] T026 Point research R1 at the data-files work's `/.vol` evidence (research.md)

## Phase 8: Final review A fixes

- [X] T027 Move another object that lands at the item's place after a put-back straight out to a fresh name in the shared folder, with tests at `back.ready` (the review's put-back plant) and when it cannot be moved out, per FR-004 (packages/core/src/removal/move-walk.ts, move-walk.test.ts; review SHOULD-2)
- [X] T028 Take another object out of the destination to a fresh name, never the staging name, with a test at `again.ready` while the staging name is held, per FR-008 (move-walk.ts; review NIT-1)
- [X] T029 Handle the look at the folder above after step one, with a test, per FR-004 (move-walk.ts; review NIT-4)
- [X] T030 Parse and map the `shared` reply (delete-protocol.ts, moves.ts, tests), and name the remaining instant in SECURITY.md

## Phase 9: Re-review fixes

- [X] T031 The move out re-checks right before its rename that it moves the object it looked at, never the user's own item, which is then reported as put back or moved, with a test of the review's scenario per FR-004 (move-walk.ts, move-walk.test.ts; re-review RR-3)

## Phase 10: Re-review 2 fixes

- [X] T032 Find leftovers at staging names with a fresh `-<16 hex>` suffix as well (moves.ts `stagingLeftover`, through `itemStoredPath`), with a test that purge names the leftover after a halfway move back to a fresh name, per FR-003 and FR-012
