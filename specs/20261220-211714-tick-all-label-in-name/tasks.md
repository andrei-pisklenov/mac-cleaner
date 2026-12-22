---

description: "Task list for naming the select-all boxes by the words they show"
---

# Tasks: Select-all boxes are named by the words they show

**Input**: Design documents from `/specs/20261220-211714-tick-all-label-in-name/`

**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/review-confirmation.md

**Tests**: the constitution asks for `yarn e2e` and a test in `apps/desktop/e2e/` for window
changes; the existing review-dialog and custom-rules e2e tests change their locators to the new
names. No unit test: the names are rendered markup, which the e2e tests read from a real window.

**Organization**: grouped by user story. All paths are from the repository root.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies)
- **[Story]**: Which user story this task belongs to (US1, US2, US3)

---

## Phase 1: Setup

No setup: no new dependency or configuration.

---

## Phase 2: Foundational

- [X] T001 Add an optional `name` prop to apps/desktop/src/renderer/src/components/MasterCheckbox.tsx: the box's whole accessible name, given instead of `label` (a union type, so each caller passes exactly one); with `label` the name stays `Select <label>`, so other callers do not change (research.md section 1; FR-003)

**Checkpoint**: `MasterCheckbox` takes `name`; nothing passes it yet.

---

## Phase 3: User Story 1 - Tick all by saying what the box shows (Priority: P1) 🎯 MVP

**Goal**: the tick-all box's accessible name is its visible text (FR-001).

**Independent Test**: the confirmation for three items with different warnings has a box named
`Tick all 3: I have read every warning`; ticking it ticks every row.

- [X] T002 [US1] In apps/desktop/src/renderer/src/dialogs/RemovalDialog.tsx build the tick-all text once and pass it as both the visible `<span>` and the box's `name` (data-model.md, Tick all row)
- [X] T003 [P] [US1] In apps/desktop/e2e/review-dialog.spec.ts find the tick-all box by `/^Tick all \d+: I have read every warning$/`, and in apps/desktop/e2e/custom-rules.spec.ts check that no box with that name shows for one row

**Checkpoint**: User Story 1 works on its own.

---

## Phase 4: User Story 2 - Tick a warning group by saying what the box shows (Priority: P1)

**Goal**: each group box's name starts with its visible text and ends with its warning (FR-002).

**Independent Test**: a group of two has a box whose name starts with `All 2 under this warning`;
ticking it ticks that group's rows only.

- [X] T004 [US2] In apps/desktop/src/renderer/src/dialogs/WarningGroups.tsx build the visible `All <n> under this warning` once; pass it to the `<span>` and `${visible}: ${short warning}` as the box's `name` (data-model.md, Group row; research.md section 2)
- [X] T005 [P] [US2] In apps/desktop/e2e/review-dialog.spec.ts find the group box by `/^All \d+ under this warning: /`

**Checkpoint**: both stories work.

---

## Phase 5: Polish & Cross-Cutting Concerns

- [X] T006 [P] Update specs/20261219-221756-calm-removal-dialogs/contracts/review-confirmation.md and research.md section 4 to the new names, each with a pointer to this spec (contracts/review-confirmation.md; FR-004)
- [X] T007 Run `yarn check` and `yarn e2e` (quickstart.md steps 1 and 2)

---

## Phase 6: User Story 3 - The other select-all boxes say what they show (Priority: P2)

Added 2026-12-20 with the spec's User Story 3.

**Goal**: Remove app's data folders box, the Quarantine page's box and the lists' box are named by
their visible text (FR-005, FR-006, FR-007).

**Independent Test**: Remove app for the fixture app finds a box named `All data folders · <n>`;
the Quarantine page and a list find `Select all · <n item(s)>`; each ticks what a click ticks.

- [X] T008 [P] [US3] In apps/desktop/src/renderer/src/dialogs/RemoveAppDialog.tsx build `All data folders · <n>` once and pass it to the `<span>` and as the box's `name` (data-model.md, Remove app row; FR-005)
- [X] T009 [P] [US3] In apps/desktop/src/renderer/src/pages/QuarantinePage.tsx build `Select all · <n item(s)>` once and pass it as the label text and the box's `name`; change nothing else in this file (data-model.md, Quarantine row; FR-006)
- [X] T010 [P] [US3] In apps/desktop/src/renderer/src/pages/FindingList.tsx do the same for the lists' box; change nothing else in this file (data-model.md, list row; FR-006)
- [X] T011 [US3] e2e: apps/desktop/e2e/app-removal.spec.ts finds `/^All data folders · \d+$/`; apps/desktop/e2e/quarantine.spec.ts finds `/^Select all · \d+ items?$/`; apps/desktop/e2e/list-filters.spec.ts checks the lists' box (`select-all`) has that accessible name (FR-007)
- [X] T012 Add pointers in specs/20261127-160314-guarded-removal/spec.md (User Story 7, FR-004) and specs/20261219-181553-quarantine-collapsible-runs/spec.md (Select all), and the User Story 3 section of contracts/review-confirmation.md (FR-007)
- [X] T013 Run `yarn check` and `yarn e2e` (quickstart.md steps 1 and 2)

---

## Dependencies & Execution Order

- T001 before T002 and T004 (both pass `name`).
- T002 and T004 touch different files and can run in parallel after T001; T003 and T005 both
  edit review-dialog.spec.ts, so run them one after the other.
- T006 any time; T007 last.
- User Story 3: T008, T009, T010 touch different files and need only T001; T011 after them;
  T012 any time; T013 last.

## Parallel Example

```text
After T001: T002 (RemovalDialog.tsx) and T004 (WarningGroups.tsx) together; T006 (spec docs) beside them.
```

## Implementation Strategy

MVP is User Story 1 (T001 to T003). User Story 2 is the same change for the group boxes; both are
small enough to land in one commit with the contract update. User Story 3 (T008 to T013) lands
in a second commit.
