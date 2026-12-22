---

description: "Open items of the read-only scanner"
---

# Tasks: Read-only scanner

**Input**: Design documents from `/specs/20261127-111504-read-only-scanner/`

**Prerequisites**: plan.md, spec.md, research.md

**Note**: the scanner was built before Spec Kit (2026-11-27 to 2026-12-04). The built work is not
listed here; this file lists only what is still open or not verified.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies)
- **[Story]**: Which user story this task belongs to (e.g., US1, US2, US3)

## Not verified yet

- [ ] T001 [US6] Scan in the packaged app on a home with Full Disk Access and check that the
  measuring utility processes read `~/Library` as the main process does (compare their answers
  with the main-process re-measure); if they do not, results stay the same through the re-measure,
  only slower. Code in `apps/desktop/src/main/measureProcess.ts` and
  `packages/core/src/measure/pool.ts`

## Open

- [ ] T002 [US6] One walk loop for the measuring walk and the Large folders walk instead of two
  hand-tuned copies, only if a benchmark on a large tree (as in `packages/core/src/measure/measure.test.ts`)
  shows no slowdown. Code in `packages/core/src/measure/measure.ts` and `packages/core/src/measure/tree.ts`
