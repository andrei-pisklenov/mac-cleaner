---

description: "Task list: created and updated dates, sortable lists"
---

# Tasks: Created and updated dates, sortable lists

**Input**: Design documents from `specs/20261219-182526-finding-dates/`

**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/

**Tests**: included; the constitution asks for tests with every change and an e2e test for
changes to the window.

**Organization**: Tasks are grouped by user story to enable independent implementation and testing of each story.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies)
- **[Story]**: Which user story this task belongs to (US1 to US5)

## Phase 1: Setup

- [X] T001 Confirm in a temporary folder that `utimes` with an older time moves `birthtimeMs` back on this Mac (first the old time, then the newer mtime), and note the recipe for the fixtures in `packages/core/src/testing/` (no file needed if it fails; then tests compare with `lstat(root).birthtimeMs`)

---

## Phase 2: Foundational (blocking)

- [X] T002 Add `createdMs` to `Measurement` from the root's `lstat` (`data-model.md` Measurement.createdMs: 0 when not a finite number above 0) in `packages/core/src/measure/measure.ts`, with a test in `packages/core/src/measure/measure.test.ts`
- [X] T003 Add `createdMs` to `MEASUREMENT_KEYS` in `packages/core/src/measure/protocol.ts` and extend `packages/core/src/measure/pool.test.ts`
- [X] T004 Set `created` / `createdMs` on path findings (`data-model.md` Finding.created, Finding.createdMs) in `packages/core/src/scanner.ts`; check every place that builds a path finding; test in `packages/core/src/scanner.test.ts`; confirm with a grep that `packages/core/src/removal/` does not compare `createdMs`
- [X] T005 Add `created` to `FindingView` (`data-model.md` FindingView.created) and `dateForm` to `SettingsView` (`data-model.md` SettingsView.dateForm) in `apps/desktop/src/shared/api/scan.ts` and `apps/desktop/src/shared/api/settings.ts`; default `relative` in `apps/desktop/src/shared/settings.ts`; sanitize in `apps/desktop/src/main/settings.ts` with tests in `apps/desktop/src/main/settings.test.ts`; map `created` in `apps/desktop/src/main/scanService.ts` and its test
- [X] T006 [P] Pure date helpers in `apps/desktop/src/renderer/src/model/dates.ts`: relative form (research 5, `now` injected), absolute form, `knownTime`, entry dates (oldest Created, newest Updated, `data-model.md` Entry dates), the sort comparator (research 6), with `apps/desktop/src/renderer/src/model/dates.test.ts`
- [X] T007 [P] `ItemDate` and the `DateForm` context in `apps/desktop/src/renderer/src/components/ItemDate.tsx` (contract window-api UI: a `<button>` with the other form as `title`, a click toggles and stops propagation, "Unknown" is plain text); `SortHeader` and `RowDates` in the same file (`aria-pressed`, `data-sort`, `data-testid` per column)
- [X] T008 Provide the context in `apps/desktop/src/renderer/src/App.tsx`: the form from `settings.dateForm`, toggling saves the latest saved settings with the new form (never a slider preview; `toggleDateForm` in `hooks/useSettings.ts`); the Settings page keeps the current `dateForm` when it saves

**Checkpoint**: core, settings and the date pieces exist; no view uses them yet.

---

## Phase 3: User Story 1 - See how old each item is (P1) 🎯 MVP

**Goal**: rows and details of Safe to remove, Needs review and System show Created and Updated.

**Independent Test**: scan a fake home with known times; check rows, details and a group.

- [X] T009 [US1] Rows and group rows show Created and Updated as `ItemDate` cells next to the row button inside `row-wrap`; the details show Created and Updated instead of Last change; a group's members show their own dates; in `apps/desktop/src/renderer/src/pages/FindingList.tsx` and `pages/FindingInspector.tsx`
- [X] T010 [US1] Grid columns and the date cells' styles in `apps/desktop/src/renderer/src/styles.css`

---

## Phase 4: User Story 2 - Order a list by size, created or updated (P1)

**Goal**: Size, Created and Updated headers order each section.

**Independent Test**: click Updated on a fake home's list and check each section.

- [X] T011 [US2] Sort state per list in `apps/desktop/src/renderer/src/hooks/useSorts.ts`, used by `App.tsx` (default size, descending; kept while the app runs)
- [X] T012 [US2] Header row with `SortHeader` and the comparator applied to each section's entries (`entriesOf` stays unchanged) in `apps/desktop/src/renderer/src/pages/FindingList.tsx`

---

## Phase 5: User Story 3 - Relative or absolute, one click (P2)

**Goal**: one click switches every date; remembered.

- [X] T013 [US3] e2e spec (and a Large folders test) `apps/desktop/e2e/finding-dates.spec.ts`: rows show both dates, Updated orders oldest first, a click on a date switches every date and the form is in the fixture's `settings.json`, a click on a date does not select the row

---

## Phase 6: User Story 4 - Large folders and app data folders (P2)

- [X] T014 [P] [US4] `FolderNode.createdMs` (`data-model.md` FolderNode.createdMs) for entered and size-only folders in `packages/core/src/measure/tree.ts`, test in `packages/core/src/measure/tree.test.ts`; `created` in `LargeFolderEntryView` (`data-model.md` LargeFolderEntryView.created) in `apps/desktop/src/shared/api/largeFolders.ts` and `apps/desktop/src/main/largeFoldersService.ts`
- [X] T015 [P] [US4] `AppPart.created` (`data-model.md` AppPart.created) in `packages/core/src/apps/inventory.ts` with its test; `AppPartView.created` (`data-model.md` AppPartView.created) in `apps/desktop/src/shared/api/scan.ts` and `apps/desktop/src/main/scanService.ts`
- [X] T016 [US4] Large folders rows and details show both dates; header and sort for subfolders (unmeasured and loose-file rows last) in `apps/desktop/src/renderer/src/pages/LargeFolders.tsx`, sort state in `hooks/useSorts.ts`
- [X] T017 [US4] An app's data folders show both dates in `apps/desktop/src/renderer/src/pages/AppsList.tsx`

---

## Phase 7: User Story 5 - Dates on the command line (P3)

- [X] T018 [P] [US5] `created` and `updated` per Safe item and "updated …" in the text in `apps/cli/src/summary.ts` (and where the text is printed), tests in `apps/cli/src/summary.test.ts`

---

## Phase 8: Polish

- [X] T019 Smoke checks that findings and Large folders entries reach the window with `created` in `apps/desktop/src/main/smoke/pageChecks.ts` / `smoke/exclusions.ts`
- [X] T020 [P] Update the findings report spec (FR-004 to FR-006, the "sorting is by size only" assumption), the Large folders, app inventory and command line specs, `docs/cli.md` and the spec list in `docs/architecture.md`
- [X] T021 `yarn check`, `yarn smoke`, `yarn e2e`; mark this file's tasks done and set the spec's status to Implemented

---

## Dependencies

- T001 → T002 → T003 → T004 → T005; T006 and T007 in parallel after T005; T008 after T007.
- US1 (T009, T010) after Phase 2; US2 after US1 (same file); US3's e2e after US1 and US2.
- US4 core tasks (T014, T015) can run any time after T002; their views after T007.
- US5 after T004.

## Implementation Strategy

MVP is US1 + US2 (the user's main ask: see and order by age). Then US4, US5, the e2e test and the
docs. One commit per phase.
