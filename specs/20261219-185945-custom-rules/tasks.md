# Tasks: Custom rules and the skill that finds them

**Input**: [spec.md](./spec.md), [plan.md](./plan.md), [research.md](./research.md),
[data-model.md](./data-model.md), [contracts/](./contracts/), [quickstart.md](./quickstart.md)

**Tests**: required by the constitution (fixture tests with negative cases for rules; smoke and e2e
for window changes).

## Format: `[ID] [P?] [Story] Description`

## Path Conventions

Core in `packages/core/src/`, app in `apps/desktop/src/`, CLI in `apps/cli/src/`, docs in `docs/`,
the skill in `.claude/skills/add-cleanup-rules/`.

## Phase 1: Setup (Shared Infrastructure)

- [X] T001 Ship the user-owned files: `packages/core/src/rules/custom/index.ts` (`CUSTOM_RULES: readonly CustomRule[] = []`, header saying the project never edits it) and `docs/custom-rules-evidence.md` (intro, section format, no sections)

## Phase 2: Foundational (Blocking Prerequisites)

- [X] T002 Add `origin?: 'custom'` to `Rule` and the `CustomRule` type (data-model.md CustomRule.list, Rule.origin) in `packages/core/src/rules/types.ts`
- [X] T003 Write the loader `loadCustomRules(defs, takenIds)` with the refusal checks of contracts/custom-rule.md (data-model.md CustomRule.id, CustomRule.action, CustomRule.risk, CustomRule.sources, CustomRule.evidence) and stand-in rules in `packages/core/src/rules/custom-rules.ts`
- [X] T004 [P] Loader tests: each refusal reason, stand-in reports "not checked", valid rule stamped custom, a file cannot claim another origin, in `packages/core/src/rules/custom-rules.test.ts`
- [X] T005 Split `RULES` into `GLOBAL_RULES` and loaded custom rules (after the global Needs review rules, before System), export them, in `packages/core/src/rules/index.ts` (the package's `index.ts` exports `loadCustomRules` and `CustomRule`)
- [X] T006 `Finding.origin` (data-model.md Finding.origin) copied from the rule in `packages/core/src/scanner.ts`

**Checkpoint**: custom rules load, are validated and produce findings marked custom.

## Phase 3: User Story 2 - Turn a finding into a custom rule (Priority: P1) 🎯 MVP

**Goal**: a custom rule written in the custom area shows in Needs review, marked Custom, never Safe or planned.

**Independent Test**: add a fixture custom rule; scan finds its folder in Needs review with origin custom; a refused one offers nothing; CLI plan has no custom item.

- [X] T007 [P] [US2] Evidence check per origin (global → `docs/rules-evidence.md`, custom → `docs/custom-rules-evidence.md`) "no refused custom rule", and no custom rule file with an absolute home path or user name literal (`/Users/<name>`) in `packages/core/src/rules/index.test.ts`
- [X] T008 [P] [US2] Fixture custom rule `custom/smoke-fixture` (`~/.mac-cleaner-custom-fixture` with a marker), loaded through `loadCustomRules`, in `apps/desktop/src/main/smoke/customRule.ts` (the core package has no testing export)
- [X] T009 [US2] Scanner test: custom finding carries origin; refused stand-in lands in notChecked, in `packages/core/src/scanner.test.ts`
- [X] T010 [US2] Plans never take custom findings (defensive filter + test) in `apps/cli/src/plan.ts` and `apps/cli/src/plan.test.ts`
- [X] T011 [US2] App main: add the fixture custom rule only with a checked fixture home in `apps/desktop/src/main/index.ts`; fixture folder in the smoke fixture home and a smoke check for the custom finding in `apps/desktop/src/main/smoke/pageChecks.ts` and `smoke/run.ts`

## Phase 4: User Story 1 - Learn what still takes space (Priority: P1)

**Goal**: the rebuilt skill reports uncovered space with verdicts, read-only.

**Independent Test**: follow steps 1–3 of the skill on a fake home; the report has size, owner, verdict, reason; nothing changes.

- [X] T012 [US1] Rewrite `.claude/skills/add-cleanup-rules/SKILL.md` for users (setup, read-only inventory and scan, coverage, "what takes space" report with verdicts, research, custom rule on yes, checks, commit on yes, rebuild and review in the app; agent-neutral; hard rules kept)
- [X] T013 [P] [US1] Reference file with detection patterns (and the rule to copy), traps and a checklist of common locations by family in `.claude/skills/add-cleanup-rules/references/patterns.md`
- [X] T014 [P] [US1] Mark custom findings in the coverage output in `.claude/skills/add-cleanup-rules/coverage.mjs`

## Phase 5: User Story 3 - Keep custom rules across updates (Priority: P2)

**Goal**: custom rules survive `git pull`; reviewed rules win overlaps.

**Independent Test**: overlap test drops the custom finding with a note; pull simulation merges without conflict.

- [X] T015 [US3] Drop custom findings overlapping global ones and add the "Left to …" note in `packages/core/src/scanner.ts`, test in `packages/core/src/scanner.test.ts`
- [X] T016 [US3] Run the pull simulation of quickstart.md step 5 on a scratch branch (not committed) and record the result in this file's Notes

## Phase 6: User Story 4 - See which rules are custom (Priority: P2)

**Goal**: Custom mark in app, CLI, docs.

**Independent Test**: fixture home with a custom and a global review item; only the custom one is marked everywhere.

- [X] T017 [P] [US4] `renderCustomRulesDoc` in `packages/core/src/rules/doc.ts`; `scripts/rules-doc.mjs` writes `docs/rules.md` (global only) and `docs/custom-rules.md`; doc test compares both in `packages/core/src/rules/doc.test.ts`; generate `docs/custom-rules.md`
- [X] T018 [P] [US4] `FindingView.custom`, `ScanView.customRules` (data-model.md Report additions) in `apps/desktop/src/shared/api/scan.ts` and `apps/desktop/src/main/scanService.ts`
- [X] T019 [US4] Custom chip in rows, group rows and details ("Written on this Mac; not reviewed by the Mac Cleaner project") in `apps/desktop/src/renderer/src/components/CustomChip.tsx`, `pages/FindingList.tsx`, `pages/FindingInspector.tsx` and `styles.css`
- [X] T020 [P] [US4] CLI: `customRules`, `totals.review.custom` and the text line (contracts/reports.md) in `apps/cli/src/summary.ts`, `apps/cli/src/commands/scan.ts`, `apps/cli/src/main.ts`, tests in `apps/cli/src/summary.test.ts`
- [X] T021 [US4] E2E: the fixture custom item shows the Custom chip and the details text in `apps/desktop/e2e/custom-rules.spec.ts` (fixture folder in `apps/desktop/e2e/fixtureHome.ts`)

## Phase 7: User Story 5 - Offer a custom rule to the project (Priority: P3)

- [X] T022 [US5] "From custom to global" and maintainers' path (no skill) in `docs/adding-rules.md`

## Phase 8: Polish & Cross-Cutting Concerns

- [X] T023 [P] README and CLAUDE.md point users to the one skill; CONTRIBUTING and `docs/architecture.md` mention custom rules; `docs/cli.md` documents the new fields
- [X] T024 Spec status, research notes; `yarn check`, `yarn smoke`, `yarn e2e`; merge `main`

## Dependencies & Execution Order

### Phase Dependencies

Setup → Foundational → US2 (MVP: the mechanism) → US1 (skill, needs the mechanism to describe) →
US3, US4, US5 → Polish.

### User Story Dependencies

US1's skill text names the custom area and the checks from US2; US4's app and CLI marks need T006.
US3 needs T005/T006.

### Within Each User Story

Tests next to the code they cover, in the same commit.

### Parallel Opportunities

T004, T007, T008 after T003; T013, T014 with T012; T017, T018, T020 together.

## Parallel Example: User Story 4

T017 (docs), T018 (app view) and T020 (CLI) touch different files and can run together.

## Implementation Strategy

### MVP First

Phases 1–3: the loader, origin and refusals, with tests; the skill and the marks follow.

### Incremental Delivery

Commit after each phase with `yarn check` green.

### Parallel Team Strategy

One session; no parallel writers (a parallel cleanup restructures `rules/`; merge `main` before finishing).

## Notes

- Pull simulation result (T016, 2026-12-19): in a throwaway local clone, a branch with one custom
  rule (rule file, `CUSTOM_RULES`, evidence section, custom doc) merged an upstream change to
  `rules/index.ts`, `RULES_VERSION`, `docs/rules-evidence.md` and `docs/rules.md` with no conflict;
  after `yarn rules-doc` (needed because the simulation wrote `docs/custom-rules.md` by hand)
  `docs/rules.md` stayed unchanged and the 202 rule tests passed.

## Phase 9: Convergence

- [X] T025 Align data-model.md (Report additions: `ScanReportView.customRuleCount`, always present; loaded custom rules: `RefusedCustomRule.position`) and contracts/reports.md (app row) with the names the code uses per data-model.md (partial)
