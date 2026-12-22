# Implementation Plan: Findings report

**Branch**: none (built before Spec Kit) | **Date**: 2026-12-16 | **Spec**: [spec.md](./spec.md)

**Note**: written after the fact. It records the design as built; decisions are in
[research.md](./research.md).

## Summary

The main process runs the [scanner](../20261127-111504-read-only-scanner/plan.md), keeps the
latest report and sends the window a view of it with display paths only. The window holds one scan
state for every tab: the Overview summarises the report, the Safe and Needs review lists show rows
(single findings or groups) in three sections with a details panel, and every findings tab can
start and stop the scan. Full Disk Access is probed on start and with every scan.

## Technical Context

**Language/Version**: TypeScript 6.0 (`strict`, ESM); React in the renderer; Electron 45

**Primary Dependencies**: React, Electron (`ipcMain`, `shell`, `clipboard`), `@mac-cleaner/core`

**Storage**: none. The latest report lives in the main process (`ScanService`) until the next scan

**Testing**: Vitest for main-process and renderer helpers; `yarn smoke`; Playwright `_electron`
end-to-end tests in the hidden window on a fixture home

**Target Platform**: macOS desktop app

**Project Type**: desktop app (Electron main, preload, sandboxed renderer)

**Performance Goals**: the report shows as soon as the scan ends; no extra disk reads in the window

**Constraints**: the window gets no absolute paths and no Node; every request is checked in main
and refers to items by ID; links open only when a rule lists them

**Scale/Scope**: hundreds of findings (690 on a developer Mac on 2026-12-04), 42 rules

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Principle | How the built design meets it | Result |
|---|---|---|
| I. Scanning only reads | The window starts a scan through `scan()` only; the Overview says "Scanning only reads" and "nothing was changed"; no removal button shows before a report exists. | PASS |
| III. Protected data is never offered | The report shows only what the scanner allowed. The Full Disk Access probe touches protected places to learn whether it may: it lists `~/Library/Safari`, `~/Library/Mail`, `~/Library/Messages` and `/Library/Application Support/com.apple.TCC` and opens and closes `TCC.db`; it reads no file content, keeps no names and offers nothing from them. | PASS |
| IV. Removal is guarded | The lists only show and select; removal goes through the dialogs of [guarded removal](../20261127-160314-guarded-removal/plan.md) by finding ID. | PASS |
| V. Explain every item | The details show why, after removal, facts, waits, warnings, sources with their kind (or "No source" with the reasoning), the evidence section, location, last change, removal and rule with version; partial sizes show "≥", unknown sizes "Size unknown"; "Not checked" and "Checked, nothing found" are listed; Full Disk Access is explained. (PLAN.md promised an "about" label for clones; it was never built, and the constitution was worded to match on 2026-12-16.) | PASS |
| VI. Real home is never a test subject | Smoke and end-to-end tests scan a fixture home with the isolated probe. The Full Disk Access check probes `app.getPath('home')`, the real home, also in those runs: it only lists folders and opens and closes one file, and answers a question about the app's permission on this Mac. | PASS, with that note |
| VII. Open, local, built from source | `assertTrusted()` on every IPC call; `toFindingView()` sends `displayPath` only; `revealFinding` and `copyCommand` look the item up by ID in the latest report (exclusions applied), the command comes from the rule; `openSource` accepts only URLs in `sourceUrlAllowlist(rules)` and `https://`; the System Settings URL is a constant. | PASS |

## Design

**Main process** (`apps/desktop/src/main/scanService.ts`, `index.ts`):

- `ScanService.run()`: one scan at a time (`busy`), a new system probe and `ScanContext` per scan,
  `scan()` and `checkFullDiskAccess()` in parallel, then the app inventory; progress
  `{ phase: 'rules' | 'apps', done, total, current }` over `scan:progress`. Results: `done`,
  `cancelled`, `busy` or `failed` (message with `~`).
- `IPC.scan` answers `busy` while Large folders measures (both walk the disk).
- `reportView()` applies the exclusions on every read and maps findings with `toFindingView()`:
  `removal` is `quarantine`, `permanent` (tool command) or `report`; `command` for report-only
  rules, `toolCommand` for command rules; group noun from the rule's `memberNoun`
  (`nouns.ts`); problems get the rule's title.
- `fullDiskAccess.ts`: probes `~/Library/Safari`, `~/Library/Mail`, `~/Library/Messages`
  (listed), `~/Library/Application Support/com.apple.TCC/TCC.db` (opened and closed) and
  `/Library/Application Support/com.apple.TCC` (listed). Any readable probe: `granted`; else any
  `EPERM`: `denied`; else `unknown` (`EACCES` and `ENOENT` prove nothing).
- `openFullDiskAccessSettings` opens
  `x-apple.systempreferences:com.apple.preference.security?Privacy_AllFiles`.

**Renderer** (`apps/desktop/src/renderer/src/`):

- `hooks/useScan.ts` (used by `App.tsx`): one `ScanState` (`model/scan.ts`: `idle`, `running`,
  `done`, `cancelled`/`failed` with the previous report); a second start is ignored; a `busy`
  answer restores the earlier state with an alert; removed IDs are filtered out of the shown report.
- `components/ScanControls.tsx`: `ScanButton` ("Scan this Mac", "Scan again", "Stop scan"),
  `ScanProgressCard`, `ScanOutcome` / `ScanOutcomeLine`, `ListScanState` (the "No scan yet" card).
  Used by `pages/Overview.tsx`, `pages/FindingList.tsx` and `pages/AppsList.tsx`;
  `pages/LargeFolders.tsx` has a link that calls `scan.start`.
- `pages/Overview.tsx`: the Full Disk Access note (only for `denied`), progress, the statistics line,
  the three cards, "Not checked" (not checked and errors), "Checked, nothing found".
- `pages/FindingList.tsx`: rows split by `removal` and `blockedBy` into ready, waiting and by-tool
  sections, each sorted by `entriesOf()`. The same component shows the System list.
- `pages/FindingInspector.tsx`: the details of a finding or a group; `SOURCE_KIND` labels.
- `model/findings.ts`: `sizeLabel()` for "≥" and "Size unknown", and the Removal line, the row
  note and the tooltips as named functions.
- `model/groups.ts`: `entriesOf()` (one row per group, largest first, a group of one stands alone),
  `attribute()` (each text once, with the items it applies to); `model/nouns.ts`: `countOf()` with
  the group noun.
- `components/Sidebar.tsx`: list totals and the unused-apps count as badges.
- `model/format.ts`: `evidenceLabel()` turns the evidence link into "docs/rules-evidence.md, section N".

**Contracts**: the part of the preload API this feature uses is in
[contracts/report-ui.md](./contracts/report-ui.md).

## Project Structure

### Documentation (this feature)

```text
specs/20261127-141652-findings-report/
├── spec.md
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/report-ui.md
└── checklists/requirements.md
```

### Source Code (repository root)

```text
apps/desktop/src/
├── shared/api.ts                 # ScanReportView, FindingView, ScanProgress, ScanResult, IPC names
├── preload/index.ts              # window.macCleaner
├── main/
│   ├── ipc/                      # IPC handlers through one trusted handle(): app.ts (info, openSource, openFullDiskAccessSettings), scan.ts (scan, cancelScan, revealFinding, copyCommand)
│   ├── scanService.ts            # ScanService, toFindingView(), sourceUrlAllowlist(); ~ in messages (core's scrubHome)
│   ├── fullDiskAccess.ts         # probes and classification
│   └── nouns.ts                  # group nouns
└── renderer/src/
    ├── App.tsx                   # pages, dialogs and list actions
    ├── hooks/useScan.ts          # scan state, report shown
    ├── pages/Overview.tsx
    ├── pages/FindingList.tsx     # Safe, Needs review (and System) lists
    ├── pages/FindingInspector.tsx # their details
    ├── model/groups.ts           # rows and attribution
    ├── model/findings.ts         # sizes and removal texts
    ├── components/ScanControls.tsx # scan from every tab
    ├── components/Sidebar.tsx    # list badges
    └── model/format.ts
apps/desktop/e2e/scan.spec.ts
```

Tests: `apps/desktop/src/main/scanService.test.ts`, `fullDiskAccess.test.ts`,
`apps/desktop/src/renderer/src/model/groups.test.ts`, `findings.test.ts`, `scan.test.ts`.

**Structure Decision**: the report lives in the desktop app only; the command line prints its own
report ([command line](../20261127-160114-command-line/spec.md)). The main process owns the
report and the window only renders the view of it, as Principle VII requires.
