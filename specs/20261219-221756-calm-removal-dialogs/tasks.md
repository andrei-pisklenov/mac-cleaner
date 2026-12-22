---

description: "Task list for calmer removal confirmation dialogs"
---

# Tasks: Calmer removal confirmation dialogs

**Input**: Design documents from `/specs/20261219-221756-calm-removal-dialogs/`

**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/review-confirmation.md

**Tests**: unit tests for the new pure helper (`model/warningGroups.ts`); the constitution asks for
`yarn e2e` and a test in `apps/desktop/e2e/` for window changes, so the affected e2e specs are
updated and extended.

**Organization**: grouped by user story. All paths are from the repository root.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies)
- **[Story]**: Which user story this task belongs to (US1 to US4)

---

## Phase 1: Foundational

- [X] T001 Add `warningGroups(entries)` and `shortWarning(text)` to apps/desktop/src/renderer/src/model/warningGroups.ts (data-model.md: WarningGroup, WarningRow, ExtraWarning; research.md 1 and 2)
- [X] T002 [P] Unit tests in apps/desktop/src/renderer/src/model/warningGroups.test.ts: same main warning groups, order by largest row, no warnings stands alone, a project row's main warning is the first that applies to every folder, extra warnings shortened and attributed, an item whose other warnings differ still joins its group

**Checkpoint**: the grouping is tested without the window.

---

## Phase 2: User Story 1 + 2 - Read each warning once, details on demand (Priority: P1) 🎯 MVP

- [X] T003 [US1] Rebuild the acknowledge step of apps/desktop/src/renderer/src/dialogs/RemovalDialog.tsx: one `.warn-group` card per group with its main warning in full and a group `MasterCheckbox` for two or more rows; "Tick all" above the groups for more than one row; the footer count as before
- [X] T004 [US2] In the same step, each row as a tick (`I understand: <title>`) beside a `details.ack-row` whose summary holds the title (truncated, full name as tooltip), a project's folder count, the size and a chevron; `.ack-extra` short lines under the summary, visible while closed; the opened part holds the path, a project's folders with sizes and the full text of shortened warnings
- [X] T005 [P] [US1] Styles in apps/desktop/src/renderer/src/styles.css: `.warn-group`, `.warn-group-text`, `.ack-row`, `.ack-extra`, the chevron turn, truncation; light and dark
- [X] T006 [US1] apps/desktop/e2e/review-dialog.spec.ts: two groups for three items (the installer alone, the two node_modules rows under one warning), the group tick ticks both rows, rows start closed and open to show the path; tick names in apps/desktop/e2e/review-refresh.spec.ts, quarantine.spec.ts and custom-rules.spec.ts

---

## Phase 3: User Story 3 - Shorter notes on both steps (Priority: P2)

- [X] T007 [US3] Shorter `TrashWarning` (two sentences, both facts), step 1 subtitle with size and folders only, step 2 note in one sentence, in apps/desktop/src/renderer/src/dialogs/RemovalDialog.tsx
- [X] T008 [US3] apps/desktop/e2e/review-trash.spec.ts: new heading and tick name, both facts on both steps

---

## Phase 4: User Story 4 - A tidier Remove app dialog (Priority: P2)

- [X] T009 [US4] apps/desktop/src/renderer/src/dialogs/RemoveAppDialog.tsx: the app line's way back as a short detail, data folder paths truncated on one line with the full path as tooltip, the weak and shared folders as one `<details>` line (`data-testid="shared-stays"` on it), the warning shorter with the extensions line kept
- [X] T010 [US4] apps/desktop/e2e/app-removal.spec.ts: the stays line opens to name the shared folder

---

## Phase 5: Polish

- [X] T011 [P] Point User Stories 3 and 7 of specs/20261127-160314-guarded-removal/spec.md to this spec; list it in the Features table of docs/architecture.md
- [X] T012 `yarn check`, `yarn smoke`, `yarn e2e`; screenshots of step 1 (light and dark) on a fake home
