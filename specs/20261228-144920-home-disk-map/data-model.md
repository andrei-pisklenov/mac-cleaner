# Data model: Home, one map of the disk

## Skipped folder (story 1)

| Field | Meaning |
|---|---|
| `path` | Real path; never reaches the window as such |
| `waitedMs` | How long the scan waited |

Kept by the read session of one scan (`reads.ts`). The report lists each under `notChecked` with the
rule ID `skipped-folder` ("~/x: macOS did not answer within 20 seconds"), so the window and the command
line show it without a new field. A rule that met one has its own `notChecked` line.

## Scan progress (extended)

| Field | Meaning |
|---|---|
| `phase` | `rules`, `apps` or, new, `map` |
| `waitingFor` | `~` path of the folder waited for longer than 5 seconds, or null |
| `map` | For `map`: files, folders, bytes, share done and time left, as in Large folders |

## Disk map (`DiskMap`)

| Field | Meaning |
|---|---|
| `measuredAt` | ISO date |
| `usedBytes` | Used space when it was measured |
| `groups` | `MapGroup[]`, without Trash, Quarantine and Not measured, which the window adds from live numbers |
| `skipped` | Number of folders not checked |

### `MapGroup`

| Field | Meaning |
|---|---|
| `id` | One of the fixed group IDs (research, section 6) |
| `bytes` | Allocated bytes |
| `partial` | Lower bound: something inside could not be read, did not answer or was over its time |
| `worktreeBytes` | Only for `node_modules` |
| `parts` | Up to 10 `{ name, bytes }`, largest first; names only |

Rules: every measured file is in exactly one group; `parts` never add up to more than `bytes`;
unknown IDs, negative or non-integer numbers, and names over 200 characters make a kept map invalid.

## Claim

| Field | Meaning |
|---|---|
| `itemId` | Finding ID or app ID |
| `kind` | `safe`, `review` or `app` |
| `group` | Group ID |
| `bytes` | What this item adds after overlaps are taken out |
| `ready` | Safe only: not waiting for an app |

`ScanReportView.claims` carries them. Made again whenever exclusions change.

## Home view (worked out in the window, not stored)

- `used` = total minus free, now.
- Row bytes = the group's bytes in the current map. The main process adjusts them after every removal,
  restore and purge, and sends the map again.
- `Not measured` = `used` minus all rows, at least 0; `overlap` is true when it would be below 0.
- Kind totals = claims not removed; `app` claims only for apps unused at the current threshold; each
  group capped at its row. `Not suggested` = `used` minus the three.

## States of Home

| State | Shows |
|---|---|
| Nothing yet | Explanation, used and free space, Scan |
| Earlier map, no scan | Rows with date, split asks for a scan |
| Scanning | Earlier map stays; progress; then cards marked "still measuring" |
| Scan and map | Everything |
| Scan newer than map | New split on the old rows, both dates |
| Stopped or failed | What was there before, with the reason; a finished cleanup scan stays |

## `disk-map.json`

`{ "version": 1, ...DiskMap }`. Replaced only by a complete map; its
group sizes are adjusted after removals, with the date unchanged.
