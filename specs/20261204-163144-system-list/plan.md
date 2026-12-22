# Implementation Plan: System list, report only

**Branch**: none (built before Spec Kit) |
**Date**: 2026-12-16 | **Spec**: [spec.md](./spec.md)

**Note**: Written after the feature was built. It records the design as the code has it; the
decisions and their dates are in [research.md](./research.md).

## Summary

Three rules with `list: 'system'` and a report-only action read folders outside the home folder:
`system/time-machine-snapshots` (`tmutil listlocalsnapshots /`), `system/rotated-logs` (newsyslog
archives directly in three folders) and `system/orphan-launch-jobs` (job files whose program is
missing). They read below `ctx.systemRoot`, `/` on a Mac. The scanner lets System findings lie
outside the home folder and be owned by root, never by another user. The app shows them in the
System view without checkboxes or removal buttons, the removal guard refuses them, and the CLI
reports them in `scan` and `scan --summary`.

## Technical Context

**Language/Version**: TypeScript 6.0 (`strict`, ESM), Node 24, Electron 45

**Primary Dependencies**: system tools from fixed paths through the system probe: `/usr/bin/tmutil`,
`/usr/bin/plutil`

**Storage**: N/A (findings live in the latest scan report, in memory)

**Testing**: Vitest with a temporary fixture folder as the system root; `yarn smoke` with
`<fake home>/SystemRoot`

**Target Platform**: macOS; the desktop app and the CLI

**Project Type**: desktop app and CLI with a shared core library

**Performance Goals**: one directory listing per folder; `plutil` per job file (5 s timeout),
`tmutil` once (15 s timeout)

**Constraints**: report only; no admin rights; never another user's files; never the System
folders themselves

**Scale/Scope**: three rules, five system folders

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Principle | How the built design meets it | Result |
|---|---|---|
| I. Scanning only reads | The rules list folders, `lstat` files, read single plist keys with `plutil` and ask `tmutil` for a list. Principle I names the System list among the features that stay read only until a spec adds removal | PASS |
| II. Safe is an allowlist | Nothing is Safe: all three rules are in the System list with a report-only action; each has an evidence section (28, 31, 32) and fixture tests with negative cases (another user's files, active logs, unreadable job files) | PASS |
| III. Protected data is never offered | The System folders themselves are exact deny entries; `/System`, `/usr`, `/private/var/db`, `/Library/Apple`, `/Library/Updates` stay denied trees; `ownerAllowed` admits only root and the user | PASS |
| IV. Removal is guarded | `requestCheck` in the guard refuses report-only actions ("It is shown only; you remove it yourself") and, behind that, any `system` rule ("System items are shown only; you remove them yourself"); the window has no removal buttons for the list | PASS |
| V. Explain every item | Facts state what was checked; snapshot size is "Size unknown", never 0; each "after" text says how the user can remove the item and that it needs an admin password | PASS |
| VI. Real home is never a test subject | `ctx.systemRoot` points the rules at a fixture in unit, smoke and end-to-end tests; the isolated probe runs no `tmutil` on a fake home | PASS |
| VII. Open, local | System paths reach the window as they are on the Mac (`/private/var/log/...`), the home folder as `~`; removal requests are by ID and refused | PASS |

## Future System removal (M3, out of scope)

Not built; a candidate for its own spec (see `docs/architecture.md`). PLAN.md M3, kept verbatim:

> - System list actions through the macOS admin prompt (`osascript ... with administrator
>   privileges`), quarantine only. No privileged helper: it needs a stable Apple-signed identity,
>   which a build-from-source project cannot assume.
>   When System removal is built: `RemovalService.freshContext()` must pass the same `systemRoot` as
>   `ScanService` (the smoke test uses `<fake home>/SystemRoot`), or the guard's re-run of `find()`
>   reads the real `/`. The guard reuses `checkCandidatePath`, where `ownerAllowed` lets the System
>   list pass root-owned files: admin-prompt removal must accept only root-owned or the user's own
>   files, never another user's.

PLAN.md §2 planned the confirmation for it: as Needs review, plus the macOS admin prompt.

## Project Structure

### Documentation (this feature)

```text
specs/20261204-163144-system-list/
├── plan.md              # This file
├── research.md          # Decisions per rule, what was researched and not built
├── quickstart.md        # How to validate on a fixture system root
└── checklists/
    └── requirements.md
```

### Source Code (repository root)

```text
packages/core/src/
├── rules/helpers.ts                         # systemPath (below ctx.systemRoot), shownPath
├── rules/system/time-machine-snapshots.ts
├── rules/system/rotated-logs.ts             # LOG_FOLDERS, rotatedFrom
├── rules/system/orphan-launch-jobs.ts       # JOB_FOLDERS, programState
├── rules/system/system-rules.test.ts
├── rules/index.ts                           # registers the three rules
├── rules/types.ts                           # ListName 'system', ScanContext.systemRoot
├── candidate-path.ts                        # ownerAllowed; System findings may lie outside the home folder
├── deny.ts                                  # DENIED_EXACT_SYSTEM: the System folders themselves
├── system/probe.ts                          # isolated probe on a fake home
└── removal/guard.ts                         # requestCheck refuses report-only and System items

apps/desktop/src/
├── main/scanService.ts                      # systemRoot option
├── main/index.ts                            # <fake home>/SystemRoot with a fixture home
├── main/removalService.ts                   # freshContext without systemRoot (see M3 above)
├── main/smoke/pageChecks.ts                 # SYSTEM_UI_CHECKS
└── renderer/src/
    ├── pages/FindingList.tsx                # no footer for the System list
    ├── model/lists.ts                       # LIST_TEXT.system
    ├── model/findings.ts                    # SYSTEM_REMOVAL
    ├── components/Sidebar.tsx               # System entry with its size
    └── App.tsx                              # no removal dialog for the System list

apps/cli/src/
├── commands/scan.ts                         # "SYSTEM (REPORT ONLY)" in scan
├── findings.ts                              # isReportOnly
└── summary.ts                               # totals.system, system rows

apps/desktop/e2e/fixtureHome.ts              # SystemRoot/private/var/log with an archive
```

**Structure Decision**: the System rules are ordinary rules in `packages/core/src/rules/system/`,
so the app and the CLI share them; what makes them report only is their action kind and list,
checked by the guard, not a separate code path.

## Complexity Tracking

No violations to justify.
