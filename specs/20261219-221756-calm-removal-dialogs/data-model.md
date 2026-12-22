# Data Model: Calmer removal confirmation dialogs

Renderer only, nothing stored.

## WarningGroup

- `key`: the main warning text, or the entry's ID when it has none.
- `warning`: the main warning text in full, or null.
- `rows`: `WarningRow[]`, largest first.
- `bytes`: the rows' total.
- Groups are ordered by their largest row (the entries' order), so the largest item's group comes
  first.

## WarningRow

- `entry`: the dialog's `Entry` (one finding, or a project's folders as one row).
- `extra`: `ExtraWarning[]`, the entry's other warnings in first-seen order.

## ExtraWarning

- `short`: the line under the row: the text without parenthesised parts.
- `full`: the full text with the folders it applies to (`attributedText`); shown in the opened
  part when it differs from `short`.

## Ticks

Unchanged: a set of finding IDs. A row tick is `setAll` over its entry's member IDs, a group tick
over all its rows' member IDs; the request sends the set as `confirmation.acknowledged`.
