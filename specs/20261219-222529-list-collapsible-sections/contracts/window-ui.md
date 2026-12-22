# Contract: section headers of the findings lists

What the window shows and what the tests rely on.

## Header

- Element: `<button type="button" class="group section-toggle" aria-expanded="true|false"
  aria-controls="<list>-section-<key>" data-testid="section-<key>">`, inside the list, before the
  section's rows; a chevron icon first, then the text.
- Text (`sectionHeader`), " · " between parts, counts from `plural`:
  - `ready`: "Ready · N items · SIZE" (Safe), "You can choose · N items · SIZE" (Needs review)
  - `waiting`: "Waits until an app quits · N items · SIZE"
  - `byTool`: "Removed by its own tool · one at a time · N items · SIZE" (an item the app can run),
    "Removed by its own tool · you run the command · N items · SIZE" (otherwise),
    "Shown only · N items · SIZE" (System)
  - closed with ticked rows: the text above + " · M selected"
- No header when the section has no rows (after the filter).

## Rows

- `<div id="<list>-section-<key>" role="group">` holding the section's rows, rendered only while the
  section is open.

## Unchanged

- Select all (`data-testid="select-all"`), its label and count; the footer; the removal buttons;
  the confirmation dialogs; the filter bar and its "shows N of M" line (rows of closed sections
  count as shown).
