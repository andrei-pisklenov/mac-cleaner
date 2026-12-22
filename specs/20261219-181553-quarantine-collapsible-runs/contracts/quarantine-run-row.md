# UI contract: a run on the Quarantine page

One `section.card.run` (`data-testid="quarantine-run"`) per run, newest first.

## Head (always shown)

| Part | Content |
| --- | --- |
| Tick box | The run's master tick box (label "Select the items of the cleanup of <date>"), only when the run has items that can be ticked; otherwise an empty space |
| Button | `data-testid="quarantine-run-toggle"`, `aria-expanded` true or false, `aria-controls` the items list; holds a chevron (turned down when open), "<date> · N items", followed by " · M selected" while the run is closed and M ≥ 1 of its items are ticked (counted as the footer counts: a project's folders are one item), and the held line ("X held · Safe items deleted at the first start after <date>", "X held · waits for you; never deleted automatically" or "Nothing held") |
| Warning | "Its time is up, but it holds items that needed review…" when it applies, under the head, open or closed |

## Body (only while open)

The run's items as before: `data-testid="quarantine-item"` tick boxes, a project's folders as one
`details` row that opens for each folder, sizes, states and reasons.

## Behaviour

- Click on the button, or Enter or Space with focus on it: open or close the run.
- Click on the tick box: tick or clear the run's items; the run does not open or close.
- Every run is closed when the page is shown; runs that were open stay open after a restore or
  delete for good reloads the list.
