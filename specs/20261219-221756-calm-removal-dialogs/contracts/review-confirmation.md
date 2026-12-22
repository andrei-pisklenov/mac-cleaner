# UI contract: Needs review confirmation, step 1

What the e2e tests rely on.

- The dialog (`role="dialog"`) shows "Step 1 of 2" and the heading
  `Move <n item(s)> to <quarantine | the Trash>?`.
- One `.warn-group` per warning group; its main warning in `.warn-group-text`.
- A group with two or more rows has a checkbox named `All <n> under this warning: <short warning>`
  ([tick-all-label-in-name](../../20261220-211714-tick-all-label-in-name/spec.md); was
  `Select every item under this warning …`).
- One `.ack-item` per row: a checkbox named `I understand: <title>`, and beside it a
  `details.ack-row` whose summary holds the title and the size (a row with nothing to open is a
  plain `div.ack-row`). The row starts closed; its path (`.mono`) and a project's folders are inside.
- Each extra warning shows as `.ack-extra` under its row, outside the closed part.
- With more than one row: a checkbox named `Tick all <n>: I have read every warning`, its visible
  text ([tick-all-label-in-name](../../20261220-211714-tick-all-label-in-name/spec.md); was
  `Select every warning below`).
- The footer: `data-testid="ack-count"` with `<ticked> of <rows> ticked`, followed by
  ` · <n> is left out` / ` · <n> are left out` while only some rows are ticked; Cancel; Continue
  (off until one row is ticked). The heading counts the ticked rows once one is ticked.
- Trash mode: `data-testid="review-trash-warning"` on both steps, containing
  "Mac Cleaner cannot follow them into the Trash." and "Move to Quarantine keeps them restorable".

## Remove app, step 1

- `data-testid="shared-stays"` is a `<details>` line that holds the shared folders' paths.
- One checkbox named `I understand`, Continue off until it is ticked.
