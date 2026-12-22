# Feature Specification: Findings report

**Feature Branch**: none (built before Spec Kit); in the first version, later extended with one
row per project, groups that name their items and a scan from every findings tab

**Created**: 2026-11-27

**Status**: Implemented

**Input**: Retroactive specification of the built feature (2026-12-16), from `docs/PLAN.md`
section 2 (sorting and filters line), section 3a (source kinds shown in the details), section 4.6
(first bullet, the user-facing part) and milestone M1 (the overview, both lists with item details
and evidence, Full Disk Access onboarding, and the paragraph on starting a scan from every
findings tab).

## User Scenarios & Testing *(mandatory)*

### User Story 1 - See what a scan found at a glance (Priority: P1)

The user opens the app, starts a scan on the Overview and sees how much is safe to remove, how much
needs review and how much unused apps take, when the scan ran, how long it took, and that nothing
was changed. Rules that could not look and rules that found nothing are listed too.

**Why this priority**: the Overview is the first thing a user sees; it decides whether they go on.

**Independent Test**: scan a fake home and compare the Overview's totals with the findings.

**Acceptance Scenarios**:

1. **Given** no scan yet, **When** the user opens the Overview, **Then** it explains what a scan
   checks, that scanning only reads and what happens to chosen items, with a button to scan.
2. **Given** a finished scan, **When** the user looks at the Overview, **Then** it shows the time
   of the scan, its duration and "nothing was changed", and three cards: Safe to remove (total,
   ready now, how many items wait for an app to quit, what the Trash holds), Needs review (total,
   how much the user can choose, how much is shown only) and Unused apps.
3. **Given** rules that could not look or failed, **When** the scan ends, **Then** a "Not checked"
   card names each rule with its reason, failures marked as errors.
4. **Given** rules that found nothing, **When** the scan ends, **Then** a folded "Checked, nothing
   found (N)" section lists them.

---

### User Story 2 - Understand each item before deciding (Priority: P1)

The user opens Safe to remove or Needs review and sees the items largest first (or ordered by
their dates, see [created and updated dates](../20261219-182526-finding-dates/spec.md)), split into those
ready now, those waiting until an app quits, and those removed by their own tool or shown only.
Selecting an item shows everything needed to decide.

**Why this priority**: the app's promise is to explain every item; without it the lists are just
paths.

**Independent Test**: select a Safe, a Needs review, a waiting and a report-only item on a fake
home and check each details panel.

**Acceptance Scenarios**:

1. **Given** an item, **When** the user selects it, **Then** the details show its size and file
   count, why it is safe (or listed), what happens after removal, what was checked on this Mac, the
   proof, its location, when it was created and updated, how it is removed, and its rule with
   version.
2. **Given** an item that waits, **When** it is shown, **Then** its row says why it waits, it has no
   checkbox, and the details repeat the reasons under "Waits".
3. **Given** an item with warnings, **When** it is selected, **Then** they are under "Before you
   remove".
4. **Given** a rule with sources, **When** the proof is shown, **Then** each source is a link with
   its kind (official docs, project source code, vendor forum) and the evidence section is named;
   **given** a rule without a source, **Then** "No source" and the rule's reasoning are shown.
5. **Given** a report-only item with a command, **When** it is selected, **Then** the command is
   shown with a Copy button and the note that the app never runs it.
6. **Given** an item without a checkbox, **When** the pointer rests on the checkbox's place,
   **Then** it says why: shown only, waits until an app quits, removed on its own from its details,
   you run the command yourself, or, for a report-only item without a command (the Trash, a macOS
   installer), "Shown only; you remove it yourself" as its row says.

---

### User Story 3 - Items that belong together are one row (Priority: P2)

Findings of one rule that belong together (one project's folders, all old crash reports) are one
row with the count of their items, the total size and one checkbox. The details list each item.

**Why this priority**: a workspace can have dozens of folders; one decision per project is how the
user thinks about it.

**Independent Test**: scan a fake home with a two-folder workspace and check that it is one row
named "… · 2 folders" with one checkbox.

**Acceptance Scenarios**:

1. **Given** a group, **When** it is shown, **Then** the row counts its items with the rule's noun
   ("3 folders", "12 reports") and its size is the sum.
2. **Given** a group, **When** it is selected, **Then** facts shared by all items are shown once,
   each warning or wait reason once with the items it applies to unless it applies to all, and each
   item with its own size and facts.
3. **Given** a group with one item, **When** it is shown, **Then** it looks like any single item.
4. **Given** a group, **When** its details show, **Then** they name its items with the rule's noun
   ("Reports", "each report"), and the Removal line lists the same choices as the list's buttons
   (Safe: Move to Trash, Move to Quarantine or Delete for good).

---

### User Story 4 - Know what could not be checked (Priority: P2)

Without Full Disk Access, macOS hides some places. The app says so on the Overview, opens the right
page of System Settings, and still scans what it can, listing the rest as not checked.

**Why this priority**: an honest report includes its blind spots.

**Independent Test**: classify probe outcomes for granted, refused and unknown access.

**Acceptance Scenarios**:

1. **Given** access is refused, **When** the Overview shows, **Then** a note says some places cannot
   be checked yet (iPhone backups, the Trash, many app containers) with "Open System Settings".
2. **Given** a rule stopped by a protected folder, **When** the scan ends, **Then** it is under
   "Not checked" with a hint that Full Disk Access may help.

---

### User Story 5 - Scan from any findings tab (Priority: P2)

Safe to remove, Needs review, Apps and folders and System each have a scan button in their
toolbar and, before the first scan, a card that starts one. A running scan shows its progress and a
Stop button on that tab. Large folders' "run a scan" note starts it too.

**Why this priority**: a user who opens a list first should not have to go back to the Overview.

**Independent Test**: open Safe to remove before any scan, start the scan from its card, and see
the items appear on the same tab.

**Acceptance Scenarios**:

1. **Given** no scan yet, **When** the user opens a findings tab, **Then** it shows "No scan yet",
   what a scan puts into this list, and "Scan this Mac"; no removal buttons are shown.
2. **Given** a running scan, **When** the user is on any findings tab, **Then** it shows what the
   scan checks now ("Rule 3 of 42 · reading only", then "App N of M") and "Stop scan".
3. **Given** a scan was stopped or failed, **When** earlier results exist, **Then** they stay, with
   a line saying the scan was stopped (nothing was changed) or failed.

### Edge Cases

- A second scan is asked for while one runs: nothing new starts; one scan state for all tabs.
- A scan is asked for while Large folders measures: the earlier view stays and an alert says to try
  again when it has finished.
- The scan cannot start or fails: the app never stays on "running"; it says what happened.
- A list is empty after a scan: "Nothing was found in this list."
- A size with unreadable entries, or a report item the rule could measure only in part, shows
  "≥"; a tool or System item that cannot be sized beforehand, or a report item whose size could
  not be measured at all (a macOS installer, unavailable simulators), shows "Size unknown".
- Access cannot be decided either way: no note is shown.
- Items removed since the scan leave the lists, the sidebar counts and the Overview cards at once;
  the next scan has fresh numbers.
- Items a removal skipped stay in the lists, unticked, and their row says why until the next scan.
  An item that failed partway stays the same way, and its row says it did not finish, that part
  of it may be gone and to scan again.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: The Overview MUST show, before the first scan, what scanning does and that it only
  reads; after a scan, its time, duration and that nothing was changed.
- **FR-002**: The Overview MUST show cards for Safe to remove, Needs review and Unused apps with the
  totals in US1, each opening its list.
- **FR-003**: The Overview MUST list rules not checked and rule errors with their rule title and
  message, and rules that found nothing in a folded section with their count.
- **FR-004**: The Safe and Needs review lists MUST show items largest first (by default; Size,
  Created and Updated headers reorder each section, see [created and updated dates](../20261219-182526-finding-dates/spec.md)) in three sections: ready
  now (Safe) or "You can choose" (Needs review), "Waits until an app quits", and "Removed by its own
  tool" (or shown only); each section header MUST give its total size (and its item count, and
  each section can be closed: see [collapsible list sections](../20261219-222529-list-collapsible-sections/spec.md)).
- **FR-005**: Each row MUST show title, location (or the command, or why it waits), a chip for
  "Waits", "Tool deletes" or "Report only", the size, and when it was created and updated.
- **FR-006**: The details MUST show what FR-010 of the
  [scanner](../20261127-111504-read-only-scanner/spec.md) carries: size and files, wait reasons,
  warnings, why, after removal, facts checked on this Mac, proof (sources with their kind, or
  reasoning when there is none), the evidence section, location, created and updated, how it is removed
  and the rule with its version, plus "Show in Finder" for paths.
- **FR-007**: Report-only items with a command MUST offer Copy; the app MUST NOT run that command.
- **FR-008**: Findings of one group MUST be one row with the item count in the rule's noun, the
  total size and one checkbox; the details MUST list every item and attribute warnings and facts.
- **FR-009**: The sidebar MUST show each list's total size and the number of unused apps after a
  scan.
- **FR-010**: The app MUST check Full Disk Access on start and with every scan; when refused, the
  Overview MUST explain it and open the Full Disk Access page of System Settings. The scan MUST run
  without it and list what it could not read as not checked. Settings MUST show the same state as
  the Overview: granted, not granted, could not be checked (unknown), or checking while it is read.
- **FR-011**: Safe to remove, Needs review, Apps and folders and System MUST each start a scan from
  their toolbar and, before the first scan, from a card; a running scan MUST show its progress and
  Stop on that tab.
- **FR-012**: Only one scan MUST run at a time, never during a Large folders measurement.
- **FR-013**: A stopped or failed scan MUST keep the earlier results and say what happened.
- **FR-014**: The window MUST get display paths with `~` only; showing in Finder and copying a
  command MUST go by item ID; only links that a rule lists MUST open.
- **FR-015** (2026-12-19, [custom rules](../20261219-185945-custom-rules/spec.md)): An item of a
  custom rule MUST show a Custom chip before its title (single and group rows) and an Origin line
  in its details: "Written on this Mac; not reviewed by the Mac Cleaner project".
- **FR-016** (2026-12-20, [mac-region-formats](../20261220-214112-mac-region-formats/spec.md)): Numbers and dates in the window MUST
  follow the Mac's region, with English words.

### Key Entities *(include if feature involves data)*

- **Report view**: the latest scan as the window sees it: time, duration, rule count, findings,
  hidden totals, not checked, nothing found, errors, Full Disk Access state, apps.
- **Finding view**: one item as shown (display path only, how it is removed, its command).
- **Row**: one finding, or the findings of one group with their total.
- **Scan state**: idle, running with progress, done, stopped or failed (with the earlier report).
- **Full Disk Access state**: granted, refused or unknown.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: After a scan, every Safe and Needs review item is reachable in two clicks from the
  Overview (card, then row), and every list in one click from the sidebar.
- **SC-002**: 100% of items show why, after removal and proof (sources or reasoning).
- **SC-003**: A scan can be started from each of the four findings tabs and the Overview.
- **SC-004**: No absolute path of the home folder reaches the window (the smoke test checks it).
- **SC-005**: A workspace's folders are one row with one checkbox (end-to-end test).

## Assumptions

- Selecting items and removing them (checkboxes, list buttons, dialogs) is
  [guarded removal](../20261127-160314-guarded-removal/spec.md); the cleanup line on the Overview is
  [cleanup statistics](../20261128-130511-cleanup-statistics/spec.md); Apps and folders and unused
  apps are [app inventory](../20261127-152045-app-inventory/spec.md); the System list's content is
  [System list](../20261204-163144-system-list/spec.md); "Never suggest this" and the hidden note
  are [exclusions](../20261204-164216-exclusions/spec.md); "Your disk" in the sidebar is
  [disk space indicators](../20261204-191657-disk-space-indicators/spec.md).
- The lists have no filters by category or owner app; they are ordered by size, created or updated
  ([created and updated dates](../20261219-182526-finding-dates/spec.md)).
- Full Disk Access is tied to the app's signature; how it survives rebuilds is in
  [docs/architecture.md](../../docs/architecture.md).
