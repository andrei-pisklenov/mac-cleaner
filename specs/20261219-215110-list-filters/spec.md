# Feature Specification: Filter the lists by age and size

**Feature Branch**: none (a work branch)

**Created**: 2026-12-19

**Status**: Implemented (amended 2026-12-19: own numbers apply on Enter or when the field loses
focus, not per keystroke)

**Input**: User description: "Can we add a filter for "Safe to remove" and "Needs review" by the
number of days from last update. For example I would like to see only items without update for 2
month, or 100 day, or similar" and "maybe we also should add a filter by size, to choose for
example everything more than 1 Gb". Answers in this session: each limit is picked from presets plus
an own value; when a filter hides ticked items they are unticked, so a removal only ever takes what
the user can see; Safe to remove and Needs review each have their own filter, kept while the app
runs and reset after a restart, like the order of the lists.

**Amendment (2026-12-19)**: "make own values apply on blur or Enter", because a value applied per
keystroke unticked the items an intermediate value hid.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Show only what has not changed for a while (Priority: P1)

The user opens Safe to remove or Needs review and picks "Not updated for 2 months" (or 100 days).
The list then shows only the items whose Updated date (the newest change of anything inside, as
the row already shows it) is at least that long ago. A project's `node_modules` nobody touched
since summer stays; the one of the project they work on today goes out of sight.

**Why this priority**: the age of an item is the user's strongest hint that it can go (spec
20261219-182526-finding-dates); sorting by Updated finds the oldest, a filter keeps only them.

**Independent Test**: on a fake home with items updated 10, 70 and 200 days ago, pick 2 months and
check that only the 70- and 200-day items show; type 100 days and only the 200-day item shows.

**Acceptance Scenarios**:

1. **Given** a finished scan, **When** the user opens the age filter of Safe to remove, **Then** it
   offers Any, 1 month, 2 months, 3 months, 6 months, 1 year and an own number of days.
2. **Given** the age filter is 2 months, **When** the list shows, **Then** each row shown was last
   updated at least 60 days ago, and no row updated more recently shows.
3. **Given** the user types 100 days, **When** the list shows, **Then** only rows updated at least
   100 days ago show.
4. **Given** an item whose Updated date is unknown, **When** an age filter is on, **Then** the item
   is hidden: nothing shows it is old.
5. **Given** a group (one project's folders), **When** an age filter is on, **Then** the group is
   shown or hidden as a whole by the Updated date its row shows (the newest of its folders).

---

### User Story 2 - Show only the big items (Priority: P1)

The user picks "At least 1 GB" and the list shows only items of that size or more. Both filters
work together: "not updated for 3 months and at least 1 GB" shows the big, old items only.

**Why this priority**: the user asked for it alongside the age filter; big items free the most
space per decision.

**Independent Test**: on a fake home with items of 50 MB, 600 MB and 2 GB, pick 500 MB and check
the 600 MB and 2 GB items show; type 1 GB and only the 2 GB item shows; add an age filter and
check both apply.

**Acceptance Scenarios**:

1. **Given** a finished scan, **When** the user opens the size filter, **Then** it offers Any,
   100 MB, 500 MB, 1 GB, 5 GB and an own size in MB or GB.
2. **Given** the size filter is 1 GB, **When** the list shows, **Then** every row shown is at least
   1 GB in the units the app shows (1 GB = 1,000,000,000 bytes), a group by its total size.
3. **Given** both filters are on, **When** the list shows, **Then** only rows that pass both show.
4. **Given** an item whose size is unknown before it runs (a tool command that cannot tell how
   much it frees), **When** a size filter is on, **Then** it is hidden.

---

### User Story 3 - A removal takes only what the user sees (Priority: P1)

Safe items are ticked after every scan. When a filter hides a ticked item, the item is unticked,
so "Move to Trash…" and the other removal buttons never act on an item the user cannot see.
"Select all", the section headers and the footer ("3 items selected · 4.2 GB of 9.1 GB") count
the shown rows only.

**Why this priority**: the constitution's safety model: the user removes only what they chose,
and they cannot choose what they cannot see.

**Independent Test**: tick two items, set a filter that hides one, start a removal, and check the
confirmation lists only the shown item and the hidden item is still on disk afterwards.

**Acceptance Scenarios**:

1. **Given** two ticked items, **When** a filter hides one of them, **Then** that item is unticked
   and the footer counts only the shown, ticked item.
2. **Given** a filter is on, **When** the user scans again, **Then** the filter stays and the
   items it hides are not ticked, though Safe items are ticked after a scan.
3. **Given** a filter is on, **When** the user ticks "Select all", **Then** only the shown items are
   ticked, and the label counts the shown items.
4. **Given** a filter is on, **When** the user clears it, **Then** the items that come back are not
   ticked again on their own.
5. **Given** a filter is on, **When** a removal starts, **Then** the confirmation lists only ticked
   items the list shows.

---

### User Story 4 - Know what the filter hides and clear it (Priority: P2)

While a filter is on, the list says how much it hides ("Filter shows 4 of 23 items · Clear") so
the user never mistakes a filtered list for everything that was found. When nothing passes, the
list says so and offers the same Clear.

**Why this priority**: a list that looks complete but is not leads to wrong conclusions about
how much space can be freed.

**Independent Test**: set a filter that hides some items and check the line and its counts; set
one nothing passes and check the empty state; click Clear and check every item is back.

**Acceptance Scenarios**:

1. **Given** a filter hides items, **When** the list shows, **Then** a line above the rows says how
   many of the list's items show and offers Clear.
2. **Given** no item passes, **When** the list shows, **Then** it says no item matches the filter
   and offers Clear; the filter controls stay usable.
3. **Given** a filter is on in Safe to remove, **When** the user opens Needs review, **Then** Needs
   review shows its own filter (Any until set), and Safe to remove still has its filter when the
   user comes back; after the app restarts both are Any.

### Edge Cases

- An Updated date in the future (a wrong clock): it is not old, so an age filter hides it.
- An own value of 0 days or 0 MB is the same as Any. Negative numbers, fractions of days and text
  are not accepted: the filter keeps the last valid value and the field shows it again. An own
  size may have decimals (1.5 GB). A number being typed does not apply until Enter or until the
  field loses focus, so "5" on the way to "500" never hides (and unticks) anything.
- Large folders opens an item in Safe to remove or Needs review that the list's filter hides:
  the list's filter is cleared, so the item shows with its details.
- An item shown as "1.0 GB" because of rounding (999.96 MB) does not pass "at least 1 GB": the
  filter compares bytes, not the rounded label.
- An item that waits until an app quits, or that its own tool removes, is filtered like the
  others; each section counts only its shown rows, and a section with no shown rows is not shown.
- An item the list shows as partly measured ("≥ 1.2 GB") is filtered by the size it shows; its
  real size is at least that.
- The selected item (details on the right) is hidden by a filter: the details show the first shown
  row instead, or nothing when no row shows.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: Safe to remove and Needs review MUST each offer an age filter "Not updated for" with
  the presets Any, 1 month, 2 months, 3 months, 6 months, 1 year, and an own whole number of days.
  A month is 30 days and a year 365 days, as in the relative dates the rows show.
- **FR-002**: An age filter of N days MUST show a row only when its Updated date is known and at
  least N days before now. A group's Updated date is the newest of its members, as its row shows.
- **FR-003**: Both lists MUST each offer a size filter "At least" with the presets Any, 100 MB,
  500 MB, 1 GB, 5 GB, and an own number of MB or GB (decimals allowed, such as 1.5 GB), in decimal units (1 MB = 1,000,000
  bytes, 1 GB = 1,000,000,000 bytes), as the app shows sizes.
- **FR-004**: A size filter MUST show a row only when its size (a group's total) is at least the
  limit. An item whose size is unknown before it runs MUST be hidden while a size filter is on.
- **FR-005**: When both filters are on, a row MUST pass both to show.
- **FR-006**: Whenever a filter hides a ticked item (after a filter change, after a scan, after a
  rescan), the item MUST be unticked. Clearing or widening a filter MUST NOT tick anything.
- **FR-007**: A removal started from a list MUST take only items that are ticked and shown. "Shown"
  means passing the filter, whether the row's section is open or closed (see
  [collapsible list sections](../20261219-222529-list-collapsible-sections/spec.md): a closed
  section's header counts its ticked items, and the confirmation lists every item).
- **FR-008**: "Select all", its count, the section headers (items and sizes) and the footer's
  selected count MUST count shown rows only. The footer's "of" total MUST be the total of the
  shown rows.
- **FR-009**: While a filter hides at least one item, the list MUST say how many of its items show
  and offer to clear the filter. When no item passes, it MUST say so and offer to clear it.
- **FR-010**: Each list MUST keep its own filter while the app runs, across page changes and
  scans; after a restart both filters are Any. The System list, Large folders, Apps and folders and
  the command line are not filtered.
- **FR-011**: The filters MUST only change what the list shows and which items stay ticked; they
  MUST NOT change the scan, the findings, the order of the lists or anything on disk.
- **FR-012**: A preset and a size unit MUST apply as soon as they are picked; an own number MUST
  apply only on Enter or when its field loses focus. An own number that is not valid MUST be put
  back to the value in force.

### Key Entities

- **List filter**: one per list (Safe to remove, Needs review): a minimum age in days (none for
  Any) and a minimum size in bytes (none for Any).

## Success Criteria *(mandatory)*

- **SC-001**: With a 2-month filter, every row shown in a test home was updated at least 60 days
  ago and every item updated more recently is hidden (checked on a fake home).
- **SC-002**: With a 1 GB filter, every row shown is at least 1,000,000,000 bytes and every smaller
  item is hidden.
- **SC-003**: In an end-to-end test, an item hidden by a filter is never part of a removal, and is
  still on disk after the removal of the shown items.
- **SC-004**: The user can go from the full list to "old and big items only" in at most two picks.

## Assumptions

- "Last update" is the Updated date the rows already show (the newest change of anything inside
  the item), not the item's own modification time.
- The filters apply to the rows as the list shows them: a project's folders are one row, shown or
  hidden together, the same way the order of the lists treats them.
- Filters are not saved in settings (the user chose "kept while the app runs").
- The window's text is English, like the rest of the app.
