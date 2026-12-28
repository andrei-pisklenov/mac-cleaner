# Mac Cleaner on the command line

`apps/cli` runs the same scanner as the app. Node 24 runs its TypeScript directly; from the
repository root:

```bash
corepack enable
yarn install
yarn mac-cleaner --help
```

`yarn scan` is short for `yarn mac-cleaner scan`. A scan measures the folders it finds in a few
extra Node processes at once (`packages/core/src/measure/worker.ts`, read only, ended when the
scan ends); the results are the same as measuring them one by one.

| Command | What it does | Changes files |
|---|---|---|
| `scan [--json]` | The full report. `--json` includes absolute paths and raw facts. | No |
| `scan --summary [--json]` | Totals per list and the Safe items, paths with `~` | No |
| `plan --safe [--permanent] [--exclude <id>]... [--json]` | A removal plan for the ready Safe items, with a confirmation code | Writes the plan file only |
| `remove --plan <code> [--json]` | Removes exactly the planned items: to quarantine, or for good with a `--permanent` plan | Yes |
| `quarantine list [--json]` | What is in quarantine, per run | No |
| `quarantine purge --expired [--json]` | Deletes for good the quarantined Safe items whose retention is over (30 days for CLI runs, the app's setting for app runs), as the app does at start; Needs review items are never purged here | Yes |
| `restore <run-id> [<item>...] [--json]` | Puts back the items a removal moved, or the items named (finding ID, number or group ID from the list); an item whose original place is taken is skipped | Yes |
| `stats [--json]` | How much space Mac Cleaner has freed, holds in quarantine and moved to the Trash | No |
| `exclusions list [--json]` | What you chose never to be suggested ("Never suggest this" in the app) | No |

`scan` and `plan` also take `--stale-project-days <n>` and `--stale-worktree-days <n>`: when a
project counts as inactive (see below).

Removal, quarantine and restore use the core removal module (`packages/core/src/removal/`,
design in `specs/20261127-160314-guarded-removal/`).

Exit codes: `0` done, `1` the scan reported errors (refused or failed rules), `2` wrong usage
(unknown command, option or ID), `3` refused (unknown, damaged, expired, used or changed plan; removal
aborted as a whole, for example because open files could not be listed; restore found nothing to
restore and refused something; `exclusions list` could not read the app's settings file; a link in
Mac Cleaner's data folders, which it never follows), `4` run
as root, `5` Mac Cleaner itself failed (a bug or an
unexpected error; with `--json`, stdout holds only
`{ "schema": "mac-cleaner.error", "schemaVersion": 1, "error": "…" }`, with `~` for the home
folder). `plan` also exits `1` when a Safe rule failed; its items are then missing from the plan.
Exits `2` and `4` write text to stderr only, also with `--json`: stdout stays empty.

Options take their value as `--plan CODE` or `--plan=CODE`. `<command> --help` prints the usage.

Titles and paths come from file names. The text output shows any control character in them, a
line break included, as `?`, so a name cannot move the cursor, rewrite earlier lines or add a line;
`--json` keeps them, escaped (`\u001b`, `\n`).

Exit code 0 from `remove` does not mean everything moved: the removal module skips single items
whose checks fail. Read `moved`, `deleted` and `skipped` (or the printed lists) every time.

The project rules (`node_modules`, `.venv`, build output) count a project as inactive when nothing
in it changed for 180 days, or 14 days in a git worktree; nvm's `.nvmrc` check uses the project
threshold (180 days by default), also in a git worktree. `scan` and `plan`
take `--stale-project-days <30-730>` and `--stale-worktree-days <7-365>`, the same limits as the
app's Settings; a value outside them, or not a whole number, is exit `2`. The summary JSON shows the
values it used in `thresholds` (`{ "staleProjectDays": 180, "staleWorktreeDays": 14 }`). A plan
keeps them in `staleProjectDays` and `staleWorktreeDays`, and `remove` scans again with the plan's
values (it takes no threshold flags itself). Today only Needs review rules use them, so they do not
change what a `plan --safe` contains. Unused apps: 180 days.

## Never suggest this (exclusions)

In the app, an item's details offer "Never suggest this item" (or "this project" for one
project's `node_modules` folders) and "Never suggest anything this rule finds". The app keeps them
in its settings file, `~/Library/Application Support/Mac Cleaner/settings.json`, and Settings ›
Never suggested lists them with "Suggest again". The command line reads the same file: it honours
and lists them, and adding and undoing happens only in the app, so the two never write the file
at once:

- `scan`, `scan --summary` and `scan --json` leave the hidden items out and say how many there are
  (`totals.hidden` in the summary, `hidden` in the full report).
- `plan --safe` never plans a hidden item. An `--exclude` for a hidden item is accepted.
- `remove --plan` skips a planned item that was hidden after the plan was made, with the reason
  "you chose never to have it suggested since the plan was made", and removes the rest.
- When the settings file exists but cannot be read, nothing is hidden: `scan` says so,
  `plan` and `remove` refuse (exit 3), since they could otherwise take an item you excluded.
- `exclusions list` shows them; `--json` gives `mac-cleaner.exclusions` version 1 with
  `exclusions: [{ kind: "finding" | "group" | "rule", id, title, displayPath, ruleId, ruleTitle,
  addedAt }]` and `error` (null, or why the file could not be read).

Exclusions only ever hide: they never add an item and never change what a rule or the removal
checks do.

## The removal flow

1. `scan --summary` shows what there is. Nothing changes.
2. `plan --safe` scans the Safe rules again and takes every Safe item that is **ready** (not
   waiting for an app to quit) and **moves to quarantine**. Items that the owning tool deletes
   for good (Docker build cache, uv cache, pnpm store) and Needs review items are never in a plan. `--exclude <id>`
   leaves an item out (IDs come from the summary). `--permanent` makes a plan that deletes the
   items for good instead (Safe items only; it cannot be undone, but frees the space at once).
   The plan gets a code such as `9B0M-G8EF`, derived from the scan time, the plan time, the
   rules version, the mode, the two inactivity thresholds and the exact item IDs and sizes.
3. `remove --plan <code>` refuses when:
   - the code is unknown, the plan file is damaged, or the plan was already used (a code works
     once: `remove` claims it with an exclusive `<code>.used` file once the fresh scan matches, so
     of two runs of one code only one removes, and editing the plan file does not make it usable
     again);
   - the plan is older than 15 minutes, or its creation time is in the future (checked when
     `remove` starts and again right before the claim, since the fresh scan can take minutes);
   - the plan's items, sizes, times, rules version, mode or thresholds were edited (the code no longer
     matches; display fields such as titles are not covered), or the rules changed;
   - a planned item is no longer found or is no longer the same kind of item (other list,
     rule version or removal kind). Make a new plan in that case.

   It then skips single items that wait now (their app runs again) or whose size moved by more
   than 10 % (at least 10 MB) since the plan, and says why. The plan file never supplies paths:
   `remove` scans again and hands the item IDs and that fresh scan, unchanged, to the core
   removal module, with a new context and system probe. The module checks every item once more
   right before it moves it: the rule finds it and it does not wait, the path checks, the same
   folder (device and inode), the exact size, file count and newest change since that fresh
   scan, and no open files (`lsof`; if `lsof` fails, nothing is removed). Each failed check
   skips that item with its reason, for example "It changed since the scan; scan again" or "A
   program has files open inside it; quit it first". An item that never left its place is
   listed as skipped with its reason; `failed: <reason>` is printed only where something may
   really be gone or misplaced (a deletion for good stopped part way, the move stopped halfway
   and the reason names the place where the item is, or another object reached the quarantine in
   the item's place and could not be taken out: it is recorded as not moved, is never restored or
   deleted by Mac Cleaner, and must be removed in Finder).
4. The output lists what moved (or was deleted), what was skipped and why, and the undo command
   (`restore <run-id>`). The undo command puts back only what that removal moved, and running it
   again changes nothing. When something now stands at an item's original place (a tool recreated
   its cache, say), restore leaves it exactly as it is and skips the item: "Something now stands at
   its original place (~/…); move it away, then restore again." Restore never puts an item into a
   folder macOS protects (another app's container, Safari, Mail, Documents, …) unless one of Mac
   Cleaner's rules takes items from there, and never creates folders there; such an item is
   skipped with the reason. An item that may go back into such a folder (a container, an iPhone
   backup, a folder in Desktop, Documents or Downloads) is restored only in the app, which shows its
   exact place and asks first; the command line skips it: "It goes back into a folder macOS protects
   (~/…); restore it in the app, which asks you first." Quarantined items stay
   restorable for 30 days and **still use their space until the quarantine is purged**. The CLI
   never purges on its own: once their retention is over, `quarantine purge --expired` deletes
   those Safe items for good (the app does the same at start). To free the space at once, use a
   `--permanent` plan.

There is no `--yes` or `--force`. Plans live in
`~/Library/Application Support/MacCleaner/cli-plans/<code>.json` (mode 0600), a folder the
deny-list protects; a plan is written and read only by identity from the home folder, so a link
another program puts there refuses `plan` and `remove` instead of being followed. Used and expired
plans stay there, marked; they hold IDs, sizes and display
text only. The code covers the scan time, the plan time, the rules version, the mode, the
thresholds and the item IDs and sizes, so an accidental edit of any of them makes the plan
unusable. The code is a checksum against mistakes, not a signature, and "works once" is a guard
against mistakes, not a security boundary: anyone who can edit your files could write a plan with
a matching code, or delete `<code>.used` and reset `usedAt`. `remove` still only moves Safe items
that a fresh scan finds ready.

The CLI refuses to run as root: it cleans the home folder of the user who runs it.

Numbers in the text output (sizes, counts, seconds) follow the terminal's locale (`LANG`,
`LC_ALL`): `1,234 files · 1.5 GB` in en-US, `1.234 files · 1,5 GB` in de-DE. The words stay
English.

## JSON output

Every JSON document has `schema` (its kind) and `schemaVersion`. A change that removes or
renames a field, or changes its meaning, raises `schemaVersion`; new fields may be added without
it. Sizes are bytes on disk. Times are ISO 8601 in UTC. Numbers inside text fields (facts,
warnings, reasons) are written in en-US (`1,234`, `1.5 GB`) whatever the terminal's locale.

### `scan --summary --json`: `mac-cleaner.summary`, version 1

The summary copies an allowlist of fields and replaces the home folder with `~` in every string,
so it never contains an absolute path inside the home folder. It holds no facts or environment
values; the messages of rules that failed (`errors`) are included with the home folder replaced.

```jsonc
{
  "schema": "mac-cleaner.summary",
  "schemaVersion": 1,
  "rulesVersion": 6,                 // example; bumped when the project's rule set changes
  "customRules": 2,                  // only when there are custom rules (rules written on this Mac)
  "scannedAt": "2026-11-27T14:55:15.764Z",
  "thresholds": { "staleProjectDays": 180, "staleWorktreeDays": 14 },   // the flags, or these defaults
  "totals": {
    "safe": {
      "items": 10, "bytes": 33900000000,
      "readyItems": 6, "readyBytes": 21000000000,          // not waiting
      "plannableItems": 5, "plannableBytes": 12900000000   // what `plan --safe` would take
    },
    "review": { "items": 30, "bytes": 228000000000, "paths": 41,   // never removed from the CLI
                "custom": { "items": 2, "bytes": 900000000 } },       // only with custom items: rules written on this Mac
    "reportOnly": { "items": 3, "bytes": 45100000000 },    // shown only; you remove them yourself (for example Docker data, the Trash, macOS installers)
    "system": { "items": 3, "bytes": 1600000, "paths": 20 }, // the System list, shown only
    "unusedApps": { "apps": 5, "bytes": 95200000000, "days": 180 },
    "hidden": { "items": 2, "bytes": 1200000000, "error": null } // "Never suggest this"; not in any list
  },
  "safe": [                          // largest first
    {
      "id": "package-caches/npm:.npm/_cacache",   // for plan --exclude
      "title": "npm cache",
      "path": "~/.npm/_cacache",     // null when the owning tool removes it
      "bytes": 10268770304,
      "sizeIsLowerBound": false,     // true when some entries could not be read
      "sizeUnknown": false,          // true when the size is not known (pnpm cannot say beforehand); bytes is then 0
      "removal": "quarantine",       // or "deleted-for-good" (never in a CLI plan)
      "ready": true,
      "waits": [],                   // why it waits, for example "Google Chrome is running; quit it first"
      "created": "2024-03-02T10:15:00.000Z", // when the folder itself was made; null when unknown or no path
      "updated": "2026-07-01T08:00:00.000Z"  // the newest change inside; null when unknown or no path
    }
  ],
  "system": [                        // the System list's rows, largest first; never removed by the CLI
    {
      "title": "Old logs in /private/var/log · 19 files",
      "path": "/private/var/log",   // system paths as they are, the home folder as ~; null for snapshots
      "bytes": 1576960,              // null when macOS does not report it (Time Machine local snapshots)
      "paths": 19
    }
  ],
  "notChecked": [{ "ruleId": "…", "message": "…" }],   // could not look (permission, tool missing)
                                                        // "skipped-folder": macOS did not answer for that folder
  "errors": [{ "ruleId": "…", "message": "…" }]        // refused or failed rules: please report
}
```

In `totals.review`, `items` counts what you decide on in the app: the `node_modules` folders of
one project (or worktree) are one item there, and so are its build folders or its `.venv`. `paths` counts every path; removal still checks
and moves each one on its own.

### `plan --safe --json`: `mac-cleaner.plan`, version 1

The same document is stored in the plan file, without `problems` and `hidden`.

```jsonc
{
  "schema": "mac-cleaner.plan",
  "schemaVersion": 1,
  "code": "9B0M-G8EF",               // null when nothing is ready (then no plan is stored)
  "createdAt": "…", "expiresAt": "…", // 15 minutes apart
  "scannedAt": "…",
  "rulesVersion": 6,
  "mode": "quarantine",              // or "permanent" (plan --permanent)
  "staleProjectDays": 180,           // --stale-project-days; remove scans with these again
  "staleWorktreeDays": 14,           // --stale-worktree-days
  "retentionDays": 30,               // null for permanent plans
  "items": [{ "id": "…", "title": "…", "path": "~/…", "bytes": 0, "ruleId": "…", "ruleVersion": 1 }],
  "totalBytes": 0,
  "notIncluded": [{ "id": "…", "title": "…", "bytes": 0, "sizeUnknown": false, "reason": "waits because …" }], // sizeUnknown as in the summary
  "usedAt": null,                    // set when remove used it
  "problems": {                      // output only: rules whose items are missing from the plan
    "notChecked": [{ "ruleId": "…", "message": "…" }],
    "errors": [{ "ruleId": "…", "message": "…" }]
  },
  "hidden": { "items": 2, "bytes": 1200000000 } // output only: "Never suggest this" items, never planned
}
```

### `remove --plan <code> --json`: `mac-cleaner.removal`, version 1

```jsonc
{
  "schema": "mac-cleaner.removal",
  "schemaVersion": 1,
  "code": "9B0M-G8EF",
  "mode": "quarantine",
  "runId": "…",                      // the quarantine run, for restore; null when nothing moved
  "aborted": "…",                    // only when nothing was removed for a reason that applies to all
  "moved": [{ "id": "…", "displayPath": "~/…", "bytes": 0 }],     // to quarantine
  "deleted": [{ "id": "…", "displayPath": "~/…", "bytes": 0 }],   // for good (permanent plans)
  "skipped": [{ "id": "…", "displayPath": "~/…", "reason": "…" }], // displayPath may be missing
  "movedBytes": 0,
  "deletedBytes": 0,
  "undo": "yarn mac-cleaner restore <run-id>"   // null when nothing went to quarantine
}
```

A refusal before any work (exit code 3) with `--json` prints
`{ "schema": "mac-cleaner.refusal", "schemaVersion": 1, "refused": true, "reason": "…" }`. Three
commands exit 3 with their own document instead: `remove` when the removal aborted as a whole
(`mac-cleaner.removal` with `aborted`), `restore` when nothing was restored
(`mac-cleaner.restore`), and `exclusions list` when the settings file could not be read
(`mac-cleaner.exclusions` with `error`).

### `quarantine list --json` and `restore --json`

`mac-cleaner.quarantine` holds `runs: [{ runId, createdAt, purgeAfter, mode, items: [{ id, n,
title, displayPath, bytes, state, group? }] }]` and `unrecorded` (folders in the quarantine without a
valid record). `group` (`{ id, title, displayPath }`) is there when the app removed a project's
`node_modules` folders together; `quarantine list` shows them as one entry, and `restore <run-id>
<group id>` puts all of them back. Older runs have no `group`. `state` is `moved` (in quarantine, restorable), `restored`, `purged`,
`purge-incomplete` (a purge deleted part of it, or stopped where it cannot tell how much it
deleted: what is left stays in the quarantine, cannot be restored, and is deleted again from the
app's Quarantine page), `pending` or `failed`. A purge that deleted nothing at all leaves the item
`moved`, restorable, with the reason "Not deleted for good: …; it is still in Quarantine". The text
list shows the runs that still have `moved` or `purge-incomplete` items. `mac-cleaner.restore` holds `runId`, `restored` (as
`moved` above), `replaced` (always `[]`: restore never moves aside what stands at an original
place, it skips the item; kept so the schema stays version 1) and `skipped`. `restore <run-id>`
takes only the items the removal moved; a "replaced on restore" entry that an older version made
comes back only when you name it by its number or ID. Restoring a run that was restored before
prints "Nothing was restored." and exits `0`.

### `quarantine purge --expired --json`: `mac-cleaner.purge`, version 1

`purged` (`[{ id, displayPath, bytes }]`, deleted for good), `purgedBytes`, and `skipped`
(`[{ id, displayPath, reason }]`: Needs review items, which wait for the user in the app, and
items a purge could not finish). Only runs past their `purgeAfter` date are touched.

### `stats --json`: `mac-cleaner.stats`, version 1

Computed on this Mac from the quarantine records and the action log (see the cleanup statistics spec,
`specs/20261128-130511-cleanup-statistics/`); nothing is sent anywhere, and there are no paths in it, so it is safe
to show.

- `freed.allTime`, `freed.thisMonth` (`{ bytes, items }`): what Mac Cleaner deleted for good
  (the text output says "Deleted"). Items purged from quarantine (after the retention, "delete
  for good", or a `--permanent` plan) and tool commands. This is not always space macOS shows as
  free: see `snapshotHold`. "This month" goes by the date it was deleted.
- `snapshotHold` (`{ since, bytes, items }` or `null`): a Time Machine local
  snapshot older than these deletions may still keep up to `bytes` of them on the disk, until the
  next backup or until macOS removes it.
- `measured` (`{ items, deletedBytes, freeGainBytes }`): for deletions with the
  volume's free space recorded right before and after, how much was deleted and how much more
  free space macOS reported (approximate).
- `freedBy` (`[{ how, bytes, items }]`): the all-time freed
  space by how it came back: `retention` (its time in quarantine was up), `chosen` (deleted for
  good from quarantine by you), `permanent` (a `--permanent` plan or the app's permanent mode),
  `tool` (a tool's own command), `unknown` (purged before this was recorded). Only the ways that
  freed something.
- `held` (`{ bytes, items }`): in quarantine, still using its space until it is purged
  (`quarantine purge --expired` once the retention is over, or the app at start).
- `trash.allTime`, `trash.thisMonth`: moved to the Trash (the app's Trash mode). Freed only when
  the Trash is emptied, which Mac Cleaner cannot see; never part of `freed`.
- `restored`: put back; never counted as cleaned.
- `months`: the last 12 calendar months, oldest first: `{ month: "YYYY-MM", freedBytes,
  trashBytes }`.
- `byList` (`safe`, `review`, `unknown`) and `byCategory` (`{ category, title, bytes, items,
  rules: [{ ruleId, title, bytes, items }] }`, biggest first): freed space only.
- `sources`: `{ manifests, logEvents, damagedLogLines }`. Damaged lines are skipped.
- `generatedAt`: when the numbers were computed (ISO date).

Sizes are the allocated sizes measured when each item was removed.

### `scan --json`: `mac-cleaner.scan`, version 1

The full report: `schema`, `schemaVersion`, `rulesVersion`, `customRules` (only when there are
custom rules), then the scanner's `ScanReport`
(`version`, `startedAt`, `finishedAt`, `findings`, `notChecked`, `nothingFound`, `errors`; see
`packages/core/src/scanner.ts`), `hidden` (`{ items, bytes, ids, error }`: the findings left out
by "Never suggest this") and `apps` (`AppEntry`, see
`packages/core/src/apps/inventory.ts`). A finding of a custom rule has `"origin": "custom"`. A
finding, or an app's data folder (`parts`), from a place macOS privacy protection guards
(`~/Library/Containers/…`, `~/Library/Group Containers/…`, `~/Library/Application Support/MobileSync`)
has `"privacyProtected": true`: in quarantine, other programs could read it (the app warns before
moving it; the command line never moves Needs review items). An app's data folder that may hold the only
copy of something (Docker Desktop's disk) says what it holds in `holds`. A finding with
`"countedElsewhere": true` (the same disk) shows its size, but no total adds it, because other items or
the Apps list already count it. A finding of Docker or Ollama lists in `cleanup` the commands the user
can run in Terminal (`id`, `group`, `title`, `command`, `effect`: `lists` or `deletes`, then what it
deletes, what stays, `asksFirst`, `getBack`, `warning`, and `frees` in bytes, `null` when unknown);
`cleanupNote` holds a step before them, or why there are none. Mac Cleaner never runs them, and the
text report shows them under the item. A
finding's `bytes` is a lower bound when `partial` is true (some parts could not be read or
measured; the text report shows `≥`). A finding whose size is not known has `"sizeUnknown": true`
and `bytes` 0 (the text report shows `unknown`): a tool that cannot say beforehand what it frees
(pnpm), Time Machine local snapshots, or a report item that could not be measured. It contains absolute paths and every fact the rules
checked: keep it on your Mac, out of the repository and out of chats.
