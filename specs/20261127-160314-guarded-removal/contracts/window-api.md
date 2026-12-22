# Contract: removal calls of the window API

The window reaches removal only through the typed preload API (`window.macCleaner`, declared in
`apps/desktop/src/shared/api.ts`; IPC channels `removal:*`). The main process validates every
call again (`apps/desktop/src/main/removalService.ts`) and trusts only IDs; field shapes are in
[data-model.md](../data-model.md). Paths never travel to the window; texts come back with `~` for
the home folder.

| Call | Does | Refused when |
|---|---|---|
| `remove(request)` | Removes findings of the latest scan in the request's mode; Needs review items in a run of their own | Not a valid request; no scan yet; a tool command named with anything else; `permanent` or a tool command without `irreversible: true` |
| `removeApp(request)` | Removes a whole app and the ticked data folders | Not a valid request; then everything the core checks (see spec FR-023, FR-024) |
| `quarantine()` | Lists runs, newest first, with items, held bytes, and unrecorded folders | Never; an unreadable quarantine lists nothing |
| `restore(runId, items?)` | Restores the run's items (all moved items when `items` is left out; since [restore-safety](../../20261219-235718-restore-safety/spec.md) only the items the removal moved) | Run ID not plain; item numbers not positive integers |
| `purge(selection, typed)` | Deletes the selected items for good, Needs review and partly deleted ones included, reason `chosen` | Selection not valid (see data model); typed word not `delete` |
| `onRemovalProgress(listener)` | Progress of `remove` and `purge`: phase (`checking`, `moving`, `deleting`, `running`), done, total, title | - |
| `history()` | The last 300 action log lines, newest first; damaged lines skipped | Never; no log gives an empty list |
| `settings()`, `saveSettings(value)` | Read and save settings; `retentionDays` outside 7, 14, 30, 60, 90 falls back to 30 | - |

`remove`, `removeApp`, `restore` and `purge` wait in one queue and run one at a time. After each of
them the main process pushes fresh disk space and held space to the window (see
[disk-space-indicators](../../20261204-191657-disk-space-indicators/spec.md)).

The command line reaches the same core module through confirmed plans; its contract is
[docs/cli.md](../../../docs/cli.md).
