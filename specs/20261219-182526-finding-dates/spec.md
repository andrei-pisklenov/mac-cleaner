# Feature Specification: Created and updated dates, sortable lists

**Feature Branch**: none (a work branch, merged)

**Created**: 2026-12-19

**Status**: Implemented

**Input**: User description: "For all the findings, can we add dates when it was created/last
updated? and click to date should switch between absolute/relative dates? Idea: I want to know that
some node_modules folder has no changes for a few months, for me it is an indicator that it could be
deleted already. Also idea, maybe we can add created/updated as columns to our lists? so user will
be able to order by size/created date/updated date?" Answers in this session: every list (Safe to
remove, Needs review, System, Large folders, the data folders of Apps and folders, the command
line's summary); Created is when the item itself was made, Updated the newest change of anything
inside; relative by default, a click on any date switches every date and the choice is remembered.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - See how old each item is (Priority: P1)

The user opens Safe to remove, Needs review or System and sees on every row when the item was
created and when anything in it last changed, for example "Created 2 years ago · Updated 5 months
ago". A project's `node_modules` that nobody touched for months stands out without opening it. The
details of the item show both dates too, and a group (one project's folders, old crash reports)
shows the oldest Created and the newest Updated of its items, with each item's own dates in the
item list.

**Why this priority**: the age of an item is the strongest hint the user has that it can go; today
it is only in the details, as "Last change", and only as a date.

**Independent Test**: scan a fake home whose items have known creation and change times and check
each row, each details panel and a group.

**Acceptance Scenarios**:

1. **Given** a finished scan, **When** the user looks at a row in Safe to remove, Needs review or
   System, **Then** the row shows Created and Updated for that item.
2. **Given** an item is selected, **When** its details show, **Then** they show Created and Updated
   in place of the former "Last change".
3. **Given** a group of three folders, **When** its row shows, **Then** Created is the oldest of the
   three and Updated the newest; **When** it is selected, **Then** each folder in the details shows
   its own two dates.
4. **Given** an item without a path (a tool's own command, a Time Machine snapshot) or with an
   unknown date, **When** it shows, **Then** that date reads "Unknown", never a date far in the past.

---

### User Story 2 - Order a list by size, created or updated (Priority: P1)

Each findings list has a header with Size, Created and Updated. A click on a header orders the
list by that column; a second click reverses it. Largest first stays the default. The order applies
inside each section of the list (ready now or "You can choose", waits until an app quits, removed by
its own tool or shown only), so a waiting item never moves among the ready ones.

**Why this priority**: the user wants to find the items nothing changed for the longest, the same
way the list already finds the largest.

**Independent Test**: on a fake home, click Updated and check that each section lists the oldest
change first; click again and the newest is first; click Size and the largest is first again.

**Acceptance Scenarios**:

1. **Given** a list, **When** it opens, **Then** it is ordered largest first and the Size header
   shows that it orders the list, descending.
2. **Given** the list is ordered by size, **When** the user clicks Updated, **Then** each section
   lists the item with the oldest change first, and the header shows Updated, ascending.
3. **Given** the list is ordered by Updated, ascending, **When** the user clicks Updated again,
   **Then** the newest change comes first.
4. **Given** the list is ordered by Created or Updated, **When** some items have no date, **Then**
   they come last in either direction.
5. **Given** a column the user picked, **When** they switch to another list or scan again, **Then**
   each list keeps its own order for as long as the app runs, and starts largest first after a
   restart.

---

### User Story 3 - Relative or absolute dates, one click (Priority: P2)

Dates read "3 months ago" by default. A click on any date switches every date of this feature in
the app to the absolute form ("Sep 12, 2026") and a second click switches back. Hovering a date
shows the other form. The choice is remembered when the app starts again.

**Why this priority**: relative dates answer "how old" at a glance; the exact day matters when
comparing with something the user remembers.

**Independent Test**: click one date, check that every date on the screen and on the other lists
changed form, restart the app on the same settings and check the form stayed.

**Acceptance Scenarios**:

1. **Given** the app never stored a choice, **When** a list shows, **Then** its dates are relative.
2. **Given** relative dates, **When** the user clicks any date, **Then** every Created and Updated date
   in the app shows absolute, and clicking does not also select or open the row.
3. **Given** the user chose absolute dates, **When** the app starts again, **Then** dates show
   absolute.
4. **Given** any date, **When** the user hovers it, **Then** a tooltip shows the other form.

---

### User Story 4 - Dates in Large folders and in an app's data folders (Priority: P2)

Every folder row in Large folders shows Created and Updated, and the folder list can be ordered by
Size, Created and Updated like the findings lists. In Apps and folders, each data folder of an app
in its details shows its Created and Updated.

**Why this priority**: the same question ("is this old?") applies to space no rule covers and to an
app's leftovers.

**Independent Test**: measure a fake home in Large folders, check both dates on each row and order
by Updated; open an app with two data folders and check their dates.

**Acceptance Scenarios**:

1. **Given** Large folders was measured, **When** the user looks at a folder row, **Then** it shows
   Created and Updated, and the selected folder's details show both.
2. **Given** Large folders, **When** the user clicks Updated, **Then** the subfolders are ordered
   oldest change first; the row of loose files and protected folders without dates stay last.
3. **Given** an app with data folders, **When** the user opens its details, **Then** each data
   folder shows Created and Updated.

---

### User Story 5 - Dates on the command line (Priority: P3)

`yarn mac-cleaner scan --summary` shows each Safe item's Updated date next to its size, and the
summary's JSON and the full `scan --json` carry Created and Updated for each item as dates, so an
agent can tell the user what has not changed for months.

**Why this priority**: the agent flow shows the user the Safe items; their age helps the user
decide which to leave out.

**Independent Test**: run the summary on a fake home and check the dates in its text and JSON.

**Acceptance Scenarios**:

1. **Given** a scan, **When** the summary prints, **Then** each Safe item line ends with its
   Updated date, or "updated unknown" when there is none.
2. **Given** `--json`, **When** the summary is written, **Then** each Safe item has `created` and
   `updated` as ISO dates, or `null` when unknown; the full report's findings carry `created` next
   to `newestChange`.

### Edge Cases

- The file system cannot tell a creation time (some network or non-APFS disks report none or the
  epoch): Created is unknown.
- A creation time later than the newest change inside (a folder copied or restored keeps old file
  times): both are shown as they are; nothing is inferred from it.
- A date in the future (a wrong clock): the relative form says "in the future"; the absolute form
  shows the date.
- An empty folder: Updated is the folder's own change time.
- A group whose items have no dates at all: both are unknown.
- A relative date less than a day old reads "today".

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: The scan MUST record for every path item when the item itself was created (its birth
  time) and keep recording the newest change of anything inside as Updated; a time the file system
  does not give MUST be recorded as unknown.
- **FR-002**: Every row of Safe to remove, Needs review and System MUST show Created and Updated; a
  group's row MUST show the oldest Created and the newest Updated of its items.
- **FR-003**: The details of an item MUST show Created and Updated in place of "Last change"; a
  group's details MUST show each item's own dates.
- **FR-004**: These lists MUST have Size, Created and Updated headers; a click on one MUST order
  every section of the list by it, a second click MUST reverse the order, and the active header and
  direction MUST be visible. Size starts descending, Created and Updated start ascending (oldest
  first).
- **FR-005**: Items with an unknown date MUST come after all items with a date, in both directions.
  Ties MUST be ordered largest first.
- **FR-006**: Each list MUST keep its own order while the app runs; the default after a start MUST
  be largest first.
- **FR-007**: Dates MUST show relative by default; a click on a date MUST switch every Created
  and Updated date in the app between relative and absolute; hovering MUST show the
  other form; the choice MUST be stored with the app's settings and survive a restart.
- **FR-008**: A click on a date MUST NOT select, tick or open the row it is in.
- **FR-009**: Large folders MUST show Created and Updated on each folder row and in the folder's
  details, and MUST order its subfolders by Size, Created or Updated as in FR-004 and FR-005.
- **FR-010**: Apps and folders MUST show Created and Updated for each data folder in an app's
  details.
- **FR-011**: The command line summary MUST show each Safe item's Updated date; the summary JSON
  MUST carry `created` and `updated` for each Safe item, `null` when unknown; `scan --json` MUST
  carry `created` next to its existing `newestChange` (the Updated date).
- **FR-012**: An unknown date MUST read "Unknown" and MUST NOT be shown or ordered as old.
- **FR-013**: Reading the dates MUST NOT add a second walk of any folder: Created comes from the
  item's own metadata, which the scan already reads, and Updated from the walk the scan already
  does.

### Key Entities *(include if feature involves data)*

- **Item dates**: Created (when the item itself was made) and Updated (newest change inside), each
  a date or unknown; carried by findings, an app's data folders and Large folders entries.
- **Sort order**: a column (Size, Created, Updated) and a direction, kept per list while the app
  runs.
- **Date form**: relative or absolute; one setting for the whole app, stored with the settings.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: On a fake home with a `node_modules` folder unchanged for 200 days among newer items,
  ordering Needs review by Updated puts it first in its section in one click.
- **SC-002**: 100% of path items in the three findings lists, Large folders and app data folders
  show both dates or "Unknown".
- **SC-003**: One click on any date changes the form of every date on every list, and the form
  survives a restart (end-to-end test).
- **SC-004**: A scan with the dates takes no measurably longer than without them (no extra walk).

## Assumptions

- Created is the macOS birth time of the item itself (a folder's own creation), not of its oldest
  file. For a `node_modules` folder it is when it was first installed; Updated covers later
  installs.
- Updated is what the scan measures today as "Last change" (the newest modification time of
  anything inside). It is not the time the item was last read or used; macOS does not record that
  reliably.
- The Apps list itself keeps its columns (App, Last opened, Status, With data) and its order by
  size; only its data folders get dates. Its Last opened column already shows both the date and
  "N days ago" and keeps that form.
- Times of events (when a scan ran, quarantine runs, the cleanup statistics) keep their current
  form; the date form applies to item dates only.
- The removal guard's checks (device, inode, size, file count, newest change) do not change; the
  creation time is shown only.
- The sort order is not stored across restarts; the date form is.
- Relates to the [findings report](../20261127-141652-findings-report/spec.md) (whose assumption
  "sorting is by size only" this feature replaces), [Large folders](../20261204-165329-large-folders/spec.md),
  the [app inventory](../20261127-152045-app-inventory/spec.md) and the
  [command line](../20261127-160114-command-line/spec.md).
