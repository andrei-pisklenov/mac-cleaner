---

description: "Task list for a click on a row ticking its box"
---

# Tasks: A click on a row ticks its box

**Input**: Design documents from `/specs/20261219-225449-row-click-toggle/`

**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/window-ui.md

**Tests**: the constitution asks for `yarn e2e` and a test in `apps/desktop/e2e/` for window
changes; included. No unit test: the behaviour is the browser's label activation (research.md).

**Organization**: grouped by user story. All paths are from the repository root.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies)
- **[Story]**: Which user story this task belongs to (US1, US2)

---

## Phase 1: Setup

No setup: no new dependency or configuration.

---

## Phase 2: Foundational

- [X] T001 Create apps/desktop/src/renderer/src/components/PickRow.tsx: `<label className="pick-row">` around its children; on click, when the target is not an `input` and the pointer moved more than 4 px since the mouse went down, `preventDefault()` (research.md: Text selection)
- [X] T002 [P] Add `.pick-row` to apps/desktop/src/renderer/src/styles.css: flex row with the `li`'s gap and alignment, `flex: 1`, `min-width: 0`; the padding of `.mini-list li` and `.mini-list .members li` moves to the label for rows that hold one (`li.pick`); `cursor: pointer` only while the label holds an enabled `.cb` (research.md: Layout; FR-005)

**Checkpoint**: the component and its styles exist; no list uses them yet.

---

## Phase 3: User Story 1 - Pick quarantine items by clicking their rows (Priority: P1) 🎯 MVP

**Goal**: a click on a Quarantine item row or a project folder row toggles its box (FR-001, FR-002).

**Independent Test**: open a cleanup on a fake home, click an item's title: ticked and counted;
again: unticked.

- [X] T003 [US1] In apps/desktop/src/renderer/src/pages/QuarantinePage.tsx, wrap the content of a single item's `li` (box or `cb-space`, text, size, chip) in `PickRow` and give the `li` the `pick` class; a row without a box has nothing for the label to tick (contracts/window-ui.md)
- [X] T004 [US1] In apps/desktop/src/renderer/src/pages/QuarantinePage.tsx (`QuarantineGroup`), do the same for each folder row inside a project's `members` list; leave the project row (`li.bunch`, its `summary`) and the run header unchanged (FR-007)
- [X] T005 [US1] e2e in apps/desktop/e2e/quarantine.spec.ts: a click on an item's title ticks it and the footer counts it, a second click unticks it, a click on the box toggles it exactly once (FR-004, SC-003), a drag across its path does not tick it (FR-006); a click on a folder row in an open project ticks that folder, the project's box shows some ticked, the project and the run stay open (FR-002)

**Checkpoint**: User Story 1 works on its own.

---

## Phase 4: User Story 2 - Pick an app's data folders by clicking their rows (Priority: P2)

**Goal**: a click on a Remove app data folder row or the "All data folders" row toggles its box (FR-003).

**Independent Test**: open Remove app on a fake home, click a data folder's name: unticked, the
total drops.

- [X] T006 [US2] In apps/desktop/src/renderer/src/dialogs/RemoveAppDialog.tsx, wrap the content of each data folder `li` and of the "All data folders" `li` in `PickRow` and give the `li`s the `pick` class; the app's own row stays as it is (contracts/window-ui.md)
- [X] T007 [US2] e2e in apps/desktop/e2e/app-removal.spec.ts: a click on the data folder's name unticks it and the size at the top drops by its size; a second click ticks it again (FR-003); the app's own row (no box) does not change anything on a click (FR-005); with a second copy of the app (same bundle ID) the boxes are disabled and a row click changes nothing, with no pointer

**Checkpoint**: both stories work.

---

## Phase 5: Polish & Cross-Cutting Concerns

- [X] T008 [P] Add a pointer to this spec in specs/20261219-181553-quarantine-collapsible-runs/spec.md (FR-004, per-item tick boxes) and in the Remove app story of specs/20261127-160314-guarded-removal/spec.md
- [X] T009 Run `yarn check`, `yarn smoke` and `yarn e2e`; every existing spec passes unchanged (SC-002); set this spec's status to Implemented

---

## Dependencies & Execution Order

- T001 and T002 come first (Foundational); they touch different files ([P]).
- US1 (T003 to T005) and US2 (T006, T007) depend only on T001 and T002 and can run in either
  order; they touch different files.
- T008 can run any time; T009 runs last.

## Parallel Example

```text
T001 PickRow.tsx  ||  T002 styles.css
T003+T004 QuarantinePage.tsx  ||  T006 RemoveAppDialog.tsx
```

## Implementation Strategy

MVP is User Story 1 (Quarantine, the list where the user ticks items one by one). User Story 2
adds the same component to the Remove app dialog. Both ship together in one branch.
