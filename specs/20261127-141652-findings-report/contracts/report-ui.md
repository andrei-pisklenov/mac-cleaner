# UI contract: the report's part of the preload API

The window reaches the main process only through `window.macCleaner`
(`apps/desktop/src/shared/api.ts`, `apps/desktop/src/preload/index.ts`). These calls serve the
report; the types are in [data-model.md](../data-model.md). Every handler first checks that the
request came from the app's own window (`assertTrusted`).

| Call | Answer | Main process checks |
|---|---|---|
| `info()` | `AppInfo`: the Node version (checked by the smoke test), `rulesVersion`, `fullDiskAccess`, `disk` | probes Full Disk Access now |
| `scan()` | `ScanResult`: `done` with the report, `cancelled`, `busy`, or `failed` with a message (`~` for home) | `busy` while a scan runs or Large folders measures |
| `cancelScan()` | nothing | stops the running scan, if any |
| `onScanProgress(listener)` | unsubscribe function; `ScanProgress` per rule, then per app | sent only while the window exists |
| `revealFinding(id)` | `true` when shown in Finder | string of at most 1,000 characters; a finding or app part of the latest report, exclusions applied |
| `copyCommand(id)` | `true` when copied | the command of a report-only finding in the latest report, taken from the rule |
| `openSource(url)` | `true` when opened | the URL is one a rule lists and starts with `https://` |
| `openFullDiskAccessSettings()` | nothing | opens a fixed System Settings URL |

Removal, exclusions, statistics, Large folders and disk space use other calls of the same API;
see their specs.
