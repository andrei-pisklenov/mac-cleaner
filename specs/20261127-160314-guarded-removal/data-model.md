# Data Model: Guarded removal

Fields as the code defines them (`packages/core/src/removal/journal.ts`, `log.ts`, `guard.ts`, `quarantine.ts`, `apps.ts`;
`apps/desktop/src/shared/api.ts`, `settings.ts`).

## Quarantine folder

- Root: `~/Library/Application Support/MacCleaner/Quarantine/`, deny-listed for every rule
  (with the whole `MacCleaner` folder), created with mode 0700 because caches hold browsing data.
  It must be a plain folder owned by the user (no link), or nothing moves. It is created one folder
  at a time from the home folder, each checked to be no link, before the run folder is made, so a
  linked `MacCleaner` or `Quarantine` never gets a run folder at its target.
- One folder per removal run: `<runId>/manifest.json` and `<runId>/items/<n>` (the moved
  entries; the stored name is the item's number in the run, or the record's `storedName`
  `.MacCleaner-held-<16 hex>` after a blocked move back: see
  [restore into protected places](../20261221-125240-restore-protected-places/data-model.md)). The run folder is new (created
  without `recursive`); when nothing moved into it, it is taken back file by file and folder by
  folder, never with a recursive delete. While a purge or restore works on the run, it also holds
  `<runId>/.lock` (the process ID of the holder); a `.lock` that is not a plain file is a leftover,
  and one that cannot be removed makes the run busy.
- Run ID: `YYYYMMDD-HHMMSSZ-<6 random characters>`; read back only when it matches
  `^[A-Za-z0-9][A-Za-z0-9-]{0,80}$`.

## Manifest (one per run, the journal)

| Field | Meaning |
|---|---|
| `version` | Always 1 |
| `runId` | The run folder's name |
| `createdAt` | ISO date of the removal |
| `purgeAfter` | `createdAt` plus the retention; after it, Safe items are purged automatically |
| `mode` | `quarantine` or `permanent` (deleted right after the move) |
| `items` | Manifest items, below |

Written atomically (a temporary file with mode 0600, then a rename) before anything moves, after
every move and after every purged item.

## Manifest item

| Field | Meaning |
|---|---|
| `n` | Position in the run, from 1; also the stored entry's name |
| `findingId`, `ruleId`, `ruleVersion` | The finding and its rule; app data uses rule `apps/remove-app`, version 1 |
| `list` | `safe` or `review`; entries moved aside on restore are always `review` (and so was an object moved by mistake that could not be put back, [restore-safety](../20261219-235718-restore-safety/spec.md); since [checked-moves](../20261221-121628-checked-moves/spec.md) such an object is recorded as not moved instead) |
| `title` | As shown to the user |
| `originalPath` | Absolute, plain path it came from (no `.`, `..`, double or trailing slash) |
| `kind` | `folder` or `file` |
| `bytes` | Allocated size measured at the re-check (0 for entries moved aside on restore) |
| `device`, `inode` | Identity of the object: for findings recorded at scan time and checked again; for an app's data folders and for entries moved aside on restore, taken at that moment |
| `state` | See transitions below |
| `origin` | `removal`, or `replaced-on-restore` for what stood at the original place (written only before [restore-safety](../20261219-235718-restore-safety/spec.md); still read, restored only when named by itself) |
| `movedAt`, `restoredAt`, `purgedAt` | ISO dates |
| `purgedBy` | `retention`, `chosen` or `permanent` (since 2026-12-04; older journals lack it) |
| `reason` | Why it failed, is partly purged, or was already gone. A purge that finds an item's stored entry gone while the recorded object stands at its original place records it as `restored` ("It was restored already"), not purged |
| `group` | `{ id, title, displayPath }` of the finding's group, display only (since 2026-11-29) |

### States

```text
pending --move ok--> moved --restore--> restored
   |                   |
   +--move failed--> failed   moved --purge ok--> purged
                       moved --purge fails--> purge-incomplete --confirmed purge--> purged
```

A swapped object whose put-back failed is recorded as `moved` and Needs review since
[restore-safety](../20261219-235718-restore-safety/spec.md) (its data model has the states).
- A `pending` or `failed` item whose stored entry is the recorded object (same device and inode)
  reads as `moved`: the move happened without its journal update.
- `purge-incomplete` is never restored as a whole; only a confirmed purge tries it again, never
  the automatic one. An entry that is already gone counts as purged.
- Restored items stay in the manifest, marked restored.

### Validation on read (manifests are untrusted)

A manifest is used only when: version 1, the run ID matches its folder, both dates parse, the mode
is known, and every item has the right types, a unique `n`, a known state and origin, and an
absolute, plain `originalPath` inside the home folder and not denied. A damaged group is dropped;
any other failure drops the whole manifest. Folders without a valid manifest are listed as
"unrecorded": shown, never purged automatically. A deny-list addition therefore makes an older run
that holds an item from a newly denied folder "unrecorded" too; it is then restored or deleted
from Finder (accepted: such runs exist only from before the app's first release).

## Action log

`~/Library/Logs/MacCleaner/actions.jsonl` (deny-listed), append-only JSON lines, file mode 0600.

| Field | Meaning |
|---|---|
| `at` | ISO date |
| `event` | `request`, `skip`, `abort`, `quarantine`, `trash`, `restore`, `replaced` (written only before [restore-safety](../20261219-235718-restore-safety/spec.md)), `purge`, `command`, `error` |
| `source` | `app` or `cli` (since 2026-12-04) |
| `runId`, `findingId`, `ruleId` | When they apply; a removed app's bundle has `findingId` `app:…` and no rule |
| `path` | Written with `~` |
| `bytes`, `count`, `reason` | Size; items in a request; why (for a request: `quarantine`, `permanent`, `trash`, `remove app`, the command, or `purge: <why>`). Written with `~` for the home folder, since a system error names absolute paths |
| `purgedBy` | On `purge` lines (not on the lines `repairVanished` writes) |
| `freeBefore`, `freeAfter` | On `purge` and tool `command` lines: the volume's free bytes right before and after; missing when the item was already gone and on the Homebrew `command` line |
| `groupId`, `groupTitle` | On `quarantine`, `trash`, `restore` and `purge` lines of a grouped item |

Rules: a quarantine run logs its `request` line after its manifest and before moving; the Trash
and removing an app keep no journal, so their `request` line comes first and, when it cannot be
written, nothing moves. When removing findings, each skipped item gets a `skip` line and a request
stopped as a whole an `abort` line. Removing an app does the same: an `abort` line when it stops
before its `request` line (with the app's `findingId` and `path` only when the scan lists it), a
`skip` line per data folder that stayed (no `findingId` for a folder the scan does not list), and
an `abort` line when the app went but its data did not. Restoring writes a `skip` line (with
`runId`, `findingId`, `path`) per item it passes over, and an `abort` line with the `runId` when
the run has no valid record. A request the main process refuses is an `abort` line with only a
fixed reason (or the error's text) and, for restore and purge errors, the `runId`; the smoke run on
the real home writes none. Scans are not logged. History reads the last 300 lines.

## Removal request (window to main process)

`findingIds` (at most 500 strings of 1 to 1000 characters), `mode` (`quarantine`, `trash`,
`permanent`), `confirmation` (`typed`, `acknowledged` finding IDs) for Needs review items,
`runCommands` (exactly the one finding of the request), `irreversible` (required for `permanent`
and for a tool command). App removal: `appId`, `parts` (the ticked data folders by `~` path),
`typed`, `acknowledged` (boolean).

## Removal result

Per item: `findingId`, `title`, `status` (`moved`, `trashed`, `deleted`, `skipped`, `failed`),
`reason`, `detail` (what a tool reported), `bytes`. Since [restore-safety](../20261219-235718-restore-safety/spec.md), `skipped` is every item
that never left its place and `failed` only where something may be gone or misplaced; see its
data model. Per request: `runId`, `aborted` (a reason
that applies to the whole request). App removal adds `app` (`trashed`, `uninstalled`, `kept`) and
`needsFinder`. Texts reaching the window have the home folder replaced by `~`.

## Purge request (window)

A list of runs with item numbers: at most 500 runs, no run or item twice, at least one item per
run, at most 20,000 items in all; and the typed word `delete`.

## Settings

`settings.json` in the app's data folder (deny-listed), written through a temporary file and a
rename. Removal uses `retentionDays`: one of 7, 14, 30, 60, 90; default 30. An old `removalMode`
is dropped on load.
