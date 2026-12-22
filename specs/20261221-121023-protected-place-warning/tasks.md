---

description: "Task list for the protected-place warning"
---

# Tasks: A warning when an item from a place macOS protects goes to quarantine

**Input**: Design documents from `specs/20261221-121023-protected-place-warning/`

**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/protected-note.md

**Tests**: requested (the brief: every new check has a test that fails without it, proved with an
altered copy; the constitution: an e2e test for changes to the window).

**Organization**: grouped by user story.

## Format: `[ID] [P?] [Story] Description`

## Phase 1: Setup

- [X] T001 Point `.specify/feature.json` at `specs/20261221-121023-protected-place-warning` (local, gitignored) and run `yarn install` in the worktree

---

## Phase 2: Foundational (blocking prerequisites)

- [X] T002 [P] Write `packages/core/src/privacy-places.test.ts`: each place of data-model.md "Protected places" (inside `Library/Containers` and `Library/Group Containers`, `Library/Application Support/MobileSync` itself and inside), not the two container folders themselves, not `Library/ContainersOld/x` or `Library/Group ContainersX/x`, not `Library/HTTPStorages/x`, `Library/WebKit/x`, `Library/Application Scripts/x`, `Library/Caches/x`, not a relative path or one outside the home, a case variant marked; the returned place in `~` form
- [X] T003 Create `packages/core/src/privacy-places.ts` with `privacyProtectedPlace(realPath, home)` per data-model.md "Protected places" (closed list, each entry's source in a comment, lower-case compare with `isStrictlyInside`), and export it from `packages/core/src/index.ts`
- [X] T004 Add `privacyProtected?: true` to `Finding` in `packages/core/src/scanner.ts` and set it in `measuredEntry` from `check.real` (data-model.md Marks, `Finding.privacyProtected`); test in `packages/core/src/scanner.test.ts` that a quarantine rule's finding inside `Library/Containers` is marked and one in `Library/Caches` is not
- [X] T005 Add `privacyProtected?: true` to `AppPart` in `packages/core/src/apps/inventory.ts`, set from the part's real path (data-model.md Marks, `AppPart.privacyProtected`); test in the inventory tests that a sandbox container part is marked and a cache part is not
- [X] T006 Add `privacyProtected: boolean` to `FindingView` and `AppPartView` in `apps/desktop/src/shared/api/scan.ts` and to `QuarantineItemView` in `apps/desktop/src/shared/api/quarantine.ts`; map them in `apps/desktop/src/main/scanService.ts` (`toFindingView` for data-model.md Marks `FindingView.privacyProtected`, `toAppView` for `AppPartView.privacyProtected`) and `apps/desktop/src/main/removalViews.ts` (`toRunView`, from `item.originalPath` with the helper; data-model.md Marks, `QuarantineItemView.privacyProtected`); default `false` in `apps/desktop/src/renderer/src/testing/fakeFinding.ts`; tests for both mappings (a container item marked, a Caches item not)

**Checkpoint**: the mark reaches the window and `scan --json`.

---

## Phase 3: User Story 1 - Told before an item from a protected place goes to quarantine (P1) MVP

**Goal**: the note on both steps of the Needs review confirmation, and the Safe screen, in quarantine mode.

**Independent Test**: spec User Story 1.

- [X] T007 [P] [US1] Write `apps/desktop/src/renderer/src/model/protectedNote.test.ts`: none gives null; one title; two joined by "and"; three; five give three titles and "and 2 more"; singular and plural sentences per contracts/protected-note.md
- [X] T008 [US1] Create `apps/desktop/src/renderer/src/model/protectedNote.ts` with the item note and the Remove app note texts per contracts/protected-note.md
- [X] T009 [US1] In `apps/desktop/src/renderer/src/dialogs/RemovalDialog.tsx` show the note (`data-testid="protected-note"`) on the Safe screen, step 1 and step 2 when `mode === 'quarantine'`, not a tool command, and a marked finding is among the heading's entries (an entry is marked when any member is)
- [X] T010 [P] [US1] Add `addIosBackups(home)` to `apps/desktop/e2e/fixtureHome.ts` (two backups of one device with `Info.plist`, older one offered) and write `apps/desktop/e2e/protected-place.spec.ts`: Move to Quarantine for the older backup shows the note naming it on both steps; Move to Trash shows none; an installer alone shows none; the backup moves

---

## Phase 4: User Story 2 - Remove app (P1)

**Independent Test**: spec User Story 2.

- [X] T011 [US2] In `apps/desktop/src/renderer/src/dialogs/RemoveAppDialog.tsx` add the Remove app note line (`data-testid="protected-app-note"`) inside step 1's warning while a ticked data folder is marked
- [X] T012 [US2] e2e in `apps/desktop/e2e/protected-place.spec.ts`: the fixture app with a `Library/Containers/<bundle id>` folder: the line shows with the container ticked and goes when it is unticked

---

## Phase 5: User Story 3 - Quarantine page (P2)

**Independent Test**: spec User Story 3.

- [X] T013 [US3] In `apps/desktop/src/renderer/src/pages/QuarantinePage.tsx` show the item line (`data-testid="protected-item"`) under a marked single item and group member in state `moved`, and the run note (`data-testid="protected-run"`) on a run with such items, also while closed (contracts/protected-note.md)
- [X] T014 [US3] e2e in `apps/desktop/e2e/protected-place.spec.ts`: after the backup moved, the run note shows while closed; opened, the item line shows; after Restore, neither shows

---

## Phase 6: User Story 4 - Command line (P3)

- [X] T015 [P] [US4] Say in `docs/cli.md` (`scan --json`) that a finding and an app data folder from a place macOS protects carry `"privacyProtected": true`; check that no CLI test compares a whole finding that would now carry it

---

## Phase 7: Polish & Cross-Cutting

- [X] T016 [P] `SECURITY.md`: quarantine takes away the protection macOS gave an item's place; the places marked; macOS may protect others; the note
- [X] T017 [P] Pointer lines in the amended specs: calm-removal-dialogs, guarded-removal, app-inventory, quarantine-collapsible-runs, command-line; `docs/architecture.md` spec list; `docs/rules-evidence.md` sections 24 and 27 one line each
- [X] T018 Altered-copy proofs in the scratchpad: remove each check (each place, the sibling-prefix guard, the scanner mark, the inventory mark, the run-view mark, the quarantine-mode condition, the moved-state condition) and show the matching test fails
- [X] T019 `yarn check`, `yarn smoke`, `yarn e2e`, `yarn package` and `yarn workspace @mac-cleaner/desktop smoke:packaged`; nothing left running
- [X] T020 Mark the spec Implemented, check off the tasks, commit per topic

---

## Dependencies & Execution Order

- T002-T003 before T004-T006; T006 before US1-US3.
- US1 (T007-T010) is the MVP; US2 and US3 need only Phase 2 and T008 (the note texts); US4 needs only T004-T005.
- Polish after the stories.

### Parallel Opportunities

- T002 with T007 (different files); T010 fixture work with T009; T015, T016, T017 together.

## Implementation Strategy

Foundational mark first (core, then views), then the dialog note (MVP), Remove app, the Quarantine
page, docs; one commit for core, one for the window, one for docs and specs.

## Results (2026-12-21)

- T018 altered copies (each check removed, its test run, the file restored): 23 mutations, all
  caught in their final run (the relative-path guard was missed once, then caught after its test
  was added; two more were added after a review: the note following the ticked items, and the
  group member's line on the Quarantine page, each with a new e2e step).
  Unit: each of the three places, MobileSync itself, the container folders themselves not
  marked, the sibling-prefix guard, case folding, the relative-path guard (caught after a test
  with the working folder as home was added), the scanner mark (removed / always), the inventory
  mark (removed / always), the run view mark, the finding view mark, the note's singular and
  plural. End to end: the note also in Trash mode, the note never shown, restored items still
  counted on the Quarantine page, the app data folder view mark removed, Remove app ignoring
  the ticks, the note following all selected items instead of the ticked ones, the group member's
  line removed. Not covered by a test: the Safe screen's note (no Safe rule offers an item from
  these places, and the renderer has no component tests); it uses the same condition as the
  Needs review steps.
- T019: `yarn check`, `yarn smoke`, `yarn e2e` (49 passed; 50 after the review's added test), `yarn package` and the packaged smoke
  passed; the test app never took the focus; nothing left running.
- Converge: no remaining work.
