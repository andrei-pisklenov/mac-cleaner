# Data Model: Select-all boxes are named by the words they show

No new data or state. The boxes tick the same `acknowledged` set as before (`setAll` over the
dialog's or the group's member IDs).

| Box | Visible text | Accessible name |
|---|---|---|
| Tick all (more than one row) | `Tick all <n>: I have read every warning` | the same text |
| Group (two or more rows) | `All <n> under this warning` | `All <n> under this warning: <short warning>` |
| Remove app data folders (two or more) | `All data folders · <n>` | the same text |
| Quarantine page | `Select all · <n item(s)>` | the same text |
| Safe to remove / Needs review list | `Select all · <n item(s)>` | the same text |

`<n>` is the number of rows (dialog or group), data folders, or selectable rows (Quarantine,
list), with `<n item(s)>` the count and noun as the page already writes them; `<short warning>` is the group's first sentence,
clipped, as the dialog already builds it.
