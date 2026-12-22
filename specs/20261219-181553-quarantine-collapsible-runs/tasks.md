---

description: "Task list for collapsible cleanup runs on the Quarantine page"
---

# Tasks: Collapsible cleanup runs on the Quarantine page

**Input**: Design documents from `/specs/20261219-181553-quarantine-collapsible-runs/`

**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/quarantine-run-row.md

**Tests**: the constitution asks for `yarn e2e` and a test in `apps/desktop/e2e/` for window
changes; it is included (no new pure helper, so no new unit test; the 2026-12-19 amendment adds
unit tests for `choicesOf` and `rowCount`, which its count uses).

**Organization**: grouped by user story. All paths are from the repository root.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies)
- **[Story]**: Which user story this task belongs to (US1, US2, US3)

---

## Phase 1: Setup

- [X] T001 [P] Add a `chevron` icon (right-pointing, `m9 18 6-6-6-6`) to `PATHS` in apps/desktop/src/renderer/src/components/icons.tsx

---

## Phase 2: Foundational

- [X] T002 In `reload` of `QuarantinePage` (apps/desktop/src/renderer/src/pages/QuarantinePage.tsx), prune the open runs to the run IDs of the new list, the same way the ticks are pruned there (data-model.md: Open runs, pruning after a reload); no new helper module

**Checkpoint**: icon and pruning ready.

---

## Phase 3: User Story 1 - See the cleanups at a glance (Priority: P1) 🎯 MVP

**Goal**: every run shows as a closed row with date, item count and held line; no items show.

**Independent Test**: quarantine items in two runs on a fake home; the page shows the run rows
and no `quarantine-item` tick boxes.

- [X] T003 [US1] In `QuarantinePage` (apps/desktop/src/renderer/src/pages/QuarantinePage.tsx), hold the open runs as `useState<Set<string>>(new Set())` (data-model.md: Open runs) and render a run's `mini-list` only when its ID is in the set; the review warning stays outside, under the head (FR-003)
- [X] T004 [US1] In the same run card, wrap the title and held line in `button.run-toggle` with the chevron, `aria-expanded`, `aria-controls` (the items list's id) and `data-testid="quarantine-run-toggle"`, next to the run's tick box, as contracts/quarantine-run-row.md describes, in apps/desktop/src/renderer/src/pages/QuarantinePage.tsx
- [X] T005 [P] [US1] Style `.run-toggle` (no button chrome, full width, left-aligned text, focus ring, hover background) and the chevron turn (`[aria-expanded="true"] .chev` rotated 90°) in apps/desktop/src/renderer/src/styles.css

**Checkpoint**: the page shows collapsed rows.

---

## Phase 4: User Story 2 - Open a run for its items (Priority: P1)

**Goal**: a click, Enter or Space opens and closes a run; opened runs stay open after a reload.

**Independent Test**: open one of two runs; its items show and the other stays closed; restore an
item; the opened run is still open.

- [X] T006 [US2] Toggle the run's ID in the open set on the button's click, with the pruning from T002 in apps/desktop/src/renderer/src/pages/QuarantinePage.tsx (FR-005, FR-008)

**Checkpoint**: runs open and close; the state survives a restore and a purge.

---

## Phase 5: User Story 3 - Act on a whole run without opening it (Priority: P2)

**Goal**: the run's tick box, Select all, Restore and Delete for good work on closed runs.

**Independent Test**: tick a closed run's tick box and press Restore; its items are restored.

- [X] T007 [US3] Check that the run's master tick box sits outside the toggle button (a click does not open the run, FR-006) and that `all`, `chosen`, the footer and the purge dialog are computed from `data`, not from rendered rows (FR-007), in apps/desktop/src/renderer/src/pages/QuarantinePage.tsx

---

## Phase 6: Tests and polish

- [X] T008 Update the Quarantine scripts in apps/desktop/src/main/smoke/pageChecks.ts to open the runs (`quarantine-run-toggle`) before they count or click `quarantine-item` tick boxes; the screenshot loop keeps the rows collapsed
- [X] T009 Update apps/desktop/e2e/quarantine.spec.ts: open the runs before using item tick boxes in the existing tests, and add a test for collapsed by default (no items, `aria-expanded="false"`), ticking a closed run's tick box (footer count, still closed), opening and closing by keyboard, the open state after a restore, and closed again after leaving the page
- [X] T010 [P] Point the guarded removal spec's User Story 4 and FR-018 to this spec in specs/20261127-160314-guarded-removal/spec.md and add this spec to the Features table in docs/architecture.md; README describes the page only in general terms and needs no change
- [X] T011 Run `yarn check`, `yarn smoke` and `yarn e2e`, and walk through quickstart.md

---

## Phase 7: Amendment 2026-12-19 - "N selected" on a closed run

**Goal**: a closed run's title says how many of its items are ticked (FR-002, FR-010, SC-005).

**Independent Test**: tick a closed run's tick box; its title ends in "· N selected" with the
footer's N; open it and the count is gone.

- [X] T012 [US3] In the run card of `QuarantinePage` (apps/desktop/src/renderer/src/pages/QuarantinePage.tsx), add " · N selected" to the title in `button.run-toggle` while the run is closed and N, the page's `rowCount` of the run's ticked choices, is 1 or more (FR-002, FR-010)
- [X] T013 [US3] Update apps/desktop/e2e/quarantine.spec.ts: the title's "· N selected" against the footer, a partly ticked closed run shows the smaller count, an open run and no ticks show none, the count follows a restore, the button's accessible name holds it, and a project's two folders count as one; unit tests for `choicesOf` and `rowCount` in apps/desktop/src/renderer/src/model/quarantine.test.ts
- [X] T014 Check apps/desktop/src/main/smoke/pageChecks.ts and run.ts: the Quarantine scripts match on test ids, not the title text, so the longer title needs no change
- [X] T015 [P] Check docs (README, docs/, CLAUDE.md, .claude/skills/) for text about the Quarantine run row that the count changes: none describes the title
- [X] T016 Run `yarn check`, `yarn smoke` and `yarn e2e`, and walk through quickstart.md

---

## Dependencies & Execution Order

- T001 and T002 first (T001 ∥ T002).
- US1 (T003–T005) needs T001; US2 (T006) needs T002 and T003–T004; US3 (T007) needs T003.
- T008–T009 need US1–US3; T010 can run any time; T011 last.
- Amendment: T012 first, then T013–T015 (T015 ∥ T013–T014); T016 last.

### Parallel Opportunities

- T001 ∥ T002; T005 ∥ T003–T004 (CSS vs component); T010 ∥ anything.

## Implementation Strategy

US1 alone already gives the collapsed overview but no way to see items, so US1 and US2 ship
together as the MVP; US3 is mostly a check that ticks keep working on closed runs. The code, the
tests and both specs go into one commit (CLAUDE.md: the spec
changes in the same commit as the code).
