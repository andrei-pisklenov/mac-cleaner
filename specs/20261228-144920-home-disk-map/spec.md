# Feature Specification: Home, one map of the disk

**Feature Branch**: `claude/peaceful-elgamal-965369`

**Created**: 2026-12-28

**Status**: In progress (story 1 implemented)

**Input**: User description: "Home page ('one map'): replaces the Overview as the first tab. It shows
what fills the whole disk, in groups people recognise, each group's bar coloured by Safe to remove,
Needs review, Unused apps and Not suggested; cards for these four filter the list; clicking a row
shows what could be freed there and what it costs. Each folder counts once. Home removes nothing. The
last result shows at once with its date while a new one is measured. First step: a folder that macOS
holds up is skipped and listed as Not checked, the screen says what it waits for, and Stop works
right away."

## User Scenarios & Testing *(mandatory)*

### User Story 1 - A scan never hangs on one folder (Priority: P1)

The user starts a scan. macOS does not answer when the app reads one folder. The app says which
folder it is waiting for, skips it after a short time, lists it as "Not checked" and finishes. Stop
works at any moment, also while a folder does not answer.

**Why this priority**: a scan once stood still for minutes. Home reads many more folders than the
rules do, so without this one stuck folder could leave the first page empty. It is useful without the
rest and is delivered first, as a change of its own.

**Independent Test**: scan a fake home in which reading chosen folders never answers; check that the
scan ends, that the folders are named under "Not checked", that nothing in them is offered and that
Stop ends the scan at once.

**Acceptance Scenarios**:

1. **Given** a folder that does not answer, **When** the scan has waited 5 seconds, **Then** the
   progress names the folder and says the app is waiting for macOS.
2. **Given** a folder that has not answered for 20 seconds, **When** the limit passes, **Then** the
   scan skips it, goes on, and "Not checked" names it with the reason.
3. **Given** a skipped folder, **When** the report shows, **Then** nothing inside it is offered, and a
   rule whose answer depends on having seen it reports "not checked" instead of offering an item.
4. **Given** a scan that waits for a folder, **When** the user presses Stop, **Then** the scan ends
   within 1 second and earlier results stay.
5. **Given** a folder that is slow but answers within the limit, **When** the scan ends, **Then** the
   report is the same as if it had answered at once.

---

### User Story 2 - See what fills the disk (Priority: P1)

The user opens the app and lands on Home. The page says how much of the disk is used and lists what
fills it, largest first, in groups with everyday names. The rows add up to the used space: what was
not measured is a row of its own.

**Why this priority**: this is the overview the app lacks. The findings lists only show what may go,
not where the space went.

**Independent Test**: measure a fake home with known sizes in several groups; check each group's
size, the order, that no file counts in two groups, and that all rows add up to the used space.

**Acceptance Scenarios**:

1. **Given** a finished measurement, **When** the user opens Home, **Then** it shows the used space,
   one bar for the whole disk and one row per group, largest first, with "Not measured" last.
2. **Given** projects with `node_modules` folders, some in git worktrees, **When** Home shows,
   **Then** one row has their total and says how much of it is in worktrees, whether or not a rule
   offers them.
3. **Given** installed Steam games, **When** the user opens the Games row, **Then** it names the
   largest games with their sizes.
4. **Given** system folders the app may read, **When** Home shows, **Then** "System data" has their
   size, marked "≥" when parts could not be read, and names its largest parts.
5. **Given** space the app cannot measure (macOS itself, protected folders, other users, snapshots),
   **When** Home shows, **Then** "Not measured" holds it and says that it is calculated and what it
   can contain.
6. **Given** a home folder with files in no known group, **When** Home shows, **Then** "Other files"
   holds them and links to Large folders.

---

### User Story 3 - See how much of it could go (Priority: P1)

After a scan, the headline says "up to N could be freed". Four cards split the used space into Safe to
remove, Needs review, Unused apps and Not suggested. Every group's bar uses the same four colours.
Clicking a card shows only the groups with space of that kind.

**Why this priority**: it joins the overview with the estimates today's Overview gives, which the
user wants to keep.

**Independent Test**: scan a fake home with items of each kind, including an unused app whose cache is
also a Safe item; check the cards, the bars, the filter and that the cache counts once.

**Acceptance Scenarios**:

1. **Given** a finished scan and measurement, **When** Home shows, **Then** the four cards add up to
   the used space, and the headline is the sum of the first three.
2. **Given** a folder that is a Safe item and also data of an unused app, **When** the cards show,
   **Then** it counts only under Safe to remove.
3. **Given** Safe items that wait for an app to quit, **When** the Safe card shows, **Then** it says
   how much is ready now.
4. **Given** the user clicks a card, **When** the list updates, **Then** it shows only groups with
   space of that kind, ordered and labelled by that amount; clicking again shows all groups.
5. **Given** a card is chosen, **When** the user wants the items, **Then** a link opens the matching
   list (Safe to remove, Needs review, or Apps and folders with its Unused filter).
6. **Given** the Trash and other report-only items, **When** the cards show, **Then** they count
   under Not suggested, which says how much the user can remove themselves.

---

### User Story 4 - Know what to do about a group (Priority: P2)

The user clicks a group. The row opens and shows its largest parts, what could be freed there, what
that costs, and where to do it: a link to the items, or advice where the app offers nothing.

**Why this priority**: "143 GB of games" helps only when the next step is clear.

**Independent Test**: open a group with items, one without a rule and "Not measured"; check
the parts, texts and links, and that no removal button exists on the page.

**Acceptance Scenarios**:

1. **Given** a group with items, **When** the user opens it, **Then** each kind of item shows its
   amount, what happens after removal, and a link that opens it in its list.
2. **Given** `node_modules` in active projects, **When** the user opens that group, **Then** it says
   why the rest is not suggested (used within the threshold) and links to that setting.
3. **Given** games, **When** the user opens the group, **Then** it advises uninstalling in Steam and
   checking first that saves are synced, and says that this space is not in the "up to" total.
4. **Given** the user's own files (Pictures, Documents and similar), **When** the user opens the
   group, **Then** it says they are the user's files and never suggested.
5. **Given** any group, **When** it is open, **Then** nothing on Home removes, moves or selects items.

---

### User Story 5 - Something useful at once (Priority: P2)

Measuring takes minutes. Home shows the last result with its date as soon as the app opens, also
after a restart, and keeps it while a new one is measured.

**Why this priority**: a first page that is empty for minutes would feel broken.

**Independent Test**: measure a fake home, restart the app, check that the last map shows with its
date; start a new scan and check that the old map stays until the new one is ready.

**Acceptance Scenarios**:

1. **Given** no earlier result, **When** the user opens Home, **Then** it explains that scanning only
   reads, shows the used and free space, and offers "Scan this Mac".
2. **Given** an earlier result, **When** the app starts, **Then** the groups and sizes show with
   "Measured <date>", and the split asks for a new scan, because items are offered only from a scan
   of this session.
3. **Given** the user starts a scan on Home, **When** the cleanup scan ends, **Then** the lists and
   the first three cards fill in, marked "still measuring", while the map goes on with its progress.
4. **Given** the user presses Stop while the map is measured, **When** it stops, **Then** the
   finished cleanup results stay, and so does the previous map with its date.
5. **Given** a removal, restore or new exclusion, **When** the user returns to Home, **Then** cards
   and bars follow it without a new measurement.

### Edge Cases

- Many folders do not answer, in one rule or across several: the scan's total extra wait is limited
  (FR-006), and a folder skipped once is not waited for again.
- macOS asks for permission to a folder (Desktop, Documents, Downloads) and waits for the user: the
  progress says so; without an answer the folder is skipped, and a new scan reads it.
- A folder answers after it was skipped: the late answer is ignored in this scan.
- A busy Mac makes a healthy folder exceed the limit: it is not checked, never offered; the next scan
  tries again.
- Copied files that share storage on disk make the measured sizes exceed the used space: "Not
  measured" shows zero, the page says that sizes overlap, and no share goes above 100 %.
- An item's size comes from its tool (Docker): it counts in that tool's group, never beyond the
  group's size.
- An item of unknown size adds nothing; the card says that some sizes are unknown.
- A size with unread parts shows "≥", also in the group's total.
- Without Full Disk Access the map still shows; what it cannot read is in "Not measured", and
  the existing note offers to open System Settings.
- Items hidden with "Never suggest this" count under Not suggested.
- A group with no space is not shown.
- The map was measured before the latest cleanup scan: a group's coloured part never exceeds the
  group's size, and both dates show.
- Colour is never the only sign: each card and opened row names the kinds in words.
- The kept result is missing, damaged or a link: Home starts as on the first run.
- A folder on another disk is not entered or counted.

## Requirements *(mandatory)*

### Functional Requirements

**Folders that do not answer**

- **FR-001**: Every read of a scan or measurement that asks macOS about a folder or file (listing it,
  its size and dates, its real location) MUST have a limit of 20 seconds. After it the folder MUST be
  skipped, the work MUST go on, and the folder MUST be named as not checked.
- **FR-002**: After 5 seconds without an answer, the progress MUST name the folder waited for, with
  `~` for the home folder.
- **FR-003**: Stop MUST end a scan or measurement within 1 second, also while folders do not answer.
- **FR-004**: Nothing in a skipped folder MAY be offered. A rule that needs a complete view MUST
  report not checked when a skipped folder makes its view incomplete, also when that folder lies outside
  the places the rule cleans. Exception: the `node_modules` and build output rules (Needs review) keep
  offering projects they could check completely when the search for projects skipped a folder, with the
  warning that a project in it may still need the item, as they do for folders without permission.
- **FR-005**: Reads that never answer MUST NOT keep other folders from being read, later scans from
  running, or the app from being used and quit. This includes looking for an item again right before
  its removal; an item whose folder does not answer then MUST be skipped.
- **FR-006**: A folder skipped once MUST NOT be waited for again in the same scan, by any rule, the
  app list or the map. All waits of one scan for such folders together MUST NOT exceed 60 seconds;
  after that, a folder that does not answer within 1 second MUST be skipped.

**The map**

- **FR-007**: Home MUST replace the Overview as the first page and MUST be the page the app opens on.
- **FR-008**: Home MUST show the used space of the home folder's disk (total minus free) and, when
  macOS reports purgeable space, how much of the used space that is, so that it agrees with "Your
  disk" in the sidebar.
- **FR-009**: Home MUST measure the home folder, the Applications folders, `/Library`,
  `/private/var` and Homebrew's folder `/opt/homebrew`, reading metadata only and as the user, never
  as an administrator. It MUST NOT enter a folder on the deny-list, in the home folder or outside it,
  or a synced folder. Protected folders that may be sized without listing their contents (photo and
  music libraries, `.git`) MUST count by their size.
- **FR-010**: The groups MUST be: `node_modules`, Projects (git repositories without their
  `node_modules`), Games, Applications (with their data), Docker, AI models, Developer caches and tools, Other caches, Pictures, Music and movies, Documents and
  downloads, Trash, Mac Cleaner's quarantine, System data, Other files, and Not measured.
- **FR-011**: Every measured file MUST count in exactly one group: the most specific one that
  matches, by a fixed, documented order. Other files MUST hold what matches none.
- **FR-012**: Not measured MUST be the used space minus all other groups, never below zero, and MUST
  be labelled as calculated.
- **FR-013**: Groups MUST be listed largest first, with Not measured last, each with name, size and a
  bar on one common scale.
- **FR-014**: The `node_modules` row MUST show the total of all such folders in projects and the part
  in git worktrees.
- **FR-015**: Groups MUST be recognised by documented locations or folder names; the app MUST NOT open
  files for this. The one exception is the small `.git` pointer file of a worktree, which the project
  rules already read to tell a worktree from a repository.

**What could go**

- **FR-016**: Used space MUST be split into Safe to remove, Needs review, Unused apps and Not
  suggested. Every byte MUST count once, in that order of precedence.
- **FR-017**: The headline MUST be the sum of the first three, worded "up to". Items waiting for an
  app MUST count, and the Safe card MUST show how much is ready now.
- **FR-018**: Report-only items MUST count under Not suggested, which MUST say how much of it the user
  can remove themselves. Items counted elsewhere (Docker's disk) MUST add nothing.
- **FR-019**: The sidebar's sizes for Safe to remove and Needs review MUST leave out report-only items
  too, so that one name never shows two sizes. The lists still show those items with their own section
  totals. Where the Unused apps card is smaller than the apps' own sizes because an item already
  counts as Safe or Needs review, the card MUST say so.
- **FR-020**: Unused apps MUST count only data that clearly belongs to the app, as in the app
  inventory. It MUST leave out data that may exist nowhere else and that Remove app leaves unticked
  (Docker's disk), and apps whose last use is unknown.
- **FR-021**: Each card MUST filter the list and show whether it is chosen; one card at most is
  chosen. The chosen card MUST offer a link to its list.
- **FR-022**: An opened group MUST show its largest parts (up to 10), the amounts by kind, what
  happens after removal, and a link to the items or, without items, advice or the reason why nothing
  is suggested.
- **FR-023**: Home MUST NOT offer any removal, and MUST NOT tick items in the lists.
- **FR-024**: Advice MUST be written by hand per group and MUST NOT call space removable that no rule
  covers.

**Scanning and the kept result**

- **FR-025**: "Scan" on Home MUST run the cleanup scan, then the map. A scan started on another page
  MUST run the cleanup scan only; Home MUST then show the new split on the last map.
- **FR-026**: Only one scan or measurement MUST run at a time, Large folders included.
- **FR-027**: The last map MUST be kept across restarts and shown with its date until a newer one is
  complete. Files removed since MUST NOT count in it, also after a new scan or a restart. A stopped or failed map MUST NOT replace it.
- **FR-028**: The kept map MUST hold only the date, the used space, group sizes, names and sizes of
  parts, and the number of folders not checked; never an absolute path. It MUST stay in the app's own
  data folder, written as its other data files are.
- **FR-029**: The split MUST come only from a scan of this session, and MUST follow removals,
  restores and exclusions at once.
- **FR-030**: Home MUST keep from the Overview: the Full Disk Access note, the cleanup statistics
  line, the scan's outcome, Not checked, and "Checked, nothing found".
- **FR-031**: Home MUST be usable with the keyboard and a screen reader, and in light and dark.

### Key Entities

- **Disk map**: used space, date, groups, and how many folders were not checked.
- **Group**: name, size, whether the size is a lower bound, whether it is calculated, largest parts,
  advice.
- **Part**: a named piece of a group (a game, a project, an app) with its size.
- **Split**: for the disk and for each group, the bytes in each of the four kinds.
- **Skipped folder**: its `~` path and why it was not checked.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: With 10 folders that never answer, spread over several rules and the map, a scan ends at
  most 90 seconds later than without them, and 100 % of them are named as not checked.
- **SC-002**: Stop ends a scan within 1 second in every tested state.
- **SC-003**: The four cards add up to the used space within rounding, and so do the rows, unless
  sizes overlap (shared copies), which the page then says.
- **SC-004**: In a fixture with overlapping items and apps, no byte counts twice.
- **SC-005**: With an earlier result, Home shows it within 1 second of the window opening.
- **SC-006**: From Home, the user reaches the items behind any of the first three cards in two clicks.
- **SC-007**: On a real Mac, at least 90 % of the space measured in the home folder is in a named
  group, not in Other files.
- **SC-008**: Scanning and measuring change zero files outside the app's own data folder.

## Assumptions

- Without administrator rights and with the deny-list, parts of the system stay unread (such as
  `/System` and `/private/var/db`), so System data is a lower bound and the rest is in Not measured.
  Other users' files and `/usr/local` are not measured either.
- Measuring `/Library`, `/private/var` and `/opt/homebrew` only shows their size; nothing in them
  becomes a candidate for removal through this feature.
- Games means Steam's library in the home folder in this version. Other stores can follow when their
  locations are documented.
- The 5 and 20 second limits are starting values, to be checked against a busy Mac while building.
- Temporary system files can take very long to measure; their size may be a lower bound.
- Measuring took 4 to 6 minutes for a 488 GB home folder; the map's walk is expected to take about as
  long. Whether it can share its walk with Large folders is for the plan.
- The cause of the stuck scan of 2026-12-28 is not proven. User Story 1 handles any folder read that
  does not answer, whatever the cause.
- The command line gets User Story 1, because it uses the same scanner; it gets no map.
- No new cleanup rule, for games or anything else, is part of this feature.
- When built, this changes the [read-only scanner](../20261127-111504-read-only-scanner/spec.md)
  (FR-016, SC-006 and its edge cases, with User Story 1), [Large folders](../20261204-165329-large-folders/spec.md)
  and [guarded removal](../20261127-160314-guarded-removal/spec.md) (User Story 1), the
  [findings report](../20261127-141652-findings-report/spec.md) (the Overview: FR-001 to FR-003; the
  sidebar's sizes: FR-009; the note's place: FR-010) and the
  [app inventory](../20261127-152045-app-inventory/spec.md) (FR-009); each is updated in the same
  commit as the code.
