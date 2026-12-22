# Research: Findings report

Decisions behind the report, moved from `docs/PLAN.md` (sections 2, 3a, 4.6 and milestone M1)
and taken from the code where the docs were silent.

## Proof next to every item

- **Decision**: the details show each source with its kind (`official`, `source-code`, `forum`,
  shown as "Official docs", "Project source code", "Vendor forum"), so the user sees how strong
  the proof is (PLAN section 3a); a rule without a source shows "No source" and its reasoning; the
  evidence section in `docs/rules-evidence.md` is named.
- **Rationale**: "Explain every item" (Principle V); a link alone does not say whether it is the
  vendor's word or a forum answer.
- **Alternatives considered**: none recorded.

## Order of the lists

- **Decision**: lists are sorted by size, largest first (PLAN section 2), inside three sections:
  ready (or "You can choose"), waiting until an app quits, and removed by its own tool or shown
  only.
- **Rationale**: waiting and tool-command items cannot be ticked with the others; keeping them
  apart keeps the selectable total honest.
- **Not built**: PLAN section 2 also named filters by category and owner app. The lists have none;
  only Apps and folders has filters (its own spec).

## One row per group

- **Decision** (2026-11-29): the `node_modules` folders that install from one lockfile are one row
  with one tick; each folder stays its own finding, checked and moved on its own
  (rules-evidence.md section 30). Generalised to any rule's groups.
- **Decision** (2026-12-04): all old crash reports are one row with one tick, counted as reports
  ("Old crash reports · 12 reports"): a rule may name what its group's items are (`memberNoun`).
- **Rationale**: one decision per project; dozens of rows for one workspace hide everything else.

## Full Disk Access

- **Decision**: Full Disk Access is required to see Containers, Mail-adjacent data and iOS backups.
  The app checks for it on start and explains how to grant it; without it, it scans what it can and
  marks the rest "not checked" (PLAN section 4.6).
- **How it is detected**: several protected places are tried, because not every Mac has all of
  them (the per-user privacy database is gone on recent macOS versions, Mail may never have been
  opened). Any readable place proves access; macOS refuses protected places with `EPERM`, while
  `EACCES` is a plain Unix permission problem and `ENOENT` means the place does not exist, so
  neither proves anything. Files are only opened and closed, folders only listed.
- **Alternatives considered**: none recorded.

## A scan from every findings tab (2026-12-04)

- **Decision**: Safe to remove, Needs review, Apps and folders and System have a Scan button in
  their toolbar and, before the first scan, a card that starts one; the running scan shows the
  Overview's progress card and Stop on that tab. Large folders' "run a scan" note is a link that
  starts it. One scan at a time, one scan state.
- **Rationale**: a user who opens a list first should not be sent back to the Overview.
- **Decision**: a scan never runs during a Large folders measurement, because both walk the disk;
  the window says so and keeps what it showed.

## The window sees no paths

- **Decision**: the window gets display paths with `~`; showing in Finder, copying a command and
  removal refer to items by ID, looked up in the latest report with the exclusions applied; only
  URLs that a rule lists may be opened.
- **Rationale**: the window is the least trusted part (Principle VII); the smoke test checks that
  no absolute path leaks.
