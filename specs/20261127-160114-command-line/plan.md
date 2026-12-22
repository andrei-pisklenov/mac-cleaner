# Implementation Plan: Command line

**Branch**: none (built before Spec Kit) | **Date**: 2026-12-16
(retroactive) | **Spec**: [spec.md](./spec.md)

## Summary

`apps/cli` runs the same core as the app (`@mac-cleaner/core`): the scanner, the exclusions reader,
the statistics and the removal module. It adds a summary built from an allowlist of fields, removal
plans named by a confirmation code, and a thin port to the core removal module for remove, list,
restore and purge. The decisions and their dates are in [research.md](./research.md); the plan
record is in [data-model.md](./data-model.md).

## Technical Context

**Language/Version**: TypeScript 6.0 (`strict`, ESM); Node 24 runs the `.ts` files directly
(`node apps/cli/src/main.ts`), no build step.

**Primary Dependencies**: `@mac-cleaner/core` only (`scan`, `applyExclusions`, `readExclusions`,
`readCleanupStats`, `removeFindings`, `listRuns`, `restoreItems`, `purgeExpiredRuns`,
`createMacSystemProbe`, `forkMeasureWorker`); Node's `crypto` for the code.

**Storage**: plan records in `~/Library/Application Support/MacCleaner/cli-plans/` (folder 0700,
`<code>.json` and the claim `<code>.used`, both 0600); reads the app's
`~/Library/Application Support/Mac Cleaner/settings.json` for exclusions; quarantine and the action
log through the core removal module.

**Testing**: Vitest on fake homes in the temp folder (`apps/cli/src/*.test.ts`), with a recording
removal fake (`testing/cli-env.ts`) or the real core module (`core-removal.test.ts`).

**Target Platform**: macOS, run from a clone with Node 24 or newer.

**Project Type**: command line tool in a Yarn workspace (`@mac-cleaner/cli`, bin `mac-cleaner`).

**Performance Goals**: a summary in one to three minutes (`CLAUDE.md`); the scan's own speed and
its measurements are in the [read-only scanner](../20261127-111504-read-only-scanner/spec.md).

**Constraints**: never as root; no shell; a fresh scan context and system probe for every scan,
and another one for the removal itself; every output passes through `scrubHome`; plans live 15
minutes and work once.

**Scale/Scope**: nine commands, five exit codes besides 0 and one JSON document per command (all in
`docs/cli.md`).

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Principle | How the built design meets it | Result |
|---|---|---|
| I. Scanning only reads | `scan`, `stats`, `quarantine list`, `exclusions list` only read; `plan` writes its record inside the app's own data folder; removal acts only on IDs of a fresh scan (`commands/remove.ts`). | PASS |
| II. Safe is an allowlist | Plans take only Safe, quarantine-kind, ready findings (`plan.ts` `buildPlan`); Needs review is never planned (`plan` refuses without `--safe`). | PASS |
| III. Protected data never offered | Plans sit in `MacCleaner/`, which the deny-list closes; the summary copies an allowlist of fields and scrubs the home folder (`summary.ts`). | PASS |
| IV. Guarded and reversible | All moving and deleting goes through `packages/core/src/removal/` via `core-removal.ts`; one-time code, 15 minutes, root refused, no `--yes`/`--force`; quarantine by default, `--permanent` explicit; agents follow `.claude/skills/clean-my-mac/SKILL.md`. Used plans are marked, never deleted, since the CLI may not delete files. | PASS |
| V. Explain every item | Waiting reasons, not-included reasons, skip reasons, `≥` for partial sizes, the undo command and "still uses its space until purged" in every plan and result. | PASS |
| VI. Real home never a test subject | `CliEnv` injects home, rules, clock and removal; `main.ts` (outside `packages/core`) is the only place that reads `os.homedir()` and `process.env`; tests use fake homes. | PASS |
| VII. Open, local | `stats` reads only local records and holds no paths; `scan --json` is documented as never to be shared or committed. | PASS |
| Technology constraints | System commands run through the core system probe (fixed paths, no shell, minimal environment, timeouts). | PASS |

Re-checked after design: no change.

## Project Structure

### Documentation (this feature)

```text
specs/20261127-160114-command-line/
├── spec.md
├── plan.md              # this file
├── research.md          # decisions and their dates
├── data-model.md        # plan record, claim, summary and result entities
├── quickstart.md        # validation on fake homes
└── checklists/
    └── requirements.md
```

No `contracts/`: [docs/cli.md](../../docs/cli.md) is the contract (commands, options, exit codes,
every JSON schema) and stays the user-facing reference. No `tasks.md`: nothing is open.

### Source Code (repository root)

```text
apps/cli/
├── package.json             # bin mac-cleaner
└── src/
    ├── main.ts              # the real environment: home, uid, system probe, measure workers, exit 5
    ├── cli.ts               # the command table and runCli
    ├── env.ts               # CliEnv (everything a command may touch) and the exit codes
    ├── usage.ts             # the --help text
    ├── args.ts              # argument parsing
    ├── output.ts            # JSON documents, usage errors, refusals, ~ for the home folder, columns
    ├── excluded-scan.ts     # a scan without the "Never suggest this" items
    ├── findings.ts          # report only, removal kind, unused apps
    ├── commands/            # scan, plan, remove, quarantine (list, purge, restore), exclusions, stats
    ├── summary.ts           # scan --summary (allowlist, core's scrubHome, totals, System rows)
    ├── plan.ts              # buildPlan, planCode, normalizeCode, planRefusal, checkPlanAgainstScan, PlanStore
    ├── removal-port.ts      # the removal port the commands call, and RETENTION_DAYS
    ├── core-removal.ts      # the port backed by packages/core/src/removal/
    ├── thresholds.ts        # --stale-project-days, --stale-worktree-days
    ├── testing/cli-env.ts   # fake home, test rules, recording removal fake
    └── *.test.ts

package.json                 # scripts: mac-cleaner, scan
docs/cli.md                  # the contract
.claude/skills/clean-my-mac/SKILL.md   # the agent flow
CLAUDE.md                    # "Using Mac Cleaner from a prompt"
```

**Structure Decision**: one workspace, `apps/cli`, with every dependency behind `CliEnv` so that
each command runs in tests on a fake home; the core does the scanning, exclusions, statistics and
removal, the CLI only plans, checks plans and formats.
