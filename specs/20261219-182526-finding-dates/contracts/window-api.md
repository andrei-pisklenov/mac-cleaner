# Contract: window API changes

All additive; no new IPC channel.

- `FindingView.created: string | null`: ISO birth time of the item; `null` for items without a path
  or when unknown. `FindingView.newestChange` is Updated.
- `AppPartView.created: string | null`, next to `newestChange`.
- `LargeFolderEntryView.created: string | null`, next to `newestChange`; `null` for closed and
  synced folders.
- `SettingsView.dateForm: 'relative' | 'absolute'`; read with `settings()`, written with
  `saveSettings()`. The main process falls back to `'relative'` for any other value.

## UI contract

- A date is a `<button>` (`data-testid="item-date"`) placed next to the row's own button inside
  `row-wrap`, never inside it. It shows one form, with the other in its `title`. A click toggles `dateForm` for the whole app and does not reach the row.
- Unknown dates read "Unknown" and are not clickable.
- Sortable headers are buttons (`data-testid="sort-size"`, `sort-created`, `sort-updated`); the
  active one is `aria-pressed` with `data-sort="ascending"` or `"descending"`, an arrow and a
  tooltip naming the order ("oldest first").
