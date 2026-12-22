# Contract: rows that tick their box

What the window shows and what the tests rely on.

## Row

- Element: `<li>` (unchanged classes, `on` while ticked where it had it) holding one
  `<label class="pick-row">` that fills it; the label holds the box first, then the row's text,
  size and chips, as before.
- The box: unchanged `<input type="checkbox" class="cb">` with the same `aria-label` and
  `data-testid` as before (`quarantine-item` for a single Quarantine item).
- A Quarantine row without a box keeps its `cb-space` inside the label; with no box in it, a
  click does nothing and the row shows no pointer.

## Where

- Quarantine: a single item of an open cleanup; each folder row inside an open project.
- Remove app, step 1: each data folder row; the "All data folders" row.

## Unchanged

- The findings lists' rows (`.row-wrap`), the Needs review confirmation's warning rows
  (`.ack-item`), a cleanup's header (`quarantine-run-toggle`), a project's row in Quarantine
  (`li.bunch` and its `summary`), Select all on the Quarantine page.
