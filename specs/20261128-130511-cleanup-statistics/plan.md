# Implementation Plan: Cleanup statistics

**Branch**: none (built before Spec Kit) | **Date**: 2026-12-16 | **Spec**: [spec.md](./spec.md)

**Note**: written after the fact. Built 2026-11-28 with milestone 2; extended on 2026-12-04
(purge reasons, "Deleted", snapshot note, measured free space). Decisions in
[research.md](./research.md).

## Summary

One pure function in core (`buildCleanupStats`) combines the quarantine manifests and the action
log text into stage totals, a 12-month series and breakdowns by how, list and category;
`readCleanupStats` reads both from the home folder and the Time Machine local snapshot dates.
The app's main process turns the result into a path-free view for a band on History and a line on
the Overview; the CLI prints it as text or as the `mac-cleaner.stats` JSON.

## Technical Context

**Language/Version**: TypeScript 6.0 (`strict`, ESM) on Node 24

**Primary Dependencies**: none beyond Node `fs/promises`; `/usr/bin/tmutil listlocalsnapshotdates /`
through the system probe (fixed path, no admin rights, 10 s timeout)

**Storage**: none of its own; reads the guarded-removal manifests and `actions.jsonl`
([guarded-removal data model](../20261127-160314-guarded-removal/data-model.md))

**Testing**: Vitest (`packages/core/src/stats/stats.test.ts`, the CLI's `core-removal.test.ts`), `yarn
smoke` (step 5), `yarn e2e` (`history.spec.ts`)

**Target Platform**: macOS

**Project Type**: desktop app with a shared core library and a CLI

**Performance Goals**: a 100,000-event log (26 MB) in about 0.1 s (measured 2026-12-04)

**Constraints**: read only; no paths in the result; no data leaves the Mac; no log rotation

**Scale/Scope**: decades of use at a few dozen log lines a week

## Constitution Check

*GATE: checked against constitution 1.0.0 after the fact.*

| Principle | How the built design meets it | Result |
|---|---|---|
| I. Scanning only reads | The statistics only read the records and the log; they change nothing | PASS |
| V. Explain every item | Honest numbers: "Deleted", not "freed"; Trash and held kept apart; snapshot upper bound and measured free space labelled approximate; damaged lines counted | PASS |
| VI. Real home is never a test subject | Tests build statistics from fixtures and fake homes; the app on a fake home asks no snapshot dates | PASS |
| VII. Open, local | Computed on the Mac; no telemetry; the window view is built field by field without paths | PASS |

Principles II, III and IV do not apply: nothing is offered or removed here.

## Project Structure

### Documentation (this feature)

```text
specs/20261128-130511-cleanup-statistics/
├── spec.md
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
└── checklists/requirements.md
```

No `contracts/`: the CLI format is [docs/cli.md](../../docs/cli.md) (`stats --json`,
`mac-cleaner.stats` version 1), and the window gets the same fields through `stats()` in the
preload API (`CleanupStatsView` in `apps/desktop/src/shared/api.ts`).

### Source Code (repository root)

```text
packages/core/src/stats/stats.ts      # buildCleanupStats (pure), readCleanupStats, categoryTitle
packages/core/src/stats/stats.test.ts
packages/core/src/system/probe.ts     # localSnapshotDates
packages/core/src/system/parse.ts     # parseSnapshotDates (oldest first)
packages/core/src/removal/journal.ts  # PurgeReason
packages/core/src/removal/log.ts      # log fields freeBefore/freeAfter (written by removal)
apps/desktop/src/main/statsService.ts # cleanupStatsView: path-free view, isolated on a fake home
apps/desktop/src/main/ipc/history.ts  # IPC stats
apps/desktop/src/renderer/src/components/StatsBand.tsx  # StatsBand (History), StatsLine (Overview), month chart
apps/desktop/src/renderer/src/pages/HistoryPage.tsx     # shows the band
apps/desktop/src/renderer/src/pages/Overview.tsx        # shows the line
apps/cli/src/commands/stats.ts        # stats command, formatStats
```

**Structure Decision**: the computation is pure and in core, so the app and the CLI show the same
numbers and tests need no disk; reading files and the snapshot probe are thin wrappers.

## Notes on the built behaviour

- `byList` may also hold `system` (`stats/stats.ts`, `listOrder`); System items cannot be removed, so it
  does not occur today.
- An app's `brew uninstall` line carries no free space, so it never counts in `measured` (see the
  guarded-removal plan).
