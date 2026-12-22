# Data Model: Collapsible sections in the findings lists

## SectionKey

`'ready' | 'waiting' | 'byTool'`, the three sections `listSections` (now in model/sections.ts, built on `sectionOf`) already
splits a list into:

| Key | Safe to remove | Needs review | System |
|---|---|---|---|
| `ready` | Ready | You can choose | (none: System items are not moved by the app) |
| `waiting` | Waits until an app quits | Waits until an app quits | (none) |
| `byTool` | Removed by its own tool | Removed by its own tool | Shown only |

`sectionOf(finding)`: `byTool` when its removal is not quarantine, else `waiting` when something
blocks it, else `ready`; the same split as `listSections`.

## Folds

`Record<ListName, ReadonlySet<SectionKey>>`: the sections the user closed in each list. Starts empty
for every list (all open). Changes only by the user's click on a header (toggle) or Large folders'
jump (removes the target's key). Not cleared by a scan, a filter change or a removal; gone when the
app quits.

## Derived on render (no state)

- A section's rows: as today (filtered, sorted entries). A section with no rows renders nothing.
- The header's selected count: rows of the section with at least one ticked, selectable member (the
  footer's count), shown only while the section is closed and the count is above 0.
- The details' entry: the selected one when it lies in an open section, else the first row of the
  first open section, else none.
