# Data Model: A click on a row ticks its box

No new data or state. A row click changes the same tick state the box changes today:

- Quarantine: `checked` (the page's `Set` of `<runId>:<n>` keys), toggled with `toggle`.
- Remove app: `chosen` (the dialog's `Set` of data folder display paths), toggled with `toggle`;
  the "All data folders" row with `setAll`.
