# Feature Specification: Collapsible cleanup runs on the Quarantine page

**Feature Branch**: none (a work branch, merged)

**Created**: 2026-12-19

**Status**: Implemented (amended 2026-12-19: a closed run says how many of its items are ticked)

**Input**: User description: "Quarantine page: each cleanup run is a collapsible row, collapsed by
default. The collapsed row shows the run's date and item count, the held size and when Safe items
are deleted, and the run's tick box so a whole run can be restored or deleted without opening it.
Opening a row shows the run's items with their details (title, path, size, state, reason, a
project's folders). Every run starts collapsed on each visit; a run the user opened stays open
while they stay on the page, also after a restore or delete reloads the list. No expand-all
control. Amends the Quarantine page of the guarded removal feature
(specs/20261127-160314-guarded-removal, User Story 4, FR-018)."

**Amendment (2026-12-19)**: "Show the number of ticked items, 'N selected', on a closed cleanup run
row of the Quarantine page, because ticks inside a closed run show today only as a half-ticked run
box." The user chose: in the title line ("19 Dec 2026, 14:02 · 12 items · 3 selected"), only while
the run is closed, whenever at least one of its items is ticked (also when all are).

## User Scenarios & Testing *(mandatory)*

### User Story 1 - See the cleanups at a glance (Priority: P1)

The Quarantine page lists one row per cleanup run, newest first as today. Every row starts
collapsed: it shows the run's date and item count ("19 Dec 2026, 14:02 · 12 items"), the space it
holds and when its Safe items are deleted, and nothing else. After many cleanups the user sees all
of them on one screen instead of scrolling through every item of every run.
(Changes with [protected-place-warning](../20261221-121023-protected-place-warning/spec.md): a run holding an item from a place macOS protects
also shows a short note, while closed too.)

**Why this priority**: the page grows with every cleanup; without it the runs and their dates are
lost among the items.

**Independent Test**: on a fake home, quarantine items in three runs and open the Quarantine page;
three rows show with date, count and held space, and no item of any run is visible.

**Acceptance Scenarios**:

1. **Given** the quarantine holds several runs, **When** the Quarantine page opens, **Then** each
   run shows as one collapsed row with its date, item count, held space and deletion date, and no
   item rows are visible.
2. **Given** a run whose time is up but that holds items that needed review, **When** the page
   opens, **Then** its warning ("Its time is up, but it holds items that needed review…") shows
   under its collapsed row.
3. **Given** the user leaves the Quarantine page and comes back, **When** the page shows again,
   **Then** every run is collapsed again.

---

### User Story 2 - Open a run for its items (Priority: P1)

A click on a run's row (or Enter or Space on it) opens the run and shows its items as today: title,
path, size, state, reason, and a project's folders as one row that opens for each folder. Another
click closes it. Runs open and close independently.

**Why this priority**: the details are still needed to decide what to restore; they must be one
click away.

**Independent Test**: open one of three runs; its items show and the other two runs stay closed;
close it again and its items are hidden.

**Acceptance Scenarios**:

1. **Given** a collapsed run, **When** the user clicks its row, **Then** the run's items show with
   their details, and the row shows that it is open.
2. **Given** an open run, **When** the user clicks its row again, **Then** its items are hidden.
3. **Given** the keyboard focus is on a run's row, **When** the user presses Enter or Space,
   **Then** the run opens or closes, and assistive technology reads whether it is open.
4. **Given** the user opened a run, **When** a restore or a delete for good reloads the list,
   **Then** the runs that were open and still exist stay open, and the others stay closed.

---

### User Story 3 - Act on a whole run without opening it (Priority: P2)

Each collapsed row keeps the run's tick box. Ticking it ticks every item of the run that can be
ticked; it is half-ticked when only some are. Restore and Delete for good then act on the ticked
items, whether their run is open or closed. Select all still ticks every item on the page.
(Changes with [tick-all-label-in-name](../20261220-211714-tick-all-label-in-name/spec.md): Select all is named by its visible text.)

**Why this priority**: restoring or deleting a whole cleanup is the common case and should not
need the details.

**Independent Test**: tick a collapsed run's tick box and press Restore; its items come back and
the run is gone from the list or shows them as restored, without the run having been opened.

**Acceptance Scenarios**:

1. **Given** a collapsed run, **When** the user ticks its tick box, **Then** all its tickable items
   are ticked, the footer counts them, and the run does not open.
2. **Given** the user ticked some items inside a run and closed it, **When** the row is collapsed,
   **Then** its tick box is half-ticked, the ticks are kept, and its title says how many items are
   ticked ("19 Dec 2026, 14:02 · 12 items · 3 selected").
3. **Given** items are ticked in a closed run, **When** the user presses Restore or Delete for
   good, **Then** those items are restored or listed in the delete dialog as if the run were open.
4. **Given** a closed run with at least one ticked item, **When** the user looks at its row,
   **Then** its title ends in "· N selected", N counted as the footer counts (a project's folders
   are one item), also when every item of the run is ticked.
5. **Given** a run with ticked items, **When** the user opens it, **Then** its title shows no
   count (the ticks themselves show), and closing it shows the count again; a run with no ticked
   item shows no count.

---

### Edge Cases

- A run with nothing left to tick (all restored or deleted): its row shows no tick box, as today,
  and still opens to show the items and their state.
- A run that disappears after a reload (all its items restored or deleted for good): its open state
  is dropped; nothing else changes.
- Folders in quarantine without a readable record: still listed below the runs, unchanged.
- A click on the tick box never opens or closes the run.
- Select all, a run's tick box, or a reload that drops restored or deleted items changes the
  ticks: every closed run's count follows at once; a run whose ticks all go shows no count.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: The Quarantine page MUST show each removal run as one row that can be opened and
  closed, and every run MUST start closed each time the page is shown.
- **FR-002**: A closed run's row MUST show the run's date, its item count (a project's folders
  counting as one item), the space it holds and when its Safe items are deleted (or that it waits
  for the user), the run's tick box when it has items that can be ticked, a sign that the row
  can be opened, and, when at least one of its items is ticked, how many ("N selected", counted as
  the footer counts them: a project's folders are one item).
- **FR-003**: The warning for a run whose time is up but that holds items that needed review MUST
  show whether the run is open or closed.
- **FR-004**: Opening a run MUST show its items with the same details and per-item tick boxes as
  before this change, including a project's folders as one row that opens for each folder. A click
  on an item's or a folder's row ticks its box ([row-click-toggle](../20261219-225449-row-click-toggle/spec.md)).
- **FR-005**: A run MUST open and close with a click on its row and with Enter or Space when the
  row has keyboard focus, and its open or closed state MUST be exposed to assistive technology.
- **FR-006**: Ticking a run's tick box MUST NOT open or close the run.
- **FR-007**: Ticks MUST be kept when a run is closed, and Restore, Delete for good, Select all and
  the footer's count and size MUST include ticked items of closed runs.
- **FR-008**: Runs the user opened MUST stay open after the list reloads (restore, delete for good)
  while the user stays on the page; runs that no longer exist are dropped.
- **FR-009**: The page MUST NOT offer an open-all or close-all control.
- **FR-010**: An open run's row MUST NOT show the "N selected" count, and a run with no ticked item
  MUST NOT show it; the count MUST be part of the row's button text, so assistive technology reads
  it with the run.

### Key Entities

- **Removal run**: one cleanup's quarantined items, with its date, held space and deletion date; it
  gains an open or closed state that lives only while the page is shown.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: Opening the Quarantine page shows zero item rows, however many runs and items the
  quarantine holds; each run takes one row.
- **SC-002**: A whole run can be restored with two clicks (its tick box, Restore), without opening
  it.
- **SC-003**: Any run's items are one click away from the collapsed page.
- **SC-004**: Every run can be opened, closed and ticked with the keyboard alone.
- **SC-005**: For every closed run, the user can read how many of its items are ticked without
  opening it.

## Assumptions

- The order of runs, the texts of the run row and the item rows, Select all, the footer and the
  delete dialog stay as the [guarded removal](../20261127-160314-guarded-removal/spec.md) spec
  describes them (User Story 4, FR-017, FR-018); only whether a run's items show changes, and a
  closed run's title gains the "N selected" count (amendment 2026-12-19).
- The open state is not saved between visits or app starts; the user chose "all collapsed on every
  visit" over remembering it.
- The user chose to keep the tick box on the collapsed row and to have no open-all control.
