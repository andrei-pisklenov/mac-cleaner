# Research: A click on a row ticks its box

## How the row toggles

- **Decision**: wrap the row's content in a `<label>` (`PickRow`); the box stays a plain
  `<input type="checkbox">` inside it.
- **Rationale**: the browser's label activation does what the spec asks without code: a click on
  the label's text clicks the box; a click on the box itself is not forwarded again (FR-004); a
  disabled box ignores it (FR-005); Tab and Space stay on the box and the label adds no tab stop
  (FR-008); `aria-label` on the box still wins over the label's text for its accessible name.
- **Alternatives**: an `onClick` on the `li` that calls the toggle (has to skip clicks on the box
  itself and on disabled rows by hand, and is a mouse-only handler on a non-interactive element);
  making the whole row a button (nests the box inside a button, which is invalid HTML).

## Text selection

- **Decision**: `PickRow` notes where the mouse went down and calls `preventDefault()` on a click
  whose target is not the box and that ends more than 4 px away from there.
- **Rationale**: a drag across a path ends with a click on the label, which would toggle the box.
  Cancelling the label's click cancels its activation.
- **Alternatives**: cancel the click while the window selection is not collapsed. Rejected after
  the e2e test showed it: the window is `user-select: none` except the paths, so a click on a
  title does not clear the selection a drag left, and every later row click was swallowed.

## Layout

- **Decision**: the `li` keeps its flex row, background and border; its padding moves to the label,
  which fills the `li` (`flex: 1`), so the padding and the gaps are part of the hit area. The
  pointer cursor shows only while the label holds an enabled box (`:has(> .cb:not(:disabled))`).
- **Rationale**: FR-005 (no pointer where nothing happens) and SC-001 (anywhere on the row).

## Which rows

- **Decision**: Quarantine item rows and project folder rows, Remove app's data folder rows and
  its "All data folders" row (its box is the tick-all `MasterCheckbox`). Not the Quarantine
  project row: its text is a `<summary>` that opens the project. Not "Select all" on the
  Quarantine page: it already is a label.
- **Rationale**: the user's choice (rows with no other click action) and FR-007.
