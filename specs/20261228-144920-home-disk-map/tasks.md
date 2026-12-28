# Tasks: Home, one map of the disk

**Input**: [plan.md](./plan.md), [spec.md](./spec.md), [research.md](./research.md),
[data-model.md](./data-model.md), [contracts/](./contracts/)

**Tests**: asked for by the project (constitution, Principle VI): fake homes only.

**Organization**: one phase per pull request step. Phases 1 to 3 are the first pull request (story 1).
Later phases are coarser and get detailed when their turn comes.

## Phase 1: Setup

- [x] T001 Compare the project walk and measuring speed before the change, on a fake tree, and note it in research.md

## Phase 2: Foundational (every later story reads through this)

- [x] T002 Write limited reads (clock per running read, 5 s notice, 20 s limit, skip list, 60 s budget, too many held threads) in packages/core/src/reads.ts
- [x] T003 [P] Test them with reads that never answer in packages/core/src/reads.test.ts
- [x] T004 Read through reads.ts in packages/core/src/rules/, apps/, trash.ts, candidate-path.ts, realpath.ts and system/probe.ts
- [x] T005 Forbid direct `node:fs` reads in scan code in eslint.config.js
- [x] T006 Use limited reads in packages/core/src/measure/measure.ts and tree.ts

## Phase 3: User Story 1 - A scan never hangs on one folder (P1), first pull request

**Goal**: a folder that does not answer is skipped, named and never offered; Stop works at once.

**Independent test**: the "Story 1" part of [quickstart.md](./quickstart.md).

- [x] T007 [US1] Report a rule that met a blocked folder as not checked, also through values remembered per scan, in packages/core/src/scanner.ts and rules/helpers.ts
- [x] T008 [US1] Leave out only the project that met a blocked folder in packages/core/src/rules/review/stale-node-modules.ts and project-artifacts.ts
- [x] T009 [US1] End a measuring process that met a blocked folder and drop its item in packages/core/src/measure/pool.ts, protocol.ts and worker.ts
- [x] T010 [US1] Hand the project walk over as text in packages/core/src/rules/shared/projects/walk.ts
- [x] T011 [US1] Write the scan process: jobs, messages, both sides, in packages/core/src/scan-process/
- [x] T012 [US1] Fork it for the command line in packages/core/src/scan-process/fork.ts and worker.ts; use it in apps/cli/src/
- [x] T013 [US1] Start it as a utility process in apps/desktop/src/main/scanProcess.ts and scanWorker.ts (entry in electron.vite.config.ts)
- [x] T014 [US1] Run scans and Large folders in it, with Stop, in apps/desktop/src/main/scanService.ts and largeFoldersService.ts
- [x] T015 [US1] Look for items again in it before a removal in packages/core/src/removal/find-again.ts, guard.ts, apps.ts and apps/desktop/src/main/removalService.ts
- [x] T016 [US1] Show the folder waited for and the skipped folders in apps/desktop/src/shared/api/ and renderer/src/
- [x] T017 [US1] Test with real blocked reads: scan, Stop, next scan, removal, in packages/core/src/scan-process/scan-process.test.ts
- [x] T018 [US1] Update the scanner, Large folders and guarded removal specs, docs/architecture.md and this folder's documents
- [x] T019 [US1] Run `yarn check`, `yarn smoke` and `yarn e2e`

**Checkpoint**: first pull request.

## Phase 4: User Story 2 - See what fills the disk (P1), second pull request

- [ ] T020 [US2] Decide each path's group in packages/core/src/disk-map/groups.ts (data-model.md `MapGroup.id`)
- [ ] T021 [US2] Walk the disk in pieces, deny-list checked fully outside the home folder, in packages/core/src/disk-map/walk.ts
- [ ] T022 [US2] Test groups, hard links, worktrees, `/Library/Keychains` and `/private/var/db` in packages/core/src/disk-map/disk-map.test.ts
- [ ] T023 [US2] Run the map after a scan in packages/core/src/scan-process/ and apps/desktop/src/main/scanService.ts
- [ ] T024 [US2] Show the used space, the bar and the rows in apps/desktop/src/renderer/src/pages/Home.tsx and model/homeView.ts

## Phase 5: User Story 3 - See how much of it could go (P1)

- [ ] T025 [US3] Count each byte once as claims (data-model.md `Claim`) in packages/core/src/disk-map/claims.ts, with tests
- [ ] T026 [US3] Show the headline, the four cards and the filter in apps/desktop/src/renderer/src/pages/Home.tsx
- [ ] T027 [US3] Leave report-only items out of the sidebar's sizes in apps/desktop/src/renderer/src/components/Sidebar.tsx

## Phase 6: User Story 4 - Know what to do about a group (P2)

- [ ] T028 [US4] Write each group's advice and links in apps/desktop/src/renderer/src/model/groupAdvice.ts and the opened row in pages/Home.tsx

## Phase 7: User Story 5 - Something useful at once (P2)

- [ ] T029 [US5] Keep the map in apps/desktop/src/main/diskMapStore.ts (data-model.md `MapGroup.parts` and `DiskMap.usedBytes`), adjusted after removals and restores

## Phase 8: Polish

- [ ] T030 Add apps/desktop/e2e/home.spec.ts and update smoke, screenshots, README.md, docs/architecture.md and the findings report and app inventory specs
- [ ] T031 After the user's yes: measure once on a real Mac, read only, and note the numbers in research.md

## Dependencies

- Phase 2 before all stories; T007 to T011 before T012 to T017.
- Story 2 before stories 3 to 5; story 4 needs story 3; story 5 needs only story 2.
- Parallel: T003 with T004; T012 with T013 after T011; T020 with T025.

## Implementation strategy

Story 1 alone is the smallest useful delivery: it fixes the stuck scan. Then the map (2 and 3), then
advice and the kept map (4 and 5).
