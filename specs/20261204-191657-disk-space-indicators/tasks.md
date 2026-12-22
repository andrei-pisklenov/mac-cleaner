# Tasks: Disk space indicators

**Input**: Design documents from `specs/20261204-191657-disk-space-indicators/`

**Prerequisites**: plan.md, spec.md, research.md, data-model.md

**Note**: the feature was built before Spec Kit (2026-11-27 to 2026-12-04) and that work is not
listed here. This file lists only what was open: one gap the plan's Constitution Check found, and
the amendment of 2026-12-19 (spec "Amendment").

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies)
- **[Story]**: Which user story this task belongs to

## Phase 1: Constitution gap

**Purpose**: the constitution's Technology and Security Constraints require system commands to run
"with a minimal environment"; the available-space read does not.

- [x] T001 [US2] Pass a minimal environment to `osascript` in `runProgram` in
  `apps/desktop/src/main/diskSpace.ts` (today `execFile` gets no `env` and inherits the app's), in
  the way the core system probe does in `packages/core/src/system/probe.ts`, and extend the osascript
  test in `apps/desktop/src/main/diskSpace.test.ts` to check it

## Phase 2: Amendment 2026-12-19, lead with the number System Settings shows

**Purpose**: with purgeable space the disk block leads with "N available of M" and splits it below
as "X free · Y purgeable" (spec FR-001, FR-002, FR-004, SC-006).

- [x] T002 [US2] Add `diskLines(disk)` to `apps/desktop/src/renderer/src/model/disk.ts`: one line
  "N free of M" with the free tooltip when `purgeableBytes` is 0; otherwise "N available of M" with
  the available tooltip and "X free · Y purgeable" with a tooltip on free, purgeable and local
  snapshots (FR-004)
- [x] T003 [P] [US2] Unit tests in `apps/desktop/src/renderer/src/model/disk.test.ts`: one line when
  the available space is unknown or less than 1 GB above free, two lines at 1 GB and above, the
  numbers on each line, and what each tooltip says
- [x] T004 [US2] `apps/desktop/src/renderer/src/components/Sidebar.tsx` renders `diskLines`
  (`data-testid` `disk-space` for the first line, `disk-detail` for the second); the smoke page
  check in `apps/desktop/src/main/smoke/pageChecks.ts` reads `disk-space`
- [x] T005 [P] [US1] End-to-end test in `apps/desktop/e2e/`: on the fake home the sidebar shows
  "N free of M" with its tooltip and no second line (a fake home never reads the available space,
  so the two-line form is covered by the unit tests of T003)
- [x] T006 Update `quickstart.md`; `yarn check`, `yarn smoke` and `yarn e2e` pass

## Phase 3: Amendment 2 2026-12-19, the Time Machine snapshot hint

**Purpose**: under the purgeable line, "N Time Machine snapshots since <day>" (spec FR-014, User
Story 2 scenarios 4 and 5).

- [x] T007 [US2] `DiskSpace.localSnapshots` in `apps/desktop/src/shared/api/app.ts`;
  `diskSpaceReader` in `apps/desktop/src/main/diskSpace.ts` takes the snapshot dates reader, waits
  at most 2 s and adds `{ count, oldest }` only with `availableBytes`; `apps/desktop/src/main/index.ts`
  passes `createMacSystemProbe(home).localSnapshotDates` on the real home only
- [x] T008 [P] [US2] Tests in `apps/desktop/src/main/diskSpace.test.ts`: count and oldest, left out
  without available space, for none, a failed and a hanging list
- [x] T009 [US2] `snapshotLine` and `diskLines` in `apps/desktop/src/renderer/src/model/disk.ts`, the
  `disk-snapshots` line in `components/Sidebar.tsx` and `.disk-hint` in `styles.css`; tests in
  `model/disk.test.ts` (text, singular, tooltip, no hint without a purgeable line)
- [x] T010 [P] [US2] `apps/desktop/e2e/sidebar-disk.spec.ts`: no snapshot hint on the fake home
- [x] T011 Update research (decision 8), plan, data model and quickstart; `yarn check`, `yarn smoke`
  and `yarn e2e` pass

## Dependencies

- None for T001. `yarn check` and `yarn smoke` afterwards (constitution, Development Workflow).
- T002 before T003 and T004; T005 after T004.
- T007 before T008 and T009; T010 after T009.
