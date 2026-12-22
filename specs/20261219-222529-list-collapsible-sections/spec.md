# Feature Specification: Collapsible sections in the findings lists

**Feature Branch**: `claude/review-sections-collapse`

**Created**: 2026-12-19

**Status**: Implemented

**Input**: User description: "add expand/collapse for categories in "Needs review", so it should be
possible to collapse "Wait until an app quits" category and others." The user chose: all three
lists (Safe to remove, Needs review, System); every section starts open as today, and a section the
user collapsed stays collapsed while the app runs (across page changes and scans, not saved across
app starts), like the lists' sort and filters; ticks inside a collapsed section are kept, as in the
[collapsible Quarantine runs](../20261219-181553-quarantine-collapsible-runs/spec.md): a closed
section's header says how many of its items are ticked ("You can choose · 12 items · 4.1 GB · 3
selected"), the footer still counts them, and the removal confirmation lists every item it takes.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Fold away a section I am done with (Priority: P1)

In Needs review, the user has read the items that wait until an app quits and wants them out of the
way while they go through the rest. A click on the section's header ("Waits until an app quits · 3
items · 2.4 GB") folds the section: its rows disappear and only the header stays, with a sign that
it can be opened. Another click opens it again. Each section of Safe to remove, Needs review and
System folds on its own.

**Why this priority**: this is the request; long lists with several sections are hard to work
through when the sections the user does not act on take most of the screen.

**Independent Test**: on a fake home with items in two sections of Needs review, click the header
of "Waits until an app quits"; its rows disappear, the other section stays as it was; click it
again and the rows are back.

**Acceptance Scenarios**:

1. **Given** a list with items in several sections, **When** the user clicks a section's header,
   **Then** that section's rows are hidden, the header stays with its name, item count and size,
   and the header shows that the section is closed.
2. **Given** a closed section, **When** the user clicks its header again, **Then** its rows show
   again in the order the list's sort gives them.
3. **Given** the keyboard focus is on a section's header, **When** the user presses Enter or Space,
   **Then** the section opens or closes, and assistive technology reads whether it is open.
4. **Given** the user closed "Waits until an app quits" in Needs review, **When** they look at Safe
   to remove, **Then** its sections are open: each list keeps its own sections.

---

### User Story 2 - The list stays as I left it while the app runs (Priority: P2)

A section the user closed stays closed when they switch to another page and back, and after a new
scan, until the app quits. After a restart every section is open again.

**Why this priority**: the user folds a section to keep it out of the way; having to fold it again
after every scan or page change would defeat that.

**Independent Test**: close a section, open the Overview, scan again, come back to the list: the
section is still closed. Restart the app: it is open.

**Acceptance Scenarios**:

1. **Given** a closed section, **When** the user opens another page and comes back, **Then** the
   section is still closed.
2. **Given** a closed section, **When** the user scans again, **Then** the section is still closed
   after the scan.
3. **Given** a closed section, **When** the app restarts, **Then** every section of every list is
   open.
4. **Given** a closed section that has no rows after a scan (or under the list's filter), **When**
   rows come back to it later, **Then** it shows closed, as the user left it.

---

### User Story 3 - Ticks in a closed section are never a surprise (Priority: P1)

Only the first section ("Ready" in Safe to remove, "You can choose" in Needs review) has tick boxes.
When the user closes it, the ticks stay. The closed header says how many of its items are ticked
("Ready · 14 items · 6.2 GB · 14 selected"), Select all and the footer still count them, and a
removal takes them and lists every one of them in its confirmation, as it would with the section
open.

**Why this priority**: the constitution's safety model: the user removes only what they chose. A
closed section must not hide what a removal will take; the header count and the confirmation make
it visible.

**Independent Test**: tick two items in "You can choose", close the section, check the header ends
in "· 2 selected" and the footer counts 2 items; press Move to Trash and check the confirmation
lists both items.

**Acceptance Scenarios**:

1. **Given** ticked items in the first section, **When** the user closes it, **Then** the ticks are
   kept, the header ends in "· N selected" (a project's folders counting as one item, as the footer
   counts them), and the footer is unchanged.
2. **Given** a closed section with ticked items, **When** the user opens it, **Then** the header
   shows no selected count (the ticks themselves show), and closing it shows the count again; a
   closed section with no ticked item shows no count.
3. **Given** a closed first section with ticked items, **When** the user starts a removal, **Then**
   the confirmation lists every ticked item, the same as with the section open.
4. **Given** "Ready" in Safe to remove is closed, **When** a new scan ticks every Safe item as it
   does after each scan, **Then** the closed header shows how many are ticked and the footer counts
   them.
5. **Given** a closed first section, **When** the user ticks or clears Select all, **Then** the items
   in the closed section are ticked or cleared too, and the header's count follows.

---

### Edge Cases

- A section with no rows shows no header, open or closed, as today.
- The list's filter hides some rows of a closed section: the closed header counts only the rows the
  filter shows; "Filter shows N of M items" counts the rows of closed sections too (they pass the
  filter; only the user's fold hides them).
- The selected item (details on the right) is in a section the user closes: the details show the
  first row of an open section instead, or nothing when every section with rows is closed.
- Large folders opens an item that lies in a closed section: that section opens, so the item shows
  with its details (as the list's filter is cleared when it hides the item).
- A removal skipped an item in a closed section: its note ("Skipped: …") shows on its row when the
  section opens; the removal's result already listed it.
- A click on a row's tick box or a row never opens or closes a section; the section headers have no
  tick box of their own (Select all stays the only master tick box).
- There is no open-all or close-all control.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: Each section header of Safe to remove, Needs review and System MUST open and close its
  section with a click and with Enter or Space when it has keyboard focus, and MUST expose whether
  the section is open to assistive technology.
- **FR-002**: A closed section MUST hide its rows and keep its header; the header MUST show a sign of
  whether the section is open or closed.
- **FR-003**: Every section header MUST show the section's name, its item count (a project's folders
  counting as one item) and its total size, open or closed: "Ready · 3 items · 1.2 GB", "You can
  choose · 3 items · 1.2 GB", "Waits until an app quits · 2 items · 900 MB", "Removed by its own
  tool · one at a time · 2 items · 1.4 GB" (or "you run the command"), "Shown only · 2 items · 3.1 GB".
- **FR-004**: Every section MUST start open. Each list MUST keep which of its sections are closed
  while the app runs, across page changes and scans; after a restart every section is open.
- **FR-005**: Ticks MUST be kept when a section closes. Select all, its count, the footer's count
  and size and a removal MUST include ticked items of closed sections exactly as of open ones.
- **FR-006**: A closed section with at least one ticked item MUST end its header in "· N selected",
  N counted as the footer counts (a project's folders are one item, only rows the filter shows); an
  open section, and a closed one with no ticked item, MUST NOT show the count. The count MUST be
  part of the header's button text, so assistive technology reads it with the section.
- **FR-007**: The removal confirmation MUST list every item the removal takes, whether its section
  is open or closed (unchanged from the
  [guarded removal](../20261127-160314-guarded-removal/spec.md) spec).
- **FR-008**: When the selected item's section closes, the details MUST show the first row of an
  open section, or nothing when no open section has rows.
- **FR-009**: Opening an item from Large folders MUST open the section that holds it.
- **FR-010**: The lists MUST NOT offer an open-all or close-all control, and closing a section MUST
  NOT change the scan, the findings, the ticks, the filter or anything on disk.

### Key Entities

- **Section fold**: per list (Safe to remove, Needs review, System), which of its sections (ready or
  "You can choose", waits until an app quits, removed by its own tool or shown only) the user
  closed; lives while the app runs.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: Any section of any list can be closed or opened with one click or one key press.
- **SC-002**: A closed section takes one header line, however many items it holds.
- **SC-003**: For every closed section, the user can read how many items it holds and how many of
  them are ticked without opening it.
- **SC-004**: In tests, a removal started with a closed section never takes an item that its
  confirmation does not list.
- **SC-005**: A section the user closed is still closed after a page change and after a new scan in
  100% of test runs, and open after a restart.

## Assumptions

- The order of the sections, the rows, the sort, the filters, Select all, the footer and the
  confirmation dialogs stay as the [findings report](../20261127-141652-findings-report/spec.md)
  (FR-004), [list filters](../20261219-215110-list-filters/spec.md) and
  [guarded removal](../20261127-160314-guarded-removal/spec.md) specs describe them. This spec adds
  the item count to every section header and the fold.
- "Shown" in the list filters spec (FR-007, FR-008: a removal and the counts take only shown rows)
  means rows that pass the filter, whether their section is open or closed. The user chose to keep
  ticks in a closed section over unticking them, because the closed header shows the count and the
  confirmation lists every item.
- The fold is not saved in the settings; the user chose "remembered while the app runs" over saving
  it, the same as the sort and the filters.
- Today only the first section has tick boxes (items that wait or that their own tool removes cannot
  be ticked); the "N selected" count applies to any section that gets tick boxes later.
