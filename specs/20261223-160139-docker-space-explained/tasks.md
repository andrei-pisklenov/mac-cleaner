# Tasks: Docker's space, explained

**Input**: Design documents from `specs/20261223-160139-docker-space-explained/`

## Phase 1: Foundational

- [X] T001 Create `packages/core/src/docker-desktop.ts`: bundle ID, folder, socket, what the folder holds
- [X] T002 Add `countedElsewhere` to `packages/core/src/rules/types.ts` and `packages/core/src/scanner.ts`
- [X] T003 Pass it on in `apps/desktop/src/shared/api/scan.ts` and `apps/desktop/src/main/scanService.ts` (with the hidden totals), with tests in `scanService.test.ts`

## Phase 2: User Story 1 - Docker closed (P1)

- [X] T004 [US1] Write `packages/core/src/rules/review/docker-disk.test.ts`: closed, not installed, a link, no folder, another engine, running, a missing kind (FR-001 to FR-005, FR-007)
- [X] T005 [US1] Create `packages/core/src/rules/review/docker-disk.ts`; export the shared answer and name the next step in `packages/core/src/rules/shared/docker-df.ts`; register it and bump `RULES_VERSION` in `packages/core/src/rules/index.ts`
- [X] T006 [US1] Skip it in every sum: `apps/cli/src/findings.ts`, `apps/desktop/src/renderer/src/model/{findings,overview,sections}.ts`, `components/Sidebar.tsx`, `pages/FindingList.tsx`, with tests (FR-006)

## Phase 3: User Story 2 - Remove Docker (P1)

- [X] T007 [US2] Add `holds` and the label in `packages/core/src/apps/inventory.ts` and the views, with a test in `inventory.test.ts` (FR-008, FR-010)
- [X] T008 [US2] Start such folders unticked and warn while ticked in `apps/desktop/src/renderer/src/dialogs/RemoveAppDialog.tsx`; show the text in `pages/AppsList.tsx`
- [X] T009 [US2] Put the warning on Docker's leftover in `packages/core/src/rules/review/app-leftovers.ts`, with a test (FR-009)

## Phase 4: User Story 3 - Docker running (P2)

- [X] T010 [US3] The breakdown in `docker-disk.ts` for Docker Desktop's own engine only (FR-003, FR-004)

## Phase 5: Polish

- [X] T011 `apps/desktop/e2e/docker-space.spec.ts`: item, totals, Large folders link, unticked folder, warning, removal leaves the folder
- [X] T012 [P] Docs: `docs/rules-evidence.md` sections 24, 25 and 40, `yarn rules-doc`, `docs/cli.md`, `docs/architecture.md`, pointers in the amended specs
- [X] T013 `yarn check`, `yarn smoke`, `yarn e2e`; a read-only scan on a real Mac
- [X] T014 Mark the spec Implemented and commit

## Dependencies

T001-T003 before the stories; T004 before T005; US2 needs only T001; T010 after T005.

## Results (2026-12-23)

- Screenshots of the e2e run showed one total still counting the disk (the list's footer); fixed and
  covered by the e2e spec.
- `yarn check`, `yarn smoke` and `yarn e2e` passed. A read-only run of the rule on a real Mac with
  Docker open showed the same figures as `docker system df`; with Docker closed it is covered by
  fixtures only.
- Converge: no remaining work.
