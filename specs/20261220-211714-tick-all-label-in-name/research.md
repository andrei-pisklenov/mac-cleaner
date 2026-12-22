# Research: Select-all boxes are named by the words they show

## 1. Where the name comes from

- **Decision**: an optional `name` prop on `MasterCheckbox`, the box's whole accessible name
  (`aria-label`), given instead of `label`; the dialog builds the visible text once and passes the
  same string (tick-all) or the string plus ": <short warning>" (group).
- **Rationale**: WCAG 2.5.3 wants the visible words at the start of the name. One string for both
  means the number and the words never drift. `MasterCheckbox` is shared (lists, Quarantine,
  Remove app); an optional prop leaves those names untouched.
- **Alternatives considered**: dropping the `aria-label` and letting the wrapping `<label>` name
  the box (works for tick-all, but the group box is not in a `<label>` and its visible text is the
  same in every group, so it would lose the distinct name FR-005 asks for); changing what `label`
  means for every caller (touches boxes outside this feature).

## 2. The group box's suffix

- **Decision**: keep today's suffix, the group's clipped short warning, after a colon:
  "All 2 under this warning: <short warning>".
- **Rationale**: two groups of the same size show the same words; the suffix keeps the names
  distinct (calm-removal-dialogs FR-005) and tells a screen reader user which warning it is.
- **Alternatives considered**: the group's position ("group 2 of 3") instead of the warning (less
  telling); the full warning (too long to speak).

## 3. The other select-all boxes (User Story 3)

- **Decision**: the same `name` prop, set to the exact visible string: "All data folders · <n>"
  (Remove app), "Select all · <n item(s)>" (Quarantine page, the lists).
- **Rationale**: each sits alone in its dialog, page or list, so its visible text is already a
  distinct name; the "·" is read as punctuation, so "Select all" and "All data folders" are what a
  voice control user says. Keeping the wrapping `<label>` lets a click on the words tick the box.
- **Alternatives considered**: dropping the `aria-label` so the `<label>` text names the box (the
  same result for the Quarantine and lists' boxes, but Remove app's box sits in `PickRow` and the
  explicit name keeps all five boxes built the same way); adding the app's name or the list's name
  after the visible text (not needed: one such box per screen).
