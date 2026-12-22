# Data Model: Cleanup statistics

The statistics have no storage of their own: they are computed each time from the quarantine
manifests and the action log, both defined in the guarded-removal
[data model](../20261127-160314-guarded-removal/data-model.md). Fields below are
`CleanupStats` in `packages/core/src/stats/stats.ts`; the window gets the same fields
(`CleanupStatsView` in `apps/desktop/src/shared/api.ts`, `sources` reduced to `damagedLogLines`),
the CLI the JSON format in [docs/cli.md](../../docs/cli.md).

## Inputs used

| Source | Used fields |
|---|---|
| Manifest item (origin `removal` only; finding IDs with `#replaced-` skipped) | `runId` + `findingId` (key), `ruleId`, `list`, `title`, `bytes`, `state`, `movedAt`, `restoredAt`, `purgedAt`, `purgedBy` |
| Log line `quarantine`, `purge`, `restore` | `runId` + `findingId` (key), `ruleId`, `bytes`, `at`, `purgedBy`, `freeBefore`, `freeAfter` |
| Log line `trash`, `command` | one record per line: `ruleId` (or `apps/remove-app` for finding IDs `app:…`), `bytes`, `at`, free space on `command` |
| Local snapshot dates | oldest first; none on a fake home or when they cannot be listed |

Manifest states map to stages: `moved` held, `restored` restored, `purged` deleted; `pending`,
`failed` and `purge-incomplete` count nowhere. Stage rank: deleted = restored (2) > held (1) >
other (0); a log line only raises the rank, and never to held.

## CleanupStats

| Field | Meaning |
|---|---|
| `generatedAt` | ISO date of the computation |
| `freed.allTime`, `freed.thisMonth` | `{ bytes, items }` deleted for good (shown as "Deleted") |
| `freedBy` | `[{ how, bytes, items }]`, `how` in order `retention`, `chosen`, `permanent`, `tool`, `unknown`; only non-empty ones |
| `measured` | `{ items, deletedBytes, freeGainBytes }` over deletions with free space before and after |
| `snapshotHold` | `{ since, bytes, items }` deleted after the oldest local snapshot, or `null` |
| `held` | `{ bytes, items }` in quarantine, from manifests only |
| `trash.allTime`, `trash.thisMonth` | `{ bytes, items }` moved to the Trash |
| `restored` | `{ bytes, items }` |
| `months` | 12 entries `{ month: "YYYY-MM", freedBytes, trashBytes }`, oldest first, local time |
| `byList` | `[{ list, bytes, items }]`, `list` in order `safe`, `review`, `system`, `unknown`; deleted only |
| `byCategory` | `[{ category, title, bytes, items, rules: [{ ruleId, title, bytes, items }] }]`, biggest first |
| `sources` | `{ manifests, logEvents, damagedLogLines }` |

Category is the rule ID's first part (`package-caches`, ...), titled from a fixed table
("Removed apps", "App caches", "Package caches", ...) or from the words; no rule ID is "Other".
A rule's title comes from the rules list, then "Removed apps and their data" for
`apps/remove-app`, then the manifest title, then the ID.

## Validation

- A log line that is not a JSON object, or lacks `event` or a parseable `at`, is damaged: skipped
  and counted.
- Sizes that are not finite numbers of 0 or more are ignored (0 bytes).
- A record with an unparseable date counts in the all-time totals but in no month.
