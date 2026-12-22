# Data Model: Exclusions ("Never suggest this")

## Exclusion (`Exclusion`, core)

| Field | Meaning |
|---|---|
| `kind` | `finding` (one item), `group` (the items of one group, such as one project's `node_modules` folders) or `rule` (everything a rule finds) |
| `id` | What it matches: a finding ID (`<rule id>:<key>`, the key relative to the home folder), a group ID (`<rule id>#<group key>`) or a rule ID |
| `title` | What the user saw when hiding it (the finding's, group's or rule's title) |
| `displayPath` | The item's or group's folder with `~`; null for rules and pathless items |
| `ruleId`, `ruleTitle` | The rule the target belongs to |
| `addedAt` | ISO date it was added |

**Matching**: a finding is hidden when an exclusion of kind `finding` has its ID, else one of kind
`group` has its group's ID, else one of kind `rule` has its rule ID. Problems, times and every
other field of the report stay as they were.

**Validation** (`sanitizeExclusions`, on every read and every save): the value must be an array;
an entry needs a known `kind`, a non-empty `id` and `ruleId` of at most 1,000 characters; the first
entry per kind and ID wins; at most 2,000 entries (`MAX_EXCLUSIONS`). A missing or overlong `title`
falls back to the ID, `ruleTitle` to the rule ID; an invalid `addedAt` becomes 1970-01-01.

## Settings file

`~/Library/Application Support/Mac Cleaner/settings.json` (`APP_SETTINGS_FILE`), written only by
the app:

```json
{
  "retentionDays": 30,
  "unusedAfterDays": 180,
  "staleProjectDays": 180,
  "staleWorktreeDays": 14,
  "dateForm": "relative",
  "exclusions": [
    { "kind": "rule", "id": "downloads/installers", "title": "…", "displayPath": null,
      "ruleId": "downloads/installers", "ruleTitle": "…", "addedAt": "2026-12-04T16:00:00.000Z" }
  ]
}
```

- Mode 0600; written to `settings.json.tmp`, then renamed over the old file; one write at a time,
  in order. Adding replaces an entry with the same kind and ID and puts the new one last.
- The CLI reads it from the home folder it runs on (`readExclusions(home)`): no file means none; an
  unreadable or invalid file is reported as an error and hides nothing.
- The app loads it at start; a file it cannot parse means default settings and no exclusions.

## Hidden counts (`HiddenView`, window)

Per list (`safe`, `review`, `system`) that has hidden findings: `items` and `bytes` left out of the
latest scan. Computed on every read from the raw scan and the current exclusions; never stored.

## Window and CLI views

- `ExclusionView`: `kind`, `id`, `title`, `displayPath`, `ruleTitle`, `addedAt`; listed newest first.
- `ExclusionTargetView`: `{ kind, id }`, the only thing the window sends.
- The CLI's JSON (`mac-cleaner.exclusions` version 1, `hidden` in `scan --json`, `totals.hidden`)
  is specified in [docs/cli.md](../../docs/cli.md).
