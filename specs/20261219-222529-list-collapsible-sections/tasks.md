---

description: "Task list for collapsible sections in the findings lists"
---

# Tasks: Collapsible sections in the findings lists

**Input**: Design documents from `/specs/20261219-222529-list-collapsible-sections/`

**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/window-ui.md

**Tests**: the constitution asks for `yarn e2e` and a test in `apps/desktop/e2e/` for window
changes, and unit tests for pure helpers; both are included.

**Organization**: grouped by user story. All paths are from the repository root.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies)
- **[Story]**: Which user story this task belongs to (US1, US2, US3)

---

## Phase 1: Setup

- [X] T001 Create apps/desktop/src/renderer/src/model/sections.ts with `SectionKey` and `SECTION_KEYS` (data-model.md: SectionKey) and `sectionOf(finding)` (data-model.md: SectionKey, `sectionOf`), the same split as `listSections` in apps/desktop/src/renderer/src/model/filters.ts

---

## Phase 2: Foundational

- [X] T002 Add `sectionHeader(list, key, rows, selected)` to apps/desktop/src/renderer/src/model/sections.ts: the header texts of contracts/window-ui.md (name, tool qualifier, item count, size, " · M selected" when `selected` > 0), moving the inline texts out of apps/desktop/src/renderer/src/pages/FindingList.tsx
- [X] T003 Add `selectedRows(rows, checkedIds)` to apps/desktop/src/renderer/src/model/sections.ts: rows with at least one ticked, selectable member (data-model.md: Derived on render, header's selected count); use it for the footer's `checkedRows` in apps/desktop/src/renderer/src/pages/FindingList.tsx too
- [X] T004 [P] Unit tests for `sectionOf`, `sectionHeader` (every list and key, singular and plural, with and without a selected count) and `selectedRows` in apps/desktop/src/renderer/src/model/sections.test.ts

**Checkpoint**: header texts come from the model; the list looks the same except for the new counts.

---

## Phase 3: User Story 1 - Fold away a section I am done with (Priority: P1) 🎯 MVP

**Goal**: each section header opens and closes its section by click, Enter or Space.

**Independent Test**: close "Waits until an app quits" in Needs review; its rows go, the header
stays; open it again.

- [X] T005 [US1] Create apps/desktop/src/renderer/src/hooks/useFolds.ts: `folds: Record<ListName, ReadonlySet<SectionKey>>` starting empty, `toggleFold(list)(key)` and `openFold(list, key)` (data-model.md: Folds)
- [X] T006 [US1] In apps/desktop/src/renderer/src/pages/FindingList.tsx take `closed: ReadonlySet<SectionKey>` and `onToggleSection(key)`; render each section as `button.section-toggle` (chevron, `aria-expanded`, `aria-controls`, `data-testid="section-<key>"`) plus a `div[role=group]` with its rows only while open, as contracts/window-ui.md describes
- [X] T007 [US1] Wire `useFolds` into apps/desktop/src/renderer/src/App.tsx: pass `folds[view]` and `toggleFold(view)` to `FindingList`
- [X] T008 [P] [US1] Style `.section-toggle` (the `.group` header look, full width, no button chrome, focus ring, hover) and its chevron turn in apps/desktop/src/renderer/src/styles.css, reusing the `.run-toggle .chev` rule
- [X] T009 [US1] Details fallback (FR-008): pick the selected entry only from open sections, else the first row of an open section, else none, in apps/desktop/src/renderer/src/pages/FindingList.tsx
- [X] T010 [US1] Large folders' jump opens the target's section (FR-009): in `onOpenFinding` of apps/desktop/src/renderer/src/App.tsx call `openFold(list, sectionOf(finding))`

**Checkpoint**: sections fold in all three lists.

---

## Phase 4: User Story 3 - Ticks in a closed section are never a surprise (Priority: P1)

**Goal**: ticks stay; a closed header says how many; removal and its confirmation take them as before.

**Independent Test**: tick two items in "You can choose", close it, header "· 2 selected", footer
2 items, Move to Trash lists both.

- [X] T011 [US3] Pass `selectedRows(...).length` to `sectionHeader` only for a closed section in apps/desktop/src/renderer/src/pages/FindingList.tsx (FR-006); Select all, the footer and `onRemove` keep reading every filtered row (FR-005), no change in apps/desktop/src/renderer/src/App.tsx

---

## Phase 5: User Story 2 - The list stays as I left it while the app runs (Priority: P2)

**Goal**: folds survive page changes and scans; restart opens everything.

**Independent Test**: close a section, change page, scan again, come back: still closed.

- [X] T012 [US2] Check nothing resets the folds on a scan, a filter change or a removal (App state only, data-model.md: Folds) in apps/desktop/src/renderer/src/App.tsx and apps/desktop/src/renderer/src/hooks/useScan.ts

---

## Phase 6: Polish & Cross-Cutting Concerns

- [X] T013 [P] E2E apps/desktop/e2e/list-sections.spec.ts: the quickstart.md scenarios (fold and Enter, counts and confirmation, Safe stays open, page change and rescan, Large folders' jump)
- [X] T014 [P] Smoke check in apps/desktop/src/main/smoke/pageChecks.ts (`LIST_UI_CHECKS`, asserted in apps/desktop/src/main/smoke/run.ts): Safe to remove's Ready header is open, closes (no rows, "· N selected") and opens again
- [X] T015 [P] Update existing e2e and smoke expectations that read the old header texts, if any, in apps/desktop/e2e/ and apps/desktop/src/main/smoke/
- [X] T016 [P] Pointers: findings-report spec FR-004 (specs/20261127-141652-findings-report/spec.md) and list-filters spec FR-007 (specs/20261219-215110-list-filters/spec.md; FR-008's counts follow from it) link this spec; docs/architecture.md lists the spec
- [X] T017 Run `yarn check`, `yarn smoke`, `yarn e2e`; mark the spec Implemented

---

## Dependencies & Execution Order

- T001 → T002, T003 → T004; T005 → T006 → T007; T006 → T009, T011; T005 + T001 → T010.
- US1 (Phase 3) is the MVP; US3 needs T006; US2 is a check of US1's state placement.
- Polish after the stories; T013–T016 can run in parallel.

## Parallel Example

```text
T004 (unit tests) alongside T005 (hook); T008 (CSS) alongside T006; T013, T014, T016 together.
```

## Implementation Strategy

MVP is US1 (fold by click); US3 adds the selected count, which keeps removal honest with a closed
first section, and ships with it in one branch. US2 needs no extra code beyond the state placement.

## Converge (2026-12-19)

`/speckit-analyze`: 100% FR coverage, 0 critical, three LOW notes (FR-010 and the filter count met
by unchanged code; "open after a restart" holds by in-memory state, not tested). `/speckit-converge`:
the code meets every FR; no task appended.
