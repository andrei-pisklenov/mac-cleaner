# Feature Specification: A click on a row ticks its box

**Feature Branch**: `claude/row-click-toggle`

**Created**: 2026-12-19

**Status**: Implemented

**Input**: User description: "can we add click handlers to rows in tables with checkboxes so click
to row will toggle checkbox?" The user chose: only lists whose rows have no other click action get
this. The main lists (Safe to remove, Needs review, System) keep showing the item's details on a
row click, and the warning rows of the Needs review confirmation keep opening their details on a
click; the acknowledgement there stays a deliberate click on its own box.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Pick quarantine items by clicking their rows (Priority: P1)

On the Quarantine page the user opens a cleanup and wants to restore three of its items. Today
they have to hit each small tick box. With this change a click anywhere on an item's row (its
name, path, size or state) ticks it, and another click unticks it. Inside a project's folders
(opened from the project's row in a cleanup), a click on a folder's row ticks that folder the same
way.

**Why this priority**: the Quarantine page is where the user picks items one by one, and its rows
are wide while the box is small.

**Independent Test**: on a fake home with one cleanup in quarantine, open the cleanup and click an
item's name: its box is ticked and the footer counts it; click the name again and it is unticked.

**Acceptance Scenarios**:

1. **Given** an open cleanup with an item that can be ticked, **When** the user clicks the item's
   row outside its box, **Then** the box is ticked and the footer's count and size include the
   item.
2. **Given** a ticked item, **When** the user clicks its row again, **Then** the box is unticked.
3. **Given** any row, **When** the user clicks the box itself, **Then** it toggles exactly once,
   as today.
4. **Given** an open project in a cleanup, **When** the user clicks one of its folder rows,
   **Then** that folder's box toggles, the project's own box shows the new state (all, some or
   none), and the project and the cleanup stay open.

---

### User Story 2 - Pick an app's data folders by clicking their rows (Priority: P2)

In step 1 of Remove app, the user sees the app's data folders, each with a box. A click on a
folder's row (its name, path or size) ticks or unticks it, and a click on the "All data folders"
row ticks or unticks all of them, the same as its box.

**Why this priority**: the same convenience in the other list where rows only carry a box; fewer
items, so less gain than in Quarantine.

**Independent Test**: on a fake home with an app that has data folders, open Remove app and click
a folder's name: its box is unticked and the size at the top drops by its size.

**Acceptance Scenarios**:

1. **Given** step 1 of Remove app, **When** the user clicks a data folder's row outside its box,
   **Then** its box toggles and the total at the top changes by the folder's size.
2. **Given** the app has several data folders, **When** the user clicks the "All data folders"
   row outside its box, **Then** all folders are ticked, or all unticked when all were ticked.
3. **Given** another copy of the app uses the folders (their boxes are disabled), **When** the
   user clicks a folder's row, **Then** nothing changes.

---

### Edge Cases

- A row without a box (an item that can no longer be restored or deleted, the app itself in
  Remove app) does nothing on a click and does not look clickable.
- A row whose box is disabled (while a restore or delete runs, or folders shared with another copy
  of the app) does nothing on a click and does not look clickable.
- The user drags across a path to select and copy it: the drag does not toggle the box.
- A click on a cleanup's header or on a project's row in Quarantine still opens or closes it and
  does not toggle a box; ticking stays on their boxes (unchanged).
- Keyboard: Tab reaches each box and Space toggles it, as today; the row itself does not become an
  extra stop for Tab.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: On the Quarantine page, a click on an item's row in an open cleanup MUST toggle the
  item's box, the same as a click on the box.
- **FR-002**: On the Quarantine page, a click on a folder's row inside an open project MUST toggle
  that folder's box and MUST NOT close the project or the cleanup.
- **FR-003**: In step 1 of Remove app, a click on a data folder's row MUST toggle its box, and a
  click on the "All data folders" row MUST do what its box does.
- **FR-004**: A click on a box itself MUST toggle it exactly once.
- **FR-005**: A row without a box, or whose box is disabled, MUST NOT change on a click and MUST
  NOT show the pointer cursor; rows that toggle MUST show it.
- **FR-006**: A drag that selects text on a row MUST NOT toggle its box.
- **FR-007**: The main lists (Safe to remove, Needs review, System), the warning rows of the Needs
  review confirmation, a cleanup's header and a project's row in Quarantine MUST keep their
  current click behaviour.
- **FR-008**: Keyboard use MUST stay as it is: each box is reached with Tab and toggled with
  Space, and assistive technology reads each box with its current name.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: In the lists named in FR-001 to FR-003, one click anywhere on a row's text or size
  ticks or unticks it, with no need to aim at the box.
- **SC-002**: No list named in FR-007 changes behaviour: every existing end-to-end test for them
  passes unchanged.
- **SC-003**: No click on a box ever leaves it unchanged (no double toggle), checked by an
  end-to-end test.

## Assumptions

- "Tables with checkboxes" means the app's lists whose rows carry tick boxes; the app has no
  other tables.
- The "Select all" row on the Quarantine page already toggles with a click on its text; it stays
  as it is.
- The tick-all box of the Needs review confirmation belongs to that dialog and stays as it is.
