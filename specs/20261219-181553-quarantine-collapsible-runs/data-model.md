# Data Model: Collapsible cleanup runs on the Quarantine page

No stored data changes. The quarantine records, the window API (`QuarantineView`,
`QuarantineRunView`) and the selection keys (`<runId>:<item n>`) stay as the
[guarded removal](../20261127-160314-guarded-removal/data-model.md) data model describes them.

## Page state added

- **Open runs**: a set of run IDs, held by the Quarantine page while it is shown.
  - Starts empty when the page is shown (every run closed).
  - A click on a run's button adds or removes its ID.
  - After each reload of the list, IDs of runs not in the new list are removed.
  - Not saved anywhere; gone when the user leaves the page.
- **Ticked count of a run** (amendment 2026-12-19): derived, not held. The run's ticked choices
  counted with the page's row count (`<runId>:<n>` for an item, `<runId>|<group id>` for a
  project's folders, so a project is one item), the same count the footer shows. Shown in a closed
  run's title when it is 1 or more.
