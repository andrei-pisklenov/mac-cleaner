# Feature Specification: Exclusions ("Never suggest this")

**Feature Branch**: none (built before Spec Kit); built together with Large folders

**Created**: 2026-12-04

**Status**: Implemented

**Input**: Retroactive specification of the built feature (2026-12-16), from PLAN.md §3a "Rules for
rules", second bullet (from "Users can only narrow"), and the exclusions bullet of M4; the
exclusions sentences of deletion-design.md Principle 2 (from "The latest scan is read with the
user's exclusions") are covered here for what the user sees and left to guarded removal for the
mechanics.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Hide one item or one project for good (Priority: P1)

An item keeps coming back that the user wants to keep (a cache they rely on, a project they will
open again). From the item's details they choose "Never suggest this item", or "Never suggest this
project" for one project's folders, and it is not suggested again.

**Why this priority**: without it, every scan shows the same items the user has already decided
on, and a list full of known items hides the new ones.

**Independent Test**: scan a fake home, hide the npm cache from its details, check it is gone from
the list and still on disk, then bring it back with Undo.

**Acceptance Scenarios**:

1. **Given** an item in any list, **When** the user clicks "Never suggest this item", **Then** it
   leaves the list at once, a notice says "It will not be suggested again" with Undo, and the list
   header says how many items and bytes the user has hidden, with a link to Settings.
2. **Given** the notice, **When** the user clicks Undo, **Then** the item is back in the list.
3. **Given** one project's folders shown as one row, **When** the user clicks "Never suggest this
   project", **Then** all of the project's folders leave the list, and other items of the same
   rule stay.
4. **Given** a hidden item, **When** the user looks on disk, **Then** nothing has changed.

---

### User Story 2 - Hide everything one rule finds (Priority: P2)

The user does not want a kind of item at all (for example old installers in Downloads). From any
item's details they choose "Never suggest anything this rule finds".

**Why this priority**: one choice instead of hiding many items one by one, and it also covers
items the rule finds later.

**Independent Test**: hide a rule; none of its items appears in the next scan's lists; other rules
are unchanged.

**Acceptance Scenarios**:

1. **Given** items of a rule, **When** the user hides the rule, **Then** none of its items is shown,
   now or after later scans, and the notice says nothing this rule finds will be suggested again.

---

### User Story 3 - Change one's mind in Settings (Priority: P2)

Settings › Never suggested lists everything the user hid, with what it was, where, which rule and
since when, and a "Suggest again" button for each.

**Why this priority**: a choice "for good" needs a visible way back, also weeks later.

**Independent Test**: hide an item, open Settings from the list's link, click "Suggest again", and
see the item back in its list.

**Acceptance Scenarios**:

1. **Given** hidden entries, **When** the user opens Settings, **Then** each is listed with its
   title, kind (item, project, everything this rule finds), path when it has one, rule and date.
2. **Given** an entry, **When** the user clicks "Suggest again", **Then** it leaves the list and the
   items it hid are back in the latest scan's lists; with none left, Settings says "Nothing is hidden".
3. **Given** an entry for an item or rule that no longer exists, **When** the user clicks "Suggest
   again", **Then** it is removed all the same.

---

### User Story 4 - Hidden means never removed, also on the command line (Priority: P1)

A hidden item is never removed, even when a request still names it, and the command line honours
the same choices.

**Why this priority**: an item the user said to leave alone must never be taken by a later click,
an old plan or an agent.

**Independent Test**: hide an item, then send the app a request to remove it and to show it in
Finder; both are refused. In the CLI, hide an item after making a plan; `remove --plan` skips it.

**Acceptance Scenarios**:

1. **Given** an item hidden after the scan, **When** a removal request names it, **Then** it is
   skipped, the skip is logged, and nothing moves; "Show in Finder" for it does nothing.
2. **Given** hidden items, **When** the user runs `scan`, `scan --summary` or `scan --json`,
   **Then** they are left out and counted.
3. **Given** hidden items, **When** the user runs `plan --safe`, **Then** none is planned, and an
   `--exclude` naming one is accepted.
4. **Given** a plan made before an item was hidden, **When** the user runs `remove --plan`, **Then**
   that item is skipped with "you chose never to have it suggested since the plan was made" and the
   rest is removed.
5. **Given** hidden entries, **When** the user runs `exclusions list`, **Then** they are listed with
   their IDs, and the output says to change them in the app's Settings.

### Edge Cases

- A target the latest scan does not hold (an unknown ID) or an unknown kind: refused with an error.
- The same target hidden twice: one entry, with the newer date.
- The settings file exists but cannot be read or is not valid JSON: the command line hides nothing,
  says so in `scan`, and refuses `plan` and `remove`; the app starts with default settings and no
  exclusions, without saying so, and its next save of settings or exclusions replaces the file.
  (Changes with [data-files-no-links](../20261221-122204-data-files-no-links/spec.md): a settings file that is a link or a second name of
  another file is never read or replaced; it counts as unreadable, and every save is refused with
  a message naming it.)
- A damaged or hand-edited file: only well-formed entries are kept, once per kind and ID, at most
  2,000, with texts of at most 1,000 characters.
- A test run of the app on the real home folder (screenshots) never changes the exclusions.
- Apps in Apps and folders cannot be hidden; exclusions apply to findings only.
- A System item or rule can be hidden like any other finding.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: The details of every finding MUST offer "Never suggest this item" (or "this project"
  for a group's row, whatever the group is; see T001 in [tasks.md](./tasks.md)) and "Never suggest
  anything this rule finds".
- **FR-002**: An exclusion MUST name one finding, one group or one rule. What it records (title,
  path with `~`, rule, rule title, date) MUST come from the latest scan or the rules, never from
  the window; targets not in the latest scan MUST be refused.
- **FR-003**: Exclusions MUST only leave findings out. They MUST never add an item or change what a
  rule or the removal checks do.
- **FR-004**: Exclusions MUST be applied every time the latest scan is read: the lists, the counts
  and sizes in the sidebar and headers, links from other views, "Show in Finder", "Copy command"
  and every removal request.
- **FR-005**: Each list MUST say how many items and bytes the user hid in it, with a link to Settings.
- **FR-006**: Right after hiding, a notice MUST offer Undo.
- **FR-007**: Settings MUST list every exclusion, newest first, with "Suggest again", which MUST
  always work, also for targets that no longer exist.
- **FR-008**: Exclusions MUST be stored with the app's settings in the app's own data folder and
  count at once, without a new scan.
- **FR-009**: The command line MUST read the same exclusions and MUST NOT change them: `scan` leaves
  hidden items out and counts them, `plan --safe` never plans one, `remove --plan` skips an item
  hidden after the plan, and `exclusions list [--json]` lists them.
- **FR-010**: When the stored exclusions cannot be read, the command line MUST hide nothing, say
  so, and refuse `plan` and `remove`.
- **FR-011**: The stored exclusions MUST be treated as untrusted: malformed entries dropped,
  duplicates dropped, at most 2,000 entries, texts at most 1,000 characters.

### Key Entities *(include if feature involves data)*

- **Exclusion**: kind (item, project/group, rule), the ID it matches, title, path with `~` (none for
  rules and items without a path), rule ID and rule title, and when it was added.
- **Hidden count**: per list, how many findings and bytes the exclusions leave out of the latest scan.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: A hidden item appears in 0 lists and 0 removal results of later scans, in the app and
  in the command line, until the user chooses "Suggest again".
- **SC-002**: Hiding or suggesting again changes 0 files of the user's.
- **SC-003**: The user can hide an item in one click from its details and undo it in one click.
- **SC-004**: Every exclusion can be found and undone in Settings.

## Assumptions

- Adding and undoing happens in the app only, so the app and the command line never write the file
  at the same time (decision 2026-12-04).
- No user-written or downloaded rules exist: users can only narrow what the rules find.
- How a removal request for a hidden item is checked and logged is part of
  [guarded removal](../20261127-160314-guarded-removal/spec.md); the CLI's formats are in
  `docs/cli.md` ([command line](../20261127-160114-command-line/spec.md)).
- Large folders links a folder to its finding only while that finding is not hidden
  ([large folders](../20261204-165329-large-folders/spec.md)).
