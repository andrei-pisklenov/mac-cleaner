# Research: Filter the lists by age and size

## 1. Which date is "last update"

- **Decision**: the Updated date the rows show: `newestChange`, the newest change of anything in
  the item; a group's is the newest of its members (`groupDates`).
- **Rationale**: it is what the user sees on the row and what the order of the lists uses; an item
  whose newest file changed yesterday is in use, whatever its folder's own time says.
- **Alternatives considered**: the folder's own modification time (changes only when entries are
  added or removed; misses edits deep inside); Created (says nothing about use).

## 2. Rows, not findings

- **Decision**: filter the entries (`entriesOf`), with `entryDated` for size and Updated, as the
  sort does. A project's folders show or hide together.
- **Rationale**: the user sees one row per project; hiding some of its folders would change the
  row's size and dates under them, and the sort and the filter would disagree.
- **Alternatives considered**: filter each finding before grouping (a project row would show only
  its old folders; its total would no longer be the project's).

## 3. Units

- **Decision**: a month is 30 days and a year 365 days (as `relativeDate`); sizes are decimal
  (1 GB = 10^9 bytes, as `formatBytes`). The comparison is on bytes and ms, never on labels.
- **Rationale**: a row that reads "2 months ago" passes "2 months"; a row that reads "1.2 GB"
  passes "1 GB". The one mismatch is rounding (999.96 MB reads "1.0 GB" and does not pass), noted
  in the spec's edge cases.

## 4. Unknown values

- **Decision**: unknown Updated → hidden while an age filter is on; unknown size (`sizeUnknown`:
  a tool command or a System item without a size, today's "Size unknown") → hidden while a size
  filter is on. An Updated date in the future counts as age 0.
- **Rationale**: a filter keeps rows that are shown to pass; the safe reading of "unknown" is "not
  shown to be old or big". The sort already puts unknown dates last for the same reason.

## 5. Keeping ticks and the filter in step

- **Decision**: `App` keeps the filters (`useFilters`) and runs an effect on every change of the
  report or the filters that unticks every Safe or Needs review finding outside `shownIds`. The
  removal request (`onRemove`) also keeps only findings in `shownIds`.
- **Rationale**: Safe items are ticked after every scan (`initialSelection`), so unticking only on
  a filter change would leave hidden items ticked after a rescan. The second guard covers the one
  render between a new report and the effect. Unticking is one way: clearing a filter never ticks.
- **Alternatives considered**: keep hidden ticks and say so in the footer (the user chose to
  untick); filter `checked` only at removal time (the footer would count items the user cannot
  see).

## 6. Own values

- **Decision**: each picker is a `<select>` with the presets and "Own…"; "Own…" shows a number
  field (days; or MB/GB with a unit picker). A number ≥ 0 (whole for days, decimals allowed for a size,
  such as 1.5 GB) applies on Enter or when the field loses focus; 0 is Any; any other text puts
  the field back to the value in force. Amended 2026-12-19: it first applied per keystroke, and
  "5" on the way to "500" hid, and so unticked, items the user meant to keep.
- **Rationale**: the presets cover the user's examples ("2 month", "more than 1 Gb") in one pick;
  "100 day" needs the own value.

## 7. Where it lives

- **Decision**: renderer only; no settings, no IPC, no core change. The CLI, System, Large folders
  and Apps and folders are not filtered.
- **Rationale**: the user asked for the two lists and chose "kept while the app runs"; the order of
  the lists lives the same way (`useSorts`).
