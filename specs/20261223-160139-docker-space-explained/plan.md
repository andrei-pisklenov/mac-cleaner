# Implementation Plan: Docker's space, explained

**Branch**: none (built on `main`) | **Date**: 2026-12-23 | **Spec**: [spec.md](./spec.md)

## Summary

A new report-only rule, `docker/disk`, offers Docker Desktop's data folder as a path (so the scanner
measures it like any other and Large folders links to it) and adds Docker's own breakdown when the
engine that answers is Docker Desktop's. A new optional mark, `countedElsewhere`, keeps its size out
of every total. App data folders get an optional `holds` text; a folder that has one starts unticked
in Remove app and shows a warning while ticked. One core file holds Docker Desktop's bundle ID, folder
and that text, used by the rule, the app inventory and the leftovers rule.

## Technical Context

**Language/Version**: TypeScript (strict, ESM) on Node 24
**Primary Dependencies**: none new
**Storage**: none
**Testing**: Vitest (rule, inventory, leftovers, view mapping, totals, CLI summary); Playwright e2e on a
fake home with a Docker app and its container folder
**Target Platform**: macOS (desktop app and command line)
**Project Type**: desktop app with a core library and a CLI
**Constraints**: no change in `packages/core/src/removal/`; no new Docker command; only the existing
`docker system df` answer is read
**Scale/Scope**: one new rule, one shared core file, two optional fields, their views, docs

## Constitution Check

| Principle | How the design meets it | Result |
|---|---|---|
| I. Scanning only reads | Measures one folder by metadata and reuses `docker system df`. | PASS |
| II. Safe is an allowlist | Needs review, report only; evidence section 40, tests with negative cases, `RULES_VERSION` bumped. | PASS |
| III. Protected data never offered | Nothing new is offered; the item warns against deleting the file. | PASS |
| IV. Removal guarded and reversible | No removal path added; Remove app starts with less ticked. | PASS |
| V. Explain every item | Real size, contents, what is lost, how space returns; unknown parts say so. | PASS |
| VI. Real home never a test subject | Fake homes and a fake probe only. | PASS |
| VII. Open, local | No channel added; two fields in existing views. | PASS |

Post-design re-check: PASS.

## Project Structure

```text
packages/core/src/
├── docker-desktop.ts                    # new: bundle ID, folder, what it holds
├── rules/review/docker-disk.ts (+ test) # new rule
├── rules/shared/docker-df.ts            # exports the shared answer; next step in the reason
├── rules/review/app-leftovers.ts        # the warning on Docker's leftover
├── rules/types.ts, scanner.ts           # countedElsewhere
└── apps/inventory.ts                    # label and holds
apps/cli/src/findings.ts                 # sumBytes leaves countedElsewhere out
apps/desktop/src/
├── shared/api/scan.ts, main/scanService.ts
└── renderer/src/ model/{apps,findings,overview,sections}.ts, components/Sidebar.tsx,
    pages/AppsList.tsx, dialogs/RemoveAppDialog.tsx
apps/desktop/e2e/docker-space.spec.ts    # new
docs/                                    # evidence 40, rules.md, cli.md, architecture.md
```

## Complexity Tracking

None.
