---
description: "Tasks: restore stays out of protected places; a delete that deleted nothing keeps the item"
---

# Tasks: Restore stays out of protected places, and a delete that deleted nothing keeps the item

**Input**: Design documents from `specs/20261221-125240-restore-protected-places/`

**Prerequisites**: plan.md, spec.md, research.md, data-model.md

**Tests**: required (success criteria and the brief: every new check has a test that fails without it).

## Phase 1: Setup

- [X] T001 Confirm `yarn check` passes on the branch before the change (after checked-moves).

---

## Phase 2: Foundational

- [X] T002 Write the protected places list and the restore shapes (data-model.md: Protected place `folder`, `kind`; Restore shape `ruleIds`, `folder`) with `protectedPlaceOf(target, home)` and `restoreShapeProblem(home, item, customRuleIds)` in packages/core/src/removal/protected-places.ts.
- [X] T003 [P] Test in packages/core/src/removal/protected-places.test.ts: every rule in the registry whose roots (fake context) lie inside a protected data place has a restore shape, and each shape's rules exist.

---

## Phase 3: User Story 1 - Restore never puts anything into a protected place unless a rule took it from there (P1)

**Goal**: FR-001 to FR-005.

**Independent Test**: the reviewer's forged-restore experiment restores nothing and creates no folder (SC-001); legitimate restores still work (SC-003).

- [X] T004 [US1] Check every item's original place against the shapes before it moves, and refuse a missing folder inside or at a protected place, in packages/core/src/removal/restore.ts (FR-002 to FR-005).
- [X] T005 [US1] Tests in packages/core/src/removal/restore.test.ts: the reviewer's forged deep container path, a free name in Safari for a cache rule, missing folders in a protected place, a missing protected place, a custom rule; and restores that still work: a container leftover, an iPhone backup, Remove app's container, node_modules in ~/Documents, an installer in ~/Downloads.
- [X] T006 [US1] Run the reviewer's forged-restore.mjs (unchanged copy) and forged-restore-best.mjs (best rule, conforming name; and a deep path with that rule) against this branch (session scratchpad).

---

## Phase 4: User Story 2 - A delete that deleted nothing keeps the item restorable (P2)

**Goal**: FR-006 to FR-008.

**Independent Test**: the three cases of acceptance scenarios 1-3 stay restorable; scenario 4 stays partly deleted (SC-004).

- [X] T007 [US2] Count what the walk deleted and put `deleted` into its `changed` and `problems` answers (data-model.md: Delete answer `deleted`) in packages/core/src/removal/delete-walk.ts.
- [X] T008 [US2] Require `deleted` in `parseReply`, and set `nothingDeleted` for a zero count and for a process that could not start, in packages/core/src/removal/delete-protocol.ts.
- [X] T009 [US2] Throw `NothingDeleted` from `purgeEntry` when the entry is still there and nothing was deleted, in packages/core/src/removal/moves.ts.
- [X] T010 [US2] Keep the item in state moved with FR-006's reason in packages/core/src/removal/purge.ts, and report it as moved with the reason in a permanent removal in packages/core/src/removal/quarantine.ts (FR-008).
- [X] T011 [US2] Tests in packages/core/src/removal/delete-walk.test.ts (the count for a stop before the first deletion and after one), packages/core/src/removal/purge.test.ts (the three kept cases restorable, the partly deleted cases unchanged) and packages/core/src/removal/quarantine.test.ts (a permanent removal that deleted nothing).

---

## Phase 5: Polish & cross-cutting

- [X] T012 [P] SECURITY.md: restore never writes into a protected place unless a rule takes items from there, and what remains (FR-009).
- [X] T013 [P] docs/cli.md where it describes restore and partly deleted items, and the CLI's quarantine list wording in apps/cli/src/commands/quarantine.ts if it needs one (FR-009).
- [X] T014 [P] Pointers in specs/20261219-235718-restore-safety/spec.md (User Story 1 scenario 2, FR-015) and specs/20261220-225901-purge-never-follows-links/spec.md (FR-003, FR-004, FR-005) (FR-009).
- [X] T015 Altered copies of each new check (protected-places.ts, restore.ts, delete-walk.ts count, delete-protocol.ts, moves.ts, purge.ts, quarantine.ts) in the session scratchpad: each makes a test fail.
- [X] T016 `yarn check`, `yarn smoke`, `yarn e2e`, `yarn package`, `yarn workspace @mac-cleaner/desktop smoke:packaged`.

## Dependencies & Execution Order

Phase 1 → Phase 2 → Phase 3 (needs T002) and Phase 4 (independent of Phase 3) → Phase 5.

## Parallel Example

T003 alongside T004; T012, T013, T014 together.

## Implementation Strategy

MVP: Phases 2-3 (F4). Phase 4 (F6) is independent and small.

## Phase 6: Convergence

- [X] T017 State in spec.md's edge cases that a successful restore clears the "Not deleted for good" reason per FR-006 (unrequested)
- [X] T018 Run the full checks on the result merged with claude/pre-publication-cleanup per T016 (partial)

## Phase 7: Review fixes (after the final self-review)

- [X] T019 Let any rule this copy knows restore into the user's own protected folders per FR-003 (protected-places.ts, restore.ts, tests)
- [X] T020 Test that every data folder Remove app takes is one restore may put back per FR-002 (packages/core/src/removal/apps.test.ts)
- [X] T021 Send requests only after the deleting process says it is ready, so an end or time limit before that keeps the item per FR-006 (delete-serve.ts, delete-protocol.ts, tests; experiment f6-missing-worker.mjs)

## Phase 8: Amendment 2026-12-21 - asking first, refusals kept, one list

**Goal**: User Story 3, FR-010 to FR-016. Tests required; every new check gets an altered copy.

- [X] T022 Move the protected places list to packages/core/src/privacy-places.ts with a `warning` mark on the three warning places, keep `privacyProtectedPlace`'s behaviour, and read the list in packages/core/src/removal/protected-places.ts per FR-016.
- [X] T023 [US3] Add `needsAsking`, `restorePreview` and the `confirmed` option in packages/core/src/removal/restore.ts, skipping unconfirmed protected items with FR-011's reason; export from packages/core/src/removal/index.ts per FR-010, FR-011.
- [X] T024 [US3] Tests in packages/core/src/removal/restore.test.ts: preview lists only protected items with `~` paths; unconfirmed skipped with the reason; confirmed restored; a confirmation for another number restores nothing protected; items elsewhere unaffected (SC-005, SC-006).
- [X] T025 Make purge refusals before the walk keep the item restorable in packages/core/src/removal/moves.ts, with a test in packages/core/src/removal/purge.test.ts per FR-015.
- [X] T026 [US3] Add `restorePreview` and the `confirmed` argument to apps/desktop/src/main/removalService.ts, apps/desktop/src/main/ipc/removal.ts, apps/desktop/src/shared/api.ts and apps/desktop/src/preload/index.ts, numbers checked like item numbers, with tests in apps/desktop/src/main/removalService.test.ts per FR-013.
- [X] T027 [US3] Add apps/desktop/src/renderer/src/dialogs/ProtectedRestoreDialog.tsx and use it in QuarantinePage.tsx, RemovalDialog.tsx (Undo) and RemoveAppDialog.tsx (Restore its data) per FR-012.
- [X] T028 [US3] End-to-end test of the confirmation in apps/desktop/e2e/ (Cancel, Restore the others only, Restore) per SC-005.
- [X] T029 [P] docs/cli.md, .claude/skills/clean-my-mac/SKILL.md and SECURITY.md describe asking first and the command line's skip per FR-014, FR-009.
- [X] T030 Altered copies of every new check; `yarn check`, `yarn smoke`, `yarn e2e`, `yarn package`, `smoke:packaged`.

## Phase 9: Final review A fixes

- [X] T031 Bind each yes to the record the question showed: core's token, main keeps the preview per run (once, ten minutes), the rewritten record skipped; tests in restore.test.ts and removalService.test.ts per FR-011 (review MUST-1)
- [X] T032 Refuse a protected restore of a file, or a folder holding a file, with a second name, with tests, and SECURITY.md per FR-017 (review SHOULD-1)
- [X] T033 Match protected places with Unicode case folding and normalization, with tests, per FR-019 (protected-places.ts; review NIT-2)
- [X] T034 Show each place whole and every hidden character written out in the question, with a unit test and an end-to-end check, per FR-018 (ProtectedRestore.tsx, visibleText.ts, styles.css; review NIT-3)
- [X] T035 A command-line test that `restore` skips protected items with the reason per FR-014 (apps/cli/src/core-removal.test.ts; review NIT-5)

## Phase 10: Re-review fixes

- [X] T036 Check for a second name again once the item has landed in the protected place, move it back to Quarantine with the checked move when found (a plain report when that fails), refuse items holding another volume, neutral reason, tests (a link made right before the move, a failed move back, a volume), SECURITY.md, and the race harness at 0 of 100 per FR-017 (restore.ts, restore.test.ts; re-review RR-1)
- [X] T037 A test that swaps the stored entry and updates the record after the question per FR-011 (restore.test.ts; re-review RR-2)

## Phase 11: Re-review 2 fixes

- [X] T038 Move a blocked move back to a fresh name in the run's items folder, record it as the stored name (`data-model.md` `ManifestItem.storedName`, only `.MacCleaner-held-<16 hex>`, any other value makes the run untrusted; journal.ts `itemStoredPath`, used by restore, purge and the leftover search), SECURITY.md (also folders made read-only and an item locked through its other name, both verified to stop the move back), tests incl. a purge of the held entry that leaves `items/<n>` alone, and the review's moveback-blocked.mjs back in quarantine per FR-017 (re-review 2 RR2-1)
- [X] T039 Keep a halfway move back recorded in quarantine with the move's own reason, never "It is at <place> now", with a test that purge still finds the leftover, and moveback-stranded.mjs per FR-017 (re-review 2 RR2-2)

## Phase 12: Re-review 3 fix

- [X] T040 Find a held entry the record lost before restore, purge and the partly-purged repair use the stored entry (moves.ts `adoptStored`, by `data-model.md` `ManifestItem.storedName` form and device and inode), never purging such an item as gone, with tests of the review's full disk scenario (blocker present and removed) and held-fulldisk.mjs per FR-017 (re-review 3 RR3-1)

## Phase 13: Convergence

- [X] T041 Write the record when restore's held entry lookup changed the stored name, also for an item it then skips, with a test per FR-017 (partial)

## Phase 14: Re-review 4 fix

- [X] T042 Keep a right record, read the `items` folder at most once per restore or purge call (`heldListing`, by device and inode) and never through a link in place of it, with unit tests for each and the review's adopt-cost.mjs, adopt-hardlink.mjs and adopt-linkfolder.mjs per FR-017 (re-review 4 RR4-1)
