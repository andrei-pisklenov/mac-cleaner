# Data Model: Findings report

Nothing is stored. The main process keeps the latest scan (`ScanService`); the window gets the
views below (`apps/desktop/src/shared/api.ts`). The scanner's own entities are in the
[scanner data model](../20261127-111504-read-only-scanner/data-model.md).

## ScanReportView

`startedAt`, `finishedAt`, `durationMs`, `rulesVersion`, `ruleCount`, `findings[]`, `hidden[]`
(per list: `items`, `bytes` hidden by exclusions), `notChecked[]`, `nothingFound[]`, `errors[]`
(each a ProblemView), `fullDiskAccess`, `apps[]` (see the
[app inventory](../20261127-152045-app-inventory/spec.md)). Built again on every read, so
exclusions added after the scan apply at once.

## FindingView

| Field | Meaning |
|---|---|
| `id`, `ruleId`, `ruleVersion`, `list`, `title` | as in the scan |
| `displayPath` | path with `~`, or null for tool and report items without a path |
| `bytes`, `files`, `newestChange`, `partial` | size, file count, last change (Updated), lower bound |
| `created` | when the item itself was made (Created), ISO or null |
| `facts`, `blockedBy`, `warnings` | checked facts, wait reasons, what the user accepts |
| `removal` | `quarantine` (path item), `permanent` (the tool's own command), `report` (shown only) |
| `command` | report-only items: the command for the user to run, or null |
| `toolCommand` | command items: tool and arguments as one line, or null |
| `why`, `after`, `sources[]`, `evidence`, `reasoning` | the rule's explanation and proof |
| `group` | `id`, `title`, `displayPath`, `noun` (`one`, `many`), or null |

## ProblemView

`ruleId`, `ruleTitle` (the rule's title, or its ID when unknown), `message`.

## Row (renderer only)

`id` (group ID, or the finding's ID when it stands alone), `title`, `displayPath`, `members[]`
(largest first), `bytes` (sum). A group with one member is shown as that member.

## Scan state (renderer only)

| State | Shown |
|---|---|
| `idle` | "No scan yet" cards, "Scan this Mac" |
| `running` (progress or null) | progress card, "Stop scan" |
| `done` (report) | the report, "Scan again" |
| `cancelled` (previous report or null) | earlier report with "The scan was stopped. Nothing was changed." |
| `failed` (message, previous report or null) | earlier report with "The scan failed: …" |

## ScanProgress

`phase` (`rules` or `apps`), `done`, `total`, `current` (the rule's title or the app's name, null
when finished).

## Full Disk Access state

`granted` (a probe was readable), `denied` (macOS refused a probe), `unknown` (nothing proves
either). Read on start (`info()`) and with each scan (`ScanReportView.fullDiskAccess`, which the
Overview prefers).
