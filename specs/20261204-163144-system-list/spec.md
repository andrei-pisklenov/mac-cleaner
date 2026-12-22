# Feature Specification: System list, report only

**Feature Branch**: none (built before Spec Kit)

**Created**: 2026-12-04

**Status**: Implemented

**Input**: Retroactive specification of the built feature (2026-12-16), from PLAN.md §2 (table row
"System"), §3 "System (report only in v1; built 2026-12-04)", the System sentence of M1 and the
System bullet of M3, and the System list's part of §4.1 (its folders are never a candidate).

## User Scenarios & Testing *(mandatory)*

### User Story 1 - See what takes space outside the home folder (Priority: P1)

The user opens the System view and sees what the scan found in folders that need an admin
password: old system log archives, launch jobs whose program is gone, and how many Time Machine
local snapshots the startup disk holds. Each item explains why it is listed, what removing it would
mean and how the user could do it; Mac Cleaner itself removes none of them.

**Why this priority**: these are common questions ("what is in /Library?", "why is my disk fuller
than Finder says?"), and the answer has to come without any risk to the system.

**Independent Test**: scan with a fixture folder standing for `/` that holds rotated logs and launch
jobs; the System view lists them with no checkbox and no removal button.

**Acceptance Scenarios**:

1. **Given** `system.log` and its archives `system.log.0.gz` and `system.log.1.gz` in
   `/private/var/log`, **When** the scan finishes, **Then** the System view shows one row "Old logs
   in /private/var/log" with the two archives; the log in use is not listed. A single archive in a
   folder shows as its own row, under its file name.
2. **Given** a launch daemon in `/Library/LaunchDaemons` whose program path does not exist, **When**
   the scan finishes, **Then** it is listed with its label, the missing program, where it was read
   from, and how to unload and delete it yourself.
3. **Given** Time Machine local snapshots, **When** the scan finishes, **Then** one item shows their
   number, the oldest and newest date, "Size unknown", and that macOS frees the space by itself.
4. **Given** any System item, **When** the user looks at the list, **Then** it has no checkbox,
   the list has no removal buttons, and its details say "Shown only. Removing it needs an admin
   password; Mac Cleaner does not do that".

---

### User Story 2 - The command line reports the same, and never removes it (Priority: P2)

An agent or a user on the command line gets the System list's totals and rows from the summary,
marked as shown only.

**Why this priority**: the agent flow must be able to tell the user about these items without ever
offering them.

**Independent Test**: build a summary from a report with two System archives in one folder; the
totals and the one row match the app's grouping, and no plan ever contains them.

**Acceptance Scenarios**:

1. **Given** System findings, **When** the user runs `scan --summary`, **Then** the System line
   says how many items and bytes, outside the home folder, needing an admin password, shown only.
2. **Given** System findings, **When** the user runs `plan --safe`, **Then** none of them is in it.

---

### User Story 3 - System items cannot be removed, whatever is asked (Priority: P1)

Even a request that names a System item directly, with every confirmation and every mode, removes
nothing.

**Why this priority**: report only is a promise; a window bug or a forged request must not break it.

**Independent Test**: ask the removal step to remove a System item in each mode with all
confirmations, both directly and through the app's own request handling; the file stays.

**Acceptance Scenarios**:

1. **Given** a System item, **When** removal is asked for it in quarantine or permanent mode with
   the typed `delete` and its warnings acknowledged, **Then** it is skipped with "It is shown only;
   you remove it yourself" and the file is still there.

### Edge Cases

- A log archive or launch job owned by another user (shared `/Library/Caches`): never listed; such a
  launch job counts as not judged.
- A launch job whose program is a bare command name, lies under `/Volumes`, is in a folder the scan
  may not enter, or is given only as a program inside an app bundle: not judged. Unreadable job
  files are counted, never called missing. The "nothing found" note says how many were not judged.
- A launch job folder that exists but cannot be listed: "not checked", naming the folder, unless
  the other folder holds a job whose program is missing (those are listed). Missing job folders:
  "nothing found".
- An active log, a compressed file without a number, a cache file or versioned name that only ends
  in digits, anything one folder down, or a link: never listed as an archive.
- `tmutil` missing or failing: the snapshot item is "not checked"; no snapshots: "nothing found".
- None of the three log folders readable: "not checked"; some unreadable: the note names them.
- The System folders themselves (`/Library/Caches`, `/Library/Logs`, `/Library/Application
  Support`, `/Library/LaunchAgents`, `/Library/LaunchDaemons`, `/private/var/log`) are never items.
- On a fake home (automated tests of every kind) the System rules read a fixture folder and ask
  nothing about this Mac, so no real snapshots or system files appear.
- The user can hide a System item or rule with "Never suggest this"
  ([exclusions](../20261204-164216-exclusions/spec.md)).

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: The app MUST have a System view, with the list's total size in the sidebar, that shows
  findings from folders outside the home folder, largest first.
- **FR-002**: System items MUST be report only: no checkboxes, no removal buttons, a "Shown only"
  group, and the removal text of FR-004 in their details.
- **FR-003**: The removal step MUST refuse every System item in every mode and with any confirmation,
  in the app and on the command line.
- **FR-004**: Each System item MUST state why it is listed, what happens after removal (how the user
  could remove it, and that it needs an admin password), what was checked on this Mac, and its
  source.
- **FR-005**: The System list MAY show files owned by the system (root) or by the user, never files
  of another user. Everything else the scanner checks (no links, inside the rule's folders, same
  disk, not denied) still applies.
- **FR-006**: The Time Machine item MUST show the number of local snapshots on the startup disk and
  the oldest and newest date, with the size marked unknown.
- **FR-007**: Old log archives MUST be only files directly in `/Library/Caches`, `/Library/Logs` and
  `/private/var/log` named like the archives macOS's log rotation makes (a `.log` or `.out` name,
  a number, optionally compressed), never the active logs; the archives of one folder form one
  row (a folder with a single archive shows that archive as its row).
- **FR-008**: Launch jobs MUST be listed only from `/Library/LaunchAgents` and
  `/Library/LaunchDaemons` when their program (the declared program, else the first program
  argument) is an absolute path that does not exist.
- **FR-009**: The command line MUST show the System list in `scan` and give its totals (items,
  bytes, paths) and rows, grouped as the app groups them, in `scan --summary`; plans MUST never
  include System items.
- **FR-010**: Automated tests MUST be able to point the System rules at a fixture folder that
  stands for `/`.

### Key Entities *(include if feature involves data)*

- **System finding**: a finding of the System list: title, path (none for snapshots), size, facts,
  why, after, risk, sources, report-only action; log archives grouped per folder.
- **System root**: the folder that stands for `/` for the System rules: `/` on a Mac, a fixture
  folder in tests.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: 0 System items can be removed through the app or the command line, in any mode
  (automated tests).
- **SC-002**: 0 files of other users are listed.
- **SC-003**: 0 active logs are listed as archives (fixture tests with active logs next to archives).
- **SC-004**: Every System item tells the user in its details how they could remove it themselves.

## Assumptions

- Removing System items through the macOS admin prompt is a later feature (PLAN M3); its
  constraints are in [plan.md](./plan.md). Until then the user removes them, as each item says.
- Orphan data in `/Library/Application Support` and `/Library/Updates` is out of scope (researched,
  not built; see [research.md](./research.md)).
- The rules and their evidence are in the generated `docs/rules.md` and `docs/rules-evidence.md`
  sections 28, 31, 32 and 34; this spec does not repeat them.
- Scanning, path checks and the deny-list are specified in the
  [read-only scanner](../20261127-111504-read-only-scanner/spec.md); the lists' layout in the
  [findings report](../20261127-141652-findings-report/spec.md).
