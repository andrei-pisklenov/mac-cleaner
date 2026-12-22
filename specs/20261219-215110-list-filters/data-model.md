# Data model: Filter the lists by age and size

Window state only; nothing is stored or sent to the main process.

## ListFilter

| Field | Type | Meaning |
|---|---|---|
| `minAgeDays` | `number \| null` | Show a row only when its Updated date is at least this many days ago. `null` = Any. Whole number ≥ 1. |
| `minBytes` | `number \| null` | Show a row only when its size is at least this many bytes. `null` = Any. Whole number ≥ 1 (an own size is rounded to whole bytes). |

- `NO_FILTER = { minAgeDays: null, minBytes: null }`; a filter is *active* when either field is set.
- An own value of 0 sets the field to `null`.

## Presets

- Age: Any (`null`), 1 month (30), 2 months (60), 3 months (90), 6 months (180), 1 year (365).
- Size: Any (`null`), 100 MB (10^8), 500 MB (5·10^8), 1 GB (10^9), 5 GB (5·10^9).
- Own: a whole number of days; or a number ≥ 0, decimals allowed, with unit MB (10^6) or GB (10^9).

## Filters (per list)

`Record<'safe' | 'review', ListFilter>`, all `NO_FILTER` when the app starts.

## Row test

A row (entry) passes `filter` at time `now` when:

- `minAgeDays` is `null`, or its Updated date (`entryDated(entry).updated`) is known and
  `now - updated >= minAgeDays × 1 day`;
- and `minBytes` is `null`, or not every member's size is unknown and `entry.bytes >= minBytes`.

## Derived

- `listSections(findings)` (in model/sections.ts): one list's findings split as the list shows them: ready, waiting until
  an app quits, removed by its own tool or shown only. The list and `shownIds` both use it.
- `filterEntries(entries, filter, now)`: the passing rows, in their order.
- `shownIds(findings, list, filter, now)`: the IDs of the findings in passing rows of that list
  (all three sections). Used by the untick effect and the removal request.
