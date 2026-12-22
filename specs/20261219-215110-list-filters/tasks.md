---

description: "Task list: filter the lists by age and size"
---

# Tasks: Filter the lists by age and size

**Input**: Design documents from `specs/20261219-215110-list-filters/`

**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/

**Tests**: included; the constitution asks for tests with every change and an e2e test for
changes to the window.

**Organization**: Tasks are grouped by user story to enable independent implementation and testing of each story.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies)
- **[Story]**: Which user story this task belongs to (US1 to US4)

## Phase 1: Setup

- [X] T001 Read `apps/desktop/e2e/finding-dates.spec.ts` and `apps/desktop/e2e/fixtureHome.ts` for how a fake home sets file times and sizes, and note the recipe for the new e2e

---

## Phase 2: Foundational (blocking)

- [X] T002 [P] Extract `sizeUnknown(finding)` from `sizeLabel` in `apps/desktop/src/renderer/src/model/findings.ts` (same condition, `sizeLabel` uses it), with a test in `apps/desktop/src/renderer/src/model/findings.test.ts`
- [X] T003 Pure filter model in `apps/desktop/src/renderer/src/model/filters.ts`: `ListFilter` (`data-model.md` ListFilter.minAgeDays, ListFilter.minBytes), `NO_FILTER`, `isActive`, the presets (`data-model.md` Presets), `entryPasses(entry, filter, now)` (`data-model.md` Row test, research 4: unknown Updated, a future date, unknown size), `filterEntries`, `shownIds(findings, list, filter, now)` (`data-model.md` Derived), and own-value parsing (`parseOwnDays`: whole number ≥ 0; `parseOwnSize`: number ≥ 0 with decimals, times the unit, rounded; invalid text is null; 0 means Any), with `apps/desktop/src/renderer/src/model/filters.test.ts` (injected `now`)
- [X] T004 [P] `useFilters` in `apps/desktop/src/renderer/src/hooks/useFilters.ts`: `Record<'safe' | 'review', ListFilter>` (`data-model.md` Filters), all `NO_FILTER` at start, `setFilter(list)`

**Checkpoint**: the model and state exist; no view uses them yet.

---

## Phase 3: User Story 1 - Show only what has not changed for a while (P1) 🎯 MVP

**Goal**: the age picker filters Safe to remove and Needs review.

**Independent Test**: fake home with items updated 10, 70 and 200 days ago; 2 months shows the 70- and 200-day items; 100 own days shows the 200-day item.

- [X] T005 [US1] `ListFilterBar` in `apps/desktop/src/renderer/src/components/ListFilterBar.tsx` with the age picker and own days field per `contracts/window-ui.md` (testids `filter-age`, `filter-age-days`; an invalid own value keeps the last valid one; picking Own… keeps the current value until a number is typed)
- [X] T006 [US1] In `apps/desktop/src/renderer/src/pages/FindingList.tsx`: take `filter` and `onFilter` props, show the bar for `safe` and `review` (not `system`), and pass each section's entries through `filterEntries` before `sortRows`; a section with no shown rows is not shown
- [X] T007 [US1] In `apps/desktop/src/renderer/src/App.tsx`: `useFilters`, pass each list's filter and setter to `FindingList`
- [X] T008 [US1] Styles for the filter bar in `apps/desktop/src/renderer/src/styles.css`, in the style of the list head
- [X] T009 [US1] e2e in `apps/desktop/e2e/list-filters.spec.ts`: age presets and an own value of days on a fake home

---

## Phase 4: User Story 2 - Show only the big items (P1)

**Goal**: the size picker, combined with age.

**Independent Test**: items of 50 MB, 600 MB and 2 GB; 500 MB shows two; own 1 GB shows one; with an age filter both apply.

- [X] T010 [US2] Size picker, own value field and MB/GB unit in `apps/desktop/src/renderer/src/components/ListFilterBar.tsx` (testids `filter-size`, `filter-size-value`, `filter-size-unit`; decimal units per `data-model.md` Presets)
- [X] T011 [US2] e2e in `apps/desktop/e2e/list-filters.spec.ts`: a size preset, an own size, and both filters together

---

## Phase 5: User Story 3 - A removal takes only what the user sees (P1)

**Goal**: hidden items are unticked; every count and the removal use shown rows only.

**Independent Test**: tick two, hide one, remove; the hidden one is still on disk; rescan keeps the filter and the hidden item unticked.

- [X] T012 [US3] In `apps/desktop/src/renderer/src/App.tsx`: an effect on `report` and the filters that unticks every finding of `safe` and `review` outside `shownIds` (research 5; never ticks anything); `onRemove` keeps only findings in `shownIds`
- [X] T013 [US3] In `apps/desktop/src/renderer/src/pages/FindingList.tsx`: Select all, its count, the section lines (items, sizes), the footer's selected count and "of" total use shown rows and their findings only
- [X] T014 [US3] e2e in `apps/desktop/e2e/list-filters.spec.ts`: hidden ticked Safe items are unticked, the footer counts the shown ones, Move to Trash leaves the hidden items on disk, a rescan keeps the filter and the hidden items unticked, Clear ticks nothing

---

## Phase 6: User Story 4 - Know what the filter hides and clear it (P2)

**Goal**: the "Filter shows N of M items · Clear" line, the empty state, one filter per list.

**Independent Test**: a filter that hides some shows the line; one that hides all shows the empty state; Clear brings every item back; Needs review keeps its own filter.

- [X] T015 [US4] The note line and Clear in `apps/desktop/src/renderer/src/components/ListFilterBar.tsx` (testids `filter-note`, `filter-clear`, `data-empty`, per `contracts/window-ui.md`), counted from the list's rows in `apps/desktop/src/renderer/src/pages/FindingList.tsx`; the details panel shows the first shown row, or nothing when none shows
- [X] T016 [US4] e2e in `apps/desktop/e2e/list-filters.spec.ts`: the note's counts, the empty state, Clear, and a separate filter in Needs review that survives switching lists

---

## Phase 7: Polish

- [X] T017 [P] `docs/architecture.md`: the new spec in the list of specs and the filter in the Features section
- [X] T018 [P] README feature list, if it lists what the lists can do
- [X] T019 `yarn check`, `yarn smoke`, `yarn e2e`; mark the spec Implemented

- [X] T020 [US3] Large folders' link to an item that a list's filter hides clears that list's filter in `apps/desktop/src/renderer/src/App.tsx` (spec edge case), with an e2e in `apps/desktop/e2e/list-filters.spec.ts`
- [X] T021 [US3] e2e: Select all under a filter ticks only shown rows, in `apps/desktop/e2e/list-filters.spec.ts`
- [X] T022 Own-value fields have no placeholder (an empty field is not Any) in `apps/desktop/src/renderer/src/components/ListFilterBar.tsx`; spec, quickstart and data model match the code

- [X] T023 [US1] Own numbers apply on Enter or blur, an invalid one is put back (spec FR-012), in `apps/desktop/src/renderer/src/components/ListFilterBar.tsx`, with e2e in `apps/desktop/e2e/list-filters.spec.ts`

---

## Dependencies & Execution Order

- Phase 2 before every story; T003 before T004..T016.
- US1 (T005–T009) before US2 (T010 extends the same component) and US4 (T015 extends it).
- US3 (T012–T014) needs only Phase 2 and T006/T007.
- Polish last.

## Parallel Example

- T002 and T004 touch different files and can run together after T003 is written.
- T017 and T018 can run together.

## Implementation Strategy

MVP is US1 plus US3 (the age filter that never removes hidden items); US2 and US4 follow in the
same branch. Commit after each phase with `yarn check` green.
