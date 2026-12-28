# Data Model: Read-only scanner

All entities live in memory for one scan; nothing is stored. Types are in
`packages/core/src/rules/types.ts`, `scanner.ts` and `measure/measure.ts`. The CLI's JSON form of the report
is documented in [docs/cli.md](../../docs/cli.md); the window's view of it in the
[findings report data model](../20261127-141652-findings-report/data-model.md).

## Rule

| Field | Meaning |
|---|---|
| `id` | Unique (`package-caches/npm`); the scan refuses duplicates |
| `version` | Bumped when what the rule matches or does changes |
| `list` | `safe`, `review` or `system` |
| `title`, `why`, `after` | Shown to the user: name, why it is listed, what happens after removal |
| `risk` | Needs review: what the user accepts; becomes the first warning of each finding |
| `reasoning` | Why the rule exists when it has no source |
| `memberNoun` | What one item of its groups is called ("report"); default folder |
| `action` | `quarantine` (move each path), `command` (`tool`, `args`, `permanent: true`) or `report` (optional `command` for the user) |
| `sources[]` | `kind` (`official`, `source-code`, `forum`), `title`, `url` (https only) |
| `evidence` | `docs/rules-evidence.md#<anchor>`; the anchor must exist |
| `roots(ctx)` | Folders the rule may propose anything in |
| `claims(ctx)` | Optional: folders it speaks for, left alone by catch-all rules |
| `find(ctx)` | Returns a rule outcome |

## Rule outcome

`found` with candidates, `none` with a reason (looked, nothing there), or `not-checked` with a
reason (could not look). A throw with `EACCES`/`EPERM` counts as not checked; any other throw is a
rule error.

## Candidate

`key` (stable within the rule), optional `title`, `path` (for quarantine rules; required),
`bytes` and `measuredPath` (for command rules), `facts[]`, `blockedBy[]`, `warnings[]`, optional
`group` (`key`, `title`, `path`).

## Finding

Built by the scanner from a checked candidate.

| Field | Source |
|---|---|
| `id` | `<rule id>:<candidate key>` |
| `ruleId`, `ruleVersion`, `list`, `title` | rule (title overridable per candidate) |
| `path`, `displayPath` | real path; the same with `~` |
| `device`, `inode` | `lstat` at scan time, for the removal check |
| `bytes`, `files`, `partial` | measurement (`partial` when `unreadable > 0`); command findings: the tool's size, 0 when unknown |
| `newestChange`, `newestChangeMs` | newest `mtime` inside (ISO and exact ms), when not 0 |
| `created`, `createdMs` | birth time of the item itself (ISO and exact ms), when the file system gives one; shown only, never compared at removal |
| `facts`, `blockedBy` | candidate |
| `warnings` | rule `risk`, candidate warnings, the hard-link warning |
| `action`, `why`, `after`, `sources`, `evidence`, `reasoning` | rule |
| `group` | `id` = `<rule id>#<group key>`, `title`, `displayPath` |

A finding with `blockedBy` not empty waits; it is reported but cannot be removed.

## Scan report

`version` 1, `startedAt`, `finishedAt`, `findings[]` (largest first), `notChecked[]`,
`nothingFound[]`, `errors[]`; each problem is `{ ruleId, message }` with paths shown as `~`.

## Measurement

`bytes` (allocated, hard links once), `files`, `folders`, `newestChangeMs`, `createdMs` (the
root's birth time, 0 when unknown), `symlinks` (counted at
their own size, never followed), `otherDisks` (skipped), `unreadable`, `notOnDisk` (size but no
blocks), `sharedBytes` (hard-linked bytes with links outside the measured folder).

## Scan context

`home` (real path), `env`, `uid`, `system` (the system probe), `now`, `signal`, and optionally
`staleProjectDays`, `staleWorktreeDays`, `appFolders`, `systemRoot`. Removal must pass the same
thresholds and `systemRoot` as the scan, or the rule's re-check finds something else.

## Project walk (reuse, in memory)

Per folder: device, inode, `ctimeNs`, whether it was listed within 2 s of its last change
(`racy`), and what it held. Kept for one home at a time; dropped when a walk is cut off.
The app keeps it as text between two scan processes (`exportProjectWalk`).
