# Feature Specification: Calmer removal confirmation dialogs

**Feature Branch**: none (a work branch, merged)

**Created**: 2026-12-19

**Status**: Implemented

**Input**: User description: "The confirmation dialog looks too ugly and overloaded. We need to
improve it, show only important information, and hide in expand/collapse or in tooltips all the
optional info." The dialog shown was step 1 of 2 for Needs review items going to the Trash: ten
large cards, each with its path, every warning in full (one with a list of 89 package names), its
own "I understand" tick, and the same "These are your own downloads…" text repeated for every
installer, under a four-line Trash warning. The user chose to group items that share a warning
under that warning, and to give the Remove app dialog the same tidy-up. Amends the confirmation
dialogs of the [guarded removal](../20261127-160314-guarded-removal/spec.md) feature (User Story
3, User Story 7, FR-006, FR-023); what the dialogs ask for and what the app checks stay as they
are. Amended on 2026-12-19 (User Story 1, FR-011): step 1 goes on with the ticked items only, the
user's answer to "I can't remove one selected item"; each item that moves still needs its own
tick.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Read each warning once (Priority: P1)

The user ticks Needs review items and presses Move to Quarantine or Move to Trash. Step 1 lists
the items grouped by the warning they share: the warning shows once, in full, and under it one
compact line per item (tick, name, size). One tick next to the warning ticks every item under
it. An item with no warning in common with another stands alone with its warning above its line.
The footer counts the ticked items. Continue unlocks once one item is ticked and goes on with the
ticked items only; the unticked ones stay in their list, still selected (amended 2026-12-19: the
user could not move one of two selected items without going back to the list).

**Why this priority**: the same warning repeated for every installer buries the one warning that
differs; reading it once and ticking it once is what makes the step usable.

**Independent Test**: on a fake home with two installers in Downloads and a project's
node_modules, open step 1 for all three: the downloads warning shows once with both installers
under it, the project's warning shows once above its line, ticking the downloads warning ticks
both installers, and Continue unlocks; ticking only the installers and continuing moves the
installers and leaves the project's node_modules in the list, still selected.

**Acceptance Scenarios**:

1. **Given** several selected items share their main warning, **When** step 1 opens, **Then**
   that warning shows once, in full, with the items under it as one line each (name and size).
2. **Given** a group of two or more items, **When** the user ticks the group's tick, **Then**
   every item in it is ticked, and the footer says so ("2 of 3 ticked").
3. **Given** some items of a group are ticked, **When** the user looks at the group's tick,
   **Then** it is half-ticked.
4. **Given** more than one item, **When** the user ticks "Tick all", **Then** every item is ticked,
   as before.
5. **Given** a single item, **When** step 1 opens, **Then** it shows its warning and one tick for
   it, and no "Tick all".
6. **Given** two selected items, **When** the user ticks only one, **Then** the heading and the
   size follow the ticked item ("Move 1 item to the Trash?"), the footer says "1 of 2 ticked · 1
   is left out", and Continue unlocks.
7. **Given** only some items are ticked, **When** the user continues and confirms, **Then** only
   the ticked items move; the others stay in their list, still selected.
8. **Given** no item is ticked, **Then** Continue stays off and the heading counts every selected
   item.

---

### User Story 2 - Details on demand (Priority: P1)

Each item line has a chevron. Opening it shows the item's path, a project's folders with their
sizes, and the full text of any warning that was shortened on the line. Warnings that belong to
one item only (for example "Packages changed after the last install") stay visible under its
line as one short line each, with long lists in parentheses (package names, the folders a warning
applies to) moved into the opened part.

**Why this priority**: paths and package lists are useful to check but not needed to decide; they
made every card several lines tall.

**Independent Test**: with a project whose node_modules has packages changed after the install,
step 1 shows "Packages changed after the last install: hand edits there are lost" under its line
without the package names; opening the line shows the names, the path and the project's folders.

**Acceptance Scenarios**:

1. **Given** step 1, **When** it opens, **Then** no path, no folder list and no parenthesised
   list shows until the user opens an item's line.
2. **Given** an item with warnings of its own, **When** step 1 opens, **Then** each of those
   warnings shows under the item's line, shortened, before the user ticks anything.
3. **Given** an item's line, **When** the user opens it (click, or Enter or Space on its
   chevron), **Then** its details show and assistive technology reads that it is open; opening
   never ticks or unticks the item.

---

### User Story 3 - Shorter notes on both steps (Priority: P2)

The Trash warning on Needs review items keeps its two facts in two short sentences: Mac Cleaner
cannot follow them into the Trash (gone for good once the Trash is emptied), and Move to
Quarantine keeps them restorable for the retention days. Step 2 shows the title, the size, one
short note and the typed word. The step 1 subtitle shows only the size and how many folders and
files.

**Why this priority**: the facts matter, the long sentences around them do not.

**Independent Test**: move one Needs review item to the Trash: both steps show the two facts in
the Trash warning, step 2 asks for the typed word, and the item lands in the Trash.

**Acceptance Scenarios**:

1. **Given** Move to Trash for Needs review items, **Then** both steps warn that Mac Cleaner
   cannot follow them into the Trash and that Move to Quarantine keeps them restorable (guarded
   removal User Story 3, scenario 2, unchanged).
2. **Given** Move to Quarantine, **When** step 2 shows, **Then** one note says they stay
   restorable for the retention days and that changed or open items are skipped.

---

### User Story 4 - A tidier Remove app dialog (Priority: P2)

Step 1 of Remove app lists the app (one line: how it goes, with the way back as the line's
detail), its data folders (tick, name, size; the path shortened on one line), and the folders
that stay where they are as one line that opens to list them. The warning about settings and
sign-ins and the one "I understand" tick stay visible and shorter.

**Why this priority**: the same dialog pattern elsewhere in the app; the user asked for both.

**Independent Test**: remove an app with a shared data folder on a fake home: step 1 shows one
"stays where it is" line that opens to name the shared folder, the warning and the tick, and the
removal works as before.

**Acceptance Scenarios**:

1. **Given** an app with folders that stay (only the name matches, or shared with another app),
   **When** step 1 opens, **Then** one closed line says how many stay, and opening it lists each
   with why it stays.
2. **Given** step 1, **Then** the warning and its "I understand" tick show without opening
   anything, and Continue stays off until the tick.

---

### Edge Cases

- An item with no warnings: it stands alone, its line and tick show with no warning above it.
- An item that shares its main warning with nobody: a group of one, no group tick; its line's
  tick is the only one.
- A project's folders as one line: its main warning is the first warning that applies to every
  folder; warnings for some folders only show under its line, shortened, with the folders named
  in the opened part.
- An item whose main warning matches another's, but whose other warnings differ: it joins the
  group, and its own warnings show under its line.
- A very long name or path: the line truncates it; the full text is in the opened part (and the
  line's tooltip for the name).
- Ticking a group and then unticking one item in it: the group's tick shows half-ticked and the
  footer counts one less.
- A project's folders as one line: its one tick covers every folder; the project goes on whole or
  not at all.
- Back from step 2: step 1 shows the ticks as they were; changing them changes what step 2 moves,
  and the typed word is cleared, so it is typed again for the items step 2 then shows.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: Step 1 for Needs review items MUST group the selected items by their main warning
  (the first warning that applies to the whole item) and show each group's warning once, in full,
  above one line per item. Groups MUST be in the order of their largest item, items in a group
  largest first.
- **FR-002**: A group of two or more items MUST have one tick that ticks or clears every item in
  it, half-ticked when only some are; each item line MUST keep its own tick.
- **FR-003**: Every warning an item's tick acknowledges MUST be visible before the tick, without
  opening anything: the group's main warning in full, and each other warning of the item as one
  line under it, shortened only by moving parenthesised parts into the opened part. No warning
  MAY be only in a tooltip.
- **FR-004**: An item line MUST open and close (click, Enter or Space) to show the item's path, a
  project's folders with their sizes, and the full text of its shortened warnings; its state MUST
  be exposed to assistive technology, and opening it MUST NOT change any tick.
- **FR-005**: Each tick MUST have a distinct accessible name that names the item or the group.
  (Changes with [tick-all-label-in-name](../20261220-211714-tick-all-label-in-name/spec.md): the
  tick-all and group boxes' names start with the words they show.)
- **FR-006**: The acknowledgement sent with the request MUST stay per finding, as guarded removal
  FR-006 says; grouping changes only how the user ticks, not what the app checks.
- **FR-007**: The Trash warning for Needs review items MUST state, on both steps, that Mac
  Cleaner cannot follow them into the Trash and that Move to Quarantine keeps them restorable for
  the retention days, in at most two sentences.
- **FR-008**: The step 1 subtitle MUST show the total size and the count of folders and files
  only; step 2 MUST show one short note, the typed word and its buttons. (Changes with
  [protected-place-warning](../20261221-121023-protected-place-warning/spec.md): in quarantine mode both steps add one note
  when an item from a place macOS protects would move.)
- **FR-009**: The Remove app dialog's step 1 MUST show the folders that stay where they are as one
  line that opens to list them with the reason, and MUST keep its warning and single tick visible;
  the app's way back MUST show as the app line's short detail. (Changes with
  [protected-place-warning](../20261221-121023-protected-place-warning/spec.md): the warning adds one sentence for a ticked
  data folder from a place macOS protects.)
- **FR-010**: The Safe items confirmation, the tool-command confirmation and the result views
  MUST stay as they are. (Changes with [protected-place-warning](../20261221-121023-protected-place-warning/spec.md): the Safe
  confirmation in quarantine mode shows the same note for an item from a place macOS protects.)
- **FR-011**: Continue on step 1 MUST unlock once at least one item is ticked. Step 1's heading
  and size MUST follow the ticked items (all selected items while none is ticked), and the footer
  MUST say how many are left out while only some are ticked. Step 2, the request and Undo MUST
  cover the ticked items only; the unticked items MUST stay in their list, still selected. The
  request still carries the per-finding acknowledgement of each item it names (FR-006).

### Key Entities

- **Warning group**: the items of one confirmation that share a main warning; the warning text,
  its items and its tick. Lives only while the dialog is open.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: With ten selected items that share three warnings, step 1 shows each warning text
  once (three blocks) instead of ten, and each item takes one line plus one line per warning of
  its own.
- **SC-002**: No path, folder list or parenthesised list shows on step 1 until the user opens an
  item.
- **SC-003**: Ticking every item of a group takes one click.
- **SC-004**: Every warning a tick covers can be read without opening anything, and every tick
  and every line can be reached and changed with the keyboard alone.

## Assumptions

- The warning texts themselves (the rules' risks and the items' warnings) do not change; only
  how the dialog shows them. The first warning of an item is the rule's risk when the rule has
  one, which is what groups items of the same rule.
- The main process and the removal module are unchanged: they already check the typed word and
  every finding's acknowledgement.
- The Safe items step was not called overloaded and stays as it is.
