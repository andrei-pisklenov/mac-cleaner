# Implementation Plan: Custom rules and the skill that finds them

**Branch**: none (a work branch, merged) | **Date**: 2026-12-19 | **Spec**: [spec.md](./spec.md)

## Summary

Users add rules for their own Mac as code in `packages/core/src/rules/custom/`, through the rebuilt
`add-cleanup-rules` skill. A loader outside that folder validates each custom rule (Needs review,
no deleting command, ID under `custom/`, unique, evidence in `docs/custom-rules-evidence.md`), stamps
`origin: 'custom'` on it and turns a broken one into a stand-in rule that offers nothing and reports
why. `RULES` adds the custom rules after the global Needs review rules. Findings carry the origin;
the app shows a Custom chip, the CLI summary counts custom items, and `yarn rules-doc` writes them
to `docs/custom-rules.md`. A custom finding that overlaps a global finding is dropped with a note.
Custom rules touch only files the project ships once and never edits, so `git pull` does not
conflict. The skill is rewritten for people who cloned the repo: read-only inventory, "what takes
space and can it go" report, then custom rules on the user's yes, with the 2026-12-19 research's
detection patterns and traps as a reference file.

## Technical Context

**Language/Version**: TypeScript (strict, ESM) on Node 24, Electron (desktop)

**Primary Dependencies**: none new; Vitest, ESLint, Playwright `_electron` (existing)

**Storage**: none new; scan reports and journals gain an optional `origin` per finding

**Testing**: Vitest unit tests (loader, scanner overlap, docs, CLI summary/plan), `yarn smoke`,
one `yarn e2e` spec for the Custom chip on a fixture home

**Target Platform**: macOS (Apple silicon and Intel), the desktop app and the CLI

**Project Type**: desktop app + CLI + core library (Yarn workspaces)

**Performance Goals**: no measurable change in scan time; the overlap check is linear in findings

**Constraints**: no file the project edits may change when a custom rule is added; no native
modules; custom items never Safe, never in CLI plans; the skill only reads the Mac

**Scale/Scope**: a handful of custom rules per Mac; 0 shipped

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Principle | Check | Result |
|---|---|---|
| I. Scanning only reads | Custom rules run through the same scanner, roots and path checks; the skill's inventory uses `ls`, `du`, `plutil`, `mdls` and the read-only scan | Pass |
| II. Safe is an allowlist (1.1.0) | Custom rules are Needs review only; the loader refuses anything else; evidence, tests and generic code required; own evidence file and generated doc | Pass (amended 2026-12-19 for this feature) |
| III. Protected data never offered | Deny-list and roots checks apply unchanged; the skill's traps list names credentials and settings next to caches and requires narrowing | Pass |
| IV. Removal guarded | Custom items go through the Needs review dialog, the guard, quarantine and the log; no `command` action allowed; never in CLI plans | Pass |
| V. Explain every item | Custom chip and "written on this Mac, not reviewed by the project" in row and details; risk text required | Pass |
| VI. Real home never a test subject | Loader and overlap tests use fixture rules; smoke and e2e use a fixture custom rule only with a checked fixture home | Pass |
| VII. Open, local, built from source | Rules stay TypeScript in the clone; nothing downloaded or loaded from data files | Pass |

Re-check after Phase 1: still passes; the only new runtime code path in the app is the fixture
custom rule, enabled only with a checked fixture home (smoke and e2e), the same gate as the fixture
Trash.

## Project Structure

### Documentation (this feature)

```text
specs/20261219-185945-custom-rules/
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/
│   ├── custom-rule.md        # what a custom rule file must export and what the loader refuses
│   └── reports.md            # origin/customRules fields in the app view, CLI summary and JSON
└── tasks.md
```

### Source Code (repository root)

```text
packages/core/src/
├── rules/
│   ├── custom/
│   │   └── index.ts              # CUSTOM_RULES: [] (shipped once, never edited by the project)
│   ├── custom-rules.ts           # loader: validate, stamp origin, refused stand-ins
│   ├── custom-rules.test.ts
│   ├── doc.ts                    # + renderCustomRulesDoc
│   ├── index.ts                  # GLOBAL_RULES, CUSTOM (loaded), RULES = global + custom
│   ├── index.test.ts             # evidence file per origin, no refused custom rule
│   ├── sources.ts                # CUSTOM_EVIDENCE
│   └── types.ts                  # Rule.origin, CustomRule
├── scanner.ts                    # Finding.origin
├── custom-overlaps.ts            # drop custom findings overlapping global ones
├── stats/stats.ts                # the "Custom rules" category title
└── index.ts                      # exports loadCustomRules and CustomRule (for the fixture custom rule)
apps/desktop/src/
├── shared/api/scan.ts            # FindingView.custom, ScanReportView.customRuleCount
├── main/scanService.ts           # map origin; customRules count
├── main/index.ts                 # fixture custom rule only with a checked fixture home
├── main/smoke/customRule.ts      # the fixture custom rule for smoke and e2e
├── main/smoke/pageChecks.ts, run.ts  # smoke checks the fixture custom finding
├── renderer/src/components/CustomChip.tsx  # Custom chip and the details' Origin line
├── renderer/src/pages/FindingList.tsx, FindingInspector.tsx  # chip in rows, Origin in details
└── renderer/src/styles.css
apps/desktop/e2e/custom-rules.spec.ts, fixtureHome.ts  # the fixture custom rule's folder
apps/cli/src/summary.ts, commands/scan.ts, plan.ts   # custom counts; plans never take custom items
scripts/rules-doc.mjs             # writes docs/rules.md (global) and docs/custom-rules.md
docs/custom-rules-evidence.md, docs/custom-rules.md (generated), docs/adding-rules.md,
docs/cli.md, docs/architecture.md, README.md, CLAUDE.md, CONTRIBUTING.md
.claude/skills/add-cleanup-rules/  # SKILL.md rewritten; references/patterns.md; coverage.mjs marks custom
```

**Structure Decision**: the existing workspaces; the only new folder is `rules/custom/`, owned by
the user after it ships.

## Complexity Tracking

| Violation | Why Needed | Simpler Alternative Rejected Because |
|-----------|------------|-------------------------------------|
| A fixture custom rule wired into the app's main process (fixture home only) | Smoke and e2e must show a custom item without shipping one | Unit tests alone cannot show the chip in the real window; an env switch without the fixture-home check could reach real users |
