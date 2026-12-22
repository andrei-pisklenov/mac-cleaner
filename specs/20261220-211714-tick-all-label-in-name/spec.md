# Feature Specification: Select-all boxes are named by the words they show

**Feature Branch**: `claude/cleanup-ui`

**Created**: 2026-12-20

**Status**: Implemented (updated 2026-12-20: User Story 3)

**Input**: User description: "The confirmation dialog's tick-all boxes have accessible names that
contain their visible text (WCAG 2.5.3 label in name)." Found in the pre-publication review: in
step 1 of the Needs review confirmation, the box shown as "Tick all 3: I have read every warning"
is announced as "Select every warning below", and the box shown as "All 2 under this warning" as
"Select every item under this warning: …". Someone who uses voice control says the words they
see and nothing happens. The owner decided that the names match the visible text. Amends the
[calm removal dialogs](../20261219-221756-calm-removal-dialogs/spec.md) feature: FR-005 and the
names in its UI contract (`contracts/review-confirmation.md`) and research (section 4). What the
boxes do, and every other part of the dialog, stay as they are.

Updated 2026-12-20 (User Story 3, FR-005 to FR-007): the owner applied the same principle to the
other select-all boxes with visible words beside them: Remove app's "All data folders · N"
(named "Select all data folders of <app>"), the Quarantine page's "Select all · N items" (named
"Select all items in quarantine") and, found while checking, the same "Select all · N items" box
above the Safe to remove and Needs review lists (named "Select all items in <list>"). Amends the
[guarded removal](../20261127-160314-guarded-removal/spec.md) feature's User Story 7 (Remove app)
and FR-004 (each list's select-all checkbox), and the
[collapsible cleanup runs](../20261219-181553-quarantine-collapsible-runs/spec.md) feature's
Select all; what the boxes do stays.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Tick all by saying what the box shows (Priority: P1)

The user confirms several Needs review items and uses voice control or a screen reader. They see
"Tick all 3: I have read every warning" above the warnings and say "Click Tick all 3", or hear
the box announced with the same words they could read, and the box ticks every warning.

**Why this priority**: it is the whole feature; without it voice control users cannot reach the
box by its visible words.

**Independent Test**: open the confirmation for three items with different warnings; the tick-all
box's accessible name starts with "Tick all 3: I have read every warning"; ticking it by that name
ticks all three.

**Acceptance Scenarios**:

1. **Given** step 1 of the confirmation with more than one row, **When** the user looks up the
   tick-all box by its accessible name, **Then** the name contains the visible text
   "Tick all <n>: I have read every warning", starting with it.
2. **Given** the same dialog, **When** the user ticks that box, **Then** every row is ticked, as
   before.

---

### User Story 2 - Tick a warning group by saying what the box shows (Priority: P1)

The user confirms items that share a warning. Each group of two or more rows has a box shown as
"All <n> under this warning". Its accessible name starts with those words, so voice control
finds it, and it still names its warning, so two groups with the same visible words stay apart.

**Why this priority**: the same barrier as User Story 1, for the group boxes.

**Independent Test**: open the confirmation for items in two groups of two; each group box's name
starts with "All 2 under this warning" and the two names differ by their warning.

**Acceptance Scenarios**:

1. **Given** a group of two or more rows, **When** the user looks up its box by accessible name,
   **Then** the name starts with the visible "All <n> under this warning", followed by the
   group's short warning.
2. **Given** two groups with the same number of rows, **When** both boxes are named, **Then** the
   names differ (each ends with its own warning), so every tick in the dialog keeps a distinct
   name.
3. **Given** the group box, **When** the user ticks it, **Then** every row of that group is
   ticked and no other, as before.

---

### User Story 3 - The other select-all boxes say what they show (Priority: P2)

The user removes an app with several data folders, picks items on the Quarantine page, or picks
items in a findings list, with voice control. They say "Click All data folders" or "Click Select
all", the words beside the box, and the box ticks every data folder, or every item on the page or
in the list, as a click does.

**Why this priority**: the same barrier, on boxes used less often than the confirmation's.

**Independent Test**: in Remove app for an app with three data folders, the box's accessible name
is "All data folders · 3"; on the Quarantine page with two items, the page's box is named
"Select all · 2 items"; ticking each by that name ticks what a click ticks.

**Acceptance Scenarios**:

1. **Given** Remove app for an app with two or more data folders, **When** the user looks up the
   box beside "All data folders · <n>" by accessible name, **Then** the name is that visible
   text, and ticking it ticks every data folder that can be ticked, as before.
2. **Given** the Quarantine page with items, **When** the user looks up the page's box by
   accessible name, **Then** the name is its visible text "Select all · <n item(s)>", and ticking
   it ticks every item on the page, as before.
3. **Given** the Safe to remove or Needs review list with items that can be selected, **When** the
   user looks up the box above the list by accessible name, **Then** the name is its visible text
   "Select all · <n item(s)>", and ticking it ticks what a click ticks, as before.

### Edge Cases

- One row in the dialog: no tick-all box, as before; nothing to name.
- A group with one row: no group box, as before.
- Two groups whose short warnings are the same after clipping: the names may then be the same,
  as the visible text already is; the rows' own boxes stay distinct ("I understand: <title>").
- The name and the visible text are built from the same count, so they always show the same number.
- Remove app with one data folder, a Quarantine page with no items, or a list with nothing that
  can be selected: no select-all box, as before.
- The Remove app box is off while another copy of the app shares the folders: its name still
  says what it shows; it stays off.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: The tick-all box in step 1 of the Needs review confirmation MUST have an accessible
  name that starts with its visible text, "Tick all <n>: I have read every warning".
- **FR-002**: Each warning group's box MUST have an accessible name that starts with its visible
  text, "All <n> under this warning", followed by the group's short warning, so that the boxes of
  different groups keep distinct names (calm removal dialogs FR-005).
- **FR-003**: What the boxes tick, when they show, and the rest of the dialog MUST NOT change.
- **FR-004**: The calm removal dialogs UI contract and the end-to-end tests MUST name the boxes as
  FR-001 and FR-002 say.
- **FR-005**: Remove app's select-all box for the data folders MUST have the accessible name of
  its visible text, "All data folders · <n>".
- **FR-006**: The Quarantine page's select-all box, and the select-all box above the Safe to remove
  and Needs review lists, MUST have the accessible name of their visible text,
  "Select all · <n item(s)>".
- **FR-007**: What these boxes tick, when they show and when they are off MUST NOT change, and
  the end-to-end tests MUST find them by their new names.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: For every select-all box with visible words beside it (the confirmation's two kinds,
  Remove app's, the Quarantine page's and the lists': 5 of 5), the visible text appears, word for word, at the
  start of the accessible name.
- **SC-002**: A user can tick every warning, and every warning of one group, by speaking only the
  words shown beside the box.
- **SC-003**: Every tick in the dialog keeps a distinct name when the groups' warnings differ.

## Assumptions

- The Needs review confirmation's two tick-all boxes, Remove app's data folders box, the
  Quarantine page's box and the lists' box change: the owner decided the first four, and the
  lists' box is the same box as Quarantine's. Boxes with no words beside them (a list group's or
  a quarantine run's box) keep their names: WCAG 2.5.3 asks
  nothing of a box without a visible label.
- The group's "short warning" is the same clipped first sentence the dialog already uses for the
  group box's name today.
- No new visible text: the boxes show what they show now.
