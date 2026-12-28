# Tasks: Cleanup commands for Docker and Ollama

**Input**: Design documents from `specs/20261228-145953-cleanup-commands/`. No setup phase: nothing new
to install. Tests are included, as the constitution asks for every rule.

## Phase 1: Foundational

- [X] T001 Add `CleanupOption`, `Rule.cleanup`, `Candidate.cleanup` and `cleanupNote` to `packages/core/src/rules/types.ts` as in data-model.md (`CleanupOption.effect`, `CleanupOption.asksFirst`, `CleanupOption.frees`)
- [X] T002 Carry them to `Finding` and check `CleanupOption.template` and `CleanupOption.id` against data-model.md in `packages/core/src/scanner.ts`, with tests in `packages/core/src/scanner-cleanup.test.ts`
- [X] T003 [P] Refuse `cleanup` in a custom rule in `packages/core/src/rules/custom-rules.ts`, with a test
- [X] T004 [P] List every option in `packages/core/src/rules/doc.ts`, with a test in `doc.test.ts`

## Phase 2: User Story 1 - Choose how to clean Docker (P1)

**Goal**: every Docker option on "Docker's disk space". **Test**: `docker-disk.test.ts` in each Docker state.

- [X] T005 [US1] Create `packages/core/src/rules/shared/docker-cleanup.ts` with the options of FR-004 and FR-006, and its test
- [X] T006 [US1] Name the engine apart from its answer in `packages/core/src/rules/shared/docker-df.ts` (FR-009)
- [X] T007 [US1] Show the options and the note in `packages/core/src/rules/review/docker-disk.ts`, also with a socket link whose target is missing, with tests (FR-008, FR-009)

## Phase 3: User Story 2 - Volumes (P1)

**Goal**: one volume first, all unused last. **Test**: `review-rules.test.ts`.

- [X] T008 [US2] Give the containers, images and volumes rules their own group through `packages/core/src/rules/shared/docker-report.ts`, with tests of order and warnings (FR-005, FR-007)

## Phase 4: User Story 3 - One Ollama model (P1)

**Goal**: a ready command per model. **Test**: `ollama-store.test.ts` and `review-rules.test.ts`.

- [X] T009 [US3] Create `packages/core/src/rules/shared/ollama-store.ts` (names, sizes, safe reading; research 4 and 5), with tests for links, bad names, shared files, unreadable and nested index files
- [X] T010 [US3] Use it in `packages/core/src/rules/review/ollama-models.ts` (FR-011 to FR-015)

## Phase 5: The window (stories 1 to 3)

- [X] T011 [US1] Add the views and the option ID to copying in `apps/desktop/src/shared/api.ts`, `shared/api/scan.ts`, `preload/index.ts`, `main/ipc/scan.ts`, `main/scanService.ts`, with tests (FR-016)
- [X] T012 [US1] Create `apps/desktop/src/renderer/src/components/CleanupOptions.tsx`; use it in `pages/FindingInspector.tsx`; row texts in `model/findings.ts` and `pages/FindingList.tsx` (FR-017)
- [X] T013 [US3] Write `apps/desktop/e2e/cleanup-commands.spec.ts`

## Phase 6: User Story 4 - Command line (P3)

- [X] T014 [US4] Print the options in `apps/cli/src/commands/scan.ts`, with a test that the summary gains no names (FR-018)

## Phase 7: Polish

- [X] T015 [P] Docs: `docs/rules-evidence.md` (25, 26, 40), `docs/adding-rules.md`, `docs/cli.md`, `docs/architecture.md`, `.claude/skills/clean-my-mac/SKILL.md`, pointers in the amended specs; bump the rule versions and `RULES_VERSION`; `yarn rules-doc`
- [X] T016 `yarn check`, `yarn smoke`, `yarn e2e`; a read-only scan on a real Mac
- [X] T017 Mark the spec Implemented

## Dependencies and order

T001 and T002 first. T005 to T008 in order; T009 and T010 beside them. T011 before T012 and T013. T014
after T002. T003 and T004 can run beside anything after T001. The smallest useful part is Phases 1, 2
and 5.
