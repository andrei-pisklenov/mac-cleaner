# Quickstart: validate the command line

Everything here runs on fake homes in the temporary folder. While working on this repository,
never run `scan`, `plan`, `remove`, `restore` or `quarantine purge` on your own home folder
(`CLAUDE.md`; constitution, Principle VI). The real flow on a user's Mac is the `clean-my-mac`
skill, only on that user's request.

## Prerequisites

```bash
corepack enable
yarn install
```

Node 24 or newer.

## Unit and integration tests

```bash
yarn test apps/cli
```

| File | What it proves |
|---|---|
| `apps/cli/src/summary.test.ts` | Summary shape and version, Safe items largest first with removal kind and waits, Needs review and System totals (a group counts once), unused apps, no home folder in JSON or text, `scan --json` envelope |
| `apps/cli/src/plan.test.ts` | Code is short, stable and changes with every covered field; code input as typed, nothing that can name another file; only ready quarantine-kind Safe items; 15-minute lifetime; refusals for future, used, edited and other-rules plans; size tolerance; refusal when an item is gone or its rule changed |
| `apps/cli/src/cli.test.ts` | Plan output, private plan file, no plan when nothing is ready; remove once, two runs of one code, skipped items in JSON, expired, changed and edited plans, no shortcut around the plan; quarantine and restore wiring; failing rules exit 1; `--help` and `--plan=CODE`; thresholds within limits, kept by the plan and edited thresholds refused; root refused; unknown commands and options |
| `apps/cli/src/core-removal.test.ts` | With the real core removal module on a fake home: move, list, restore; purge of expired Safe items only, each copy with its own size; undo hint; permanent warning and permanent deletion only with a permanent plan; open files skip an item; no open-files listing removes nothing; stats; groups listed and restored by ID; unknown run |
| `apps/cli/src/exclusions.test.ts` | Hidden items left out and counted, a hidden rule, never planned, `--exclude` for a hidden item accepted, an item hidden after the plan skipped, no plan when the exclusions cannot be read, `exclusions list` |

Expected: all pass.

## Safe manual checks

```bash
yarn mac-cleaner --help       # prints the usage and the exit codes; scans nothing
```

Argument errors (`plan` without `--safe`, `remove` without `--plan`) are covered by
`cli.test.ts`; do not try them by hand on your own home folder.

## Before a commit

```bash
yarn check    # lint, typecheck, tests, build
```

Changes to commands, options, exit codes or JSON documents also change `docs/cli.md`, and, when the
agent flow changes, `.claude/skills/clean-my-mac/SKILL.md` and `CLAUDE.md` in the same pull
request.
