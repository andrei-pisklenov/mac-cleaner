# Contract: command line output

## `scan --summary --json` (schema `mac-cleaner.summary`, version 1, additive)

Each entry of `safe[]` gains:

```json
{ "created": "2024-03-02T10:15:00.000Z", "updated": "2026-07-01T08:00:00.000Z" }
```

Either is `null` when unknown or when the item has no path.

## `scan --summary` (text)

Each Safe item's `id:` line ends with `· updated 2026-07-01, 171 days ago` (the date and the days
before the scan) or `· updated unknown`.

## `scan --json` (full report)

Each finding with a path gains `created` (ISO) and `createdMs` (exact) when the file system
reports a birth time. `newestChange` / `newestChangeMs` remain the Updated date.
