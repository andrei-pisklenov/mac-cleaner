# Implementation Plan: Read-only scanner

**Branch**: none (built before Spec Kit) | **Date**: 2026-12-16 | **Spec**: [spec.md](./spec.md)

**Note**: written after the fact. It records the design as built; decisions and measurements are
in [research.md](./research.md).

## Summary

The scanner runs every rule in a fixed order. A rule proposes candidates with facts, wait reasons
and warnings; the scanner checks each path itself, measures it and builds the report. Measuring
reads metadata only. The folders a rule found are measured in up to six separate processes with
the same results; the project walk is reused for unchanged folders. The app and the command line
call the same `scan()` with the same rules.

## Technical Context

**Language/Version**: TypeScript 6.0 (`strict`, ESM), Node 24; Electron 45 for the app

**Primary Dependencies**: none beyond Node's `fs`, `child_process` and `os`; Electron
`utilityProcess` in the app

**Storage**: none. The scan writes nothing; the reusable project walk is kept in memory only
(as text between two scan processes)

**Testing**: Vitest on temporary fake homes; the smoke test and Playwright end-to-end tests on a
fixture home with an isolated system probe

**Target Platform**: macOS on APFS, one user

**Project Type**: library (`packages/core`) used by a desktop app and a CLI

**Performance Goals**: none set as limits; the reference values measured on 2026-12-04 are in
research.md, "Measurements"

**Constraints**: read only; `lstat` and `readdir` only, never a file opened; no symbolic link
followed; one disk; tools from fixed paths, no shell, minimal environment, timeout; no
`os.homedir()` or `process.env` in `packages/core`

**Scale/Scope**: 45 rules in `RULES` (15 Safe, 27 Needs review, 3 System);
homes with tens of millions of files

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Principle | How the built design meets it | Result |
|---|---|---|
| I. Scanning only reads | `scan()` reads only; `measure()` uses `lstat` and `readdir`; tools are asked read-only questions (`docker system df`, `uv cache dir`, `pnpm store path`, `tmutil`, `plutil`, `mdfind`). | PASS |
| II. Safe is an allowlist | `Rule.list`, `sources` and `evidence` per rule; `rules/index.test.ts` fails for a Safe rule without sources or a missing evidence anchor; inferred rules are `review`; catch-all rules leave `claims` to their owner; `rules/doc.test.ts` keeps `docs/rules.md` current. | PASS |
| III. Protected data is never offered | `deniedReason()` in `deny.ts` is checked on real paths with on-disk case (`realpath.native`), without regard to case; `checkCandidatePath()` refuses links, paths outside roots and home, other disks and other owners; `resolveToolLocation()` and `toolFolderInHome()` treat configured and reported locations as untrusted. Dataless files: no flag is read, but no file is ever opened, so no content is downloaded (see research.md). | PASS |
| V. Explain every item | Every finding carries why, after, facts, `blockedBy`, warnings, sources and evidence; sizes are allocated blocks with hard links counted once, `partial` when entries were unreadable, a hard-link warning when shared bytes are large. (PLAN.md promised an "about" label for clones; it was never built, and the constitution was worded to match on 2026-12-16.) | PASS |
| VI. Real home is never a test subject | `ScanContext.home`, `env`, `systemRoot`, `appFolders`; lint bans `os.homedir()` and `process.env` in core; tests use fake homes; `createMacSystemProbe(..., { isolated: true })` for fixture homes. | PASS |
| VII. Open, local, built from source | Rules are TypeScript in the repository, none downloaded; process command lines are matched only and never stored or reported; error messages show `~`. | PASS |
| Constraints: system commands | `runTool()` takes fixed candidate paths, `execFile` without a shell, `PATH=/usr/bin:/bin:/usr/sbin:/sbin`, `HOME`, `LANG`, `COREPACK_ENABLE_NETWORK=0`, cwd = home, a timeout; exit code -1 when killed or cut off. No native Node modules. | PASS |

## Design

**Order and outcome.** `RULES` in `packages/core/src/rules/index.ts` is the run order. Each
rule's `find()` returns `found` with candidates, `none` with a reason, or `not-checked` with a
reason. A thrown `EACCES` or `EPERM` becomes "not checked" with a Full Disk Access hint; any other
throw becomes a rule error. The scan refuses duplicate rule IDs. Findings are sorted by size at the
end (a stable sort, so ties keep the rule order).

**Path checks** (`checkCandidatePath()` in `candidate-path.ts`, reused by the removal guard): exists, not
a symbolic link, `realPath` strictly inside home (not for `system`), strictly inside one resolved
root, same `st_dev` as that root, not denied, owner allowed (`ownerAllowed()`: the user, or root
for `system`). Roots are resolved and denied roots dropped before the check.

**Deny-list** (`deny.ts`), checked without regard to case:

- Trees, system: `/System`, `/bin`, `/sbin`, `/usr` (with `/usr/local` denied under its own
  reason), `/private/var/db`, `/private/etc`, `/Library/Keychains`, `/Library/Apple`,
  `/Library/Updates`, `/Volumes`, and other users' homes under `/Users` (`/Users/Shared` excepted).
- Trees, home: `Library/Keychains`, `Library/Mail`, `Library/Messages`, `Library/Mobile Documents`,
  `Library/CloudStorage`, `Library/Application Support/com.apple.TCC`, `Library/Application
  Support/MacCleaner`, `Library/Application Support/Mac Cleaner`, `Library/Logs/MacCleaner`,
  `Library/Containers/com.apple.mail`.
- Exact, never a candidate themselves: the home folder, `Applications`, `Desktop`, `Documents`,
  `Downloads`, `Movies`, `Music`, `Pictures`, `Public`, `Library`, `Library/Caches`,
  `Library/Application Support`, `Library/Containers`, `Library/Group Containers`, `Library/Logs`,
  `Library/Preferences`, `.Trash`, `.cache`; `/`, `/Applications`, `/Library`, `/Users`,
  `/private`, `/private/var` and the System list's roots (`/Library/Caches`, `/Library/Logs`,
  `/Library/Application Support`, `/Library/LaunchAgents`, `/Library/LaunchDaemons`,
  `/private/var/log`).
- Names anywhere: `.git`, `.ssh`, `.gnupg`; suffixes `.photoslibrary`, `.musiclibrary`,
  `.tvlibrary`, `.photolibrary`, `.aplibrary`.
- `walkAccess()` (Large folders) reads the same list; see the Large folders plan.

**Measuring** (`measure/measure.ts`): one work list with callbacks, 32 calls at once; counts
`(dev, ino)` of hard-linked files once and records `sharedBytes` when not all links were seen;
`notOnDisk` for files with size but no blocks; `unreadable` makes the finding `partial`. The
scanner adds the hard-link warning at `sharedBytes >= max(10 MB, bytes / 10)` unless the rule
already warns about links.

**Scan process** (`scan-process/`, since [Home](../20261228-144920-home-disk-map/plan.md)): the rules, the Apps list, the re-check
before a removal and Large folders walks run in a process of their own, with limited reads
(`reads.ts`).

**Measuring processes** (`measure/pool.ts`): up to `min(6, max(2, cores / 2))` workers, 8 libuv
threads each, one folder per worker at a time, replies validated field by field. The CLI forks
`measure/worker.ts`; the app starts Electron utility processes
(`apps/desktop/src/main/measureProcess.ts`, `measureWorker.ts`). A worker that cannot start, exits
or answers nonsense breaks the pool: that folder and the rest are measured in the scan process,
one at a time. Replies with `unreadable > 0`, `EACCES` or `EPERM` are measured again in the scan
process. A reply that macOS did not answer (`ETIMEDOUT`) ends only that worker; the folder is skipped. Cancel kills the busy worker; the end of the scan closes the pool.

**Project walk reuse** (`lastWalk` in `rules/shared/projects/walk.ts`): per folder, the `lstat` at
listing time; reused when device, inode and `ctimeNs` match and the folder was not listed within
2 s (`RACY_NS`) of its last change; unreadable folders and truncated or cancelled walks are never
kept; another home never reuses it.

**System probe** (`system/probe.ts`): processes (three `ps` calls, the scanner's own process tree left
out), running bundle IDs, `runTool`, Spotlight by bundle ID (IDs checked by pattern before the
query), installed bundle IDs, `lsof` open files, Time Machine snapshot dates. Created per scan, so
running apps are looked up fresh. Cached per scan with `perScan()` in rules.

**Contracts.** The rule format is documented for contributors in
[docs/adding-rules.md](../../docs/adding-rules.md); the scan's JSON output in
[docs/cli.md](../../docs/cli.md) (`mac-cleaner.scan`). No separate contract files.

## Project Structure

### Documentation (this feature)

```text
specs/20261127-111504-read-only-scanner/
├── spec.md
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── tasks.md              # open items only
└── checklists/requirements.md
```

### Source Code (repository root)

```text
packages/core/src/
├── scanner.ts              # scan(), Finding, ScanReport
├── candidate-path.ts       # checkCandidatePath(), ownerAllowed(), resolveRoots()
├── deny.ts                 # deniedReason(), walkAccess()
├── measure/measure.ts      # measure(), Measurement
├── measure/pool.ts         # worker pool, defaultMeasureWorkers()
├── measure/protocol.ts     # requests and replies, serveMeasurements()
├── measure/fork.ts         # forkMeasureWorker()
├── measure/worker.ts       # forked Node worker (CLI)
├── measure/size.ts         # allocatedBytes(), formatBytes() (decimal units)
├── realpath.ts             # realPath() (native, on-disk case)
├── limit.ts                # createLimiter()
├── paths.ts                # expandHome(), isStrictlyInside(), tildify(), scrubHome()
├── system/run-program.ts   # runs a program with a time limit that always holds
├── system/probe.ts         # SystemProbe, createMacSystemProbe(), isolated probe
├── system/parse.ts         # ps, lsof and tmutil output parsers
├── index.ts                # public API
└── rules/
    ├── types.ts            # Rule, Candidate, RuleOutcome, ScanContext, Source
    ├── index.ts            # RULES in run order, RULES_VERSION
    ├── helpers.ts          # resolveToolLocation(), toolFolderInHome(), blockWhile*(), perScan()
    ├── doc.ts              # docs/rules.md generator
    ├── safe/ review/ system/   # one file per rule or per family of rules
    ├── shared/             # what several rules use: cache-folder.ts, docker-df.ts, tool-paths.ts (fixed tool paths), ...
    └── shared/projects/walk.ts  # the project walk and its reuse
apps/desktop/src/main/
├── scanService.ts          # one scan at a time, cancel, latest report kept in main
├── measureProcess.ts       # utility-process workers
└── measureWorker.ts
apps/cli/src/main.ts        # scan context with the shell's environment, forked workers
```

Tests: `packages/core/src/*.test.ts`, `packages/core/src/rules/**/*.test.ts`,
`apps/desktop/src/main/scanService.test.ts`.

**Structure Decision**: the scanner is pure TypeScript in `packages/core` so the app and the CLI
share it and it can be tested on fake homes without Electron; only the way a measuring process
starts differs per caller (`SpawnMeasureWorker`).
