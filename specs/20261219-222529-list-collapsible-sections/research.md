# Research: Collapsible sections in the findings lists

## Where the fold lives

- **Decision**: App state, one `Set<SectionKey>` of closed sections per list (`hooks/useFolds.ts`).
- **Rationale**: FR-004 keeps the fold across page changes and scans; FindingList unmounts on a page
  change, so state inside it would reset (that is what the Quarantine runs want, not this). The
  sort (`useSorts`) and the filters (`useFilters`) already live in App for the same reason.
- **Alternatives**: FindingList state (resets on every page change, rejected by the user's choice);
  settings.json (survives restarts, rejected by the user's choice).

## Ticks in a closed section

- **Decision**: unchanged tick state; a closed header with ticked rows adds " · N selected".
- **Rationale**: the user's choice, following the Quarantine runs amendment. Ticks are keyed by
  finding ID in App, independent of rendering; Select all, the footer and `onRemove` already read
  every row that passes the filter. The confirmation lists every entry, so nothing moves unseen.
- **Alternatives**: untick on close (like the filters; rejected by the user), first section not
  foldable (rejected by the user).

## Header text

- **Decision**: one pure function `sectionHeader(list, key, rows, selected)` in `model/sections.ts`
  builds every header: name, qualifier (tool sections), item count, size, and " · N selected" when
  given. FindingList passes `selected` only for a closed section.
- **Rationale**: the three header texts were inline template strings; the fold adds a count and a
  branch, which is easier to test as a pure function. The item count is added to every header so a
  closed header says how much it holds (FR-003); "Ready" and "Shown only" already had it.
- **Alternatives**: count only on closed headers (headers would change length on click; rejected).

## Disclosure control

- **Decision**: the header is a `<button aria-expanded aria-controls>` with the chevron icon that
  turns 90° when open, the same look as `.run-toggle` on the Quarantine page; the rows sit in a
  `div` with the `id` the button controls (rendered only when open, like the Quarantine runs).
- **Rationale**: a native button gives Enter, Space and focus for free; the same chevron keeps the
  app consistent.

## Details panel and Large folders

- **Decision**: the details pick the selected row only from open sections, else the first row of an
  open section, else nothing; Large folders' `onOpenFinding` opens the target's section (computed
  with `sectionOf`) next to clearing a filter that hides it.
- **Rationale**: same rule as the filters' edge case (the details never show a row the list hides),
  and the jump must land on a visible row.
