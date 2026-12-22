# Research: Collapsible cleanup runs on the Quarantine page

## R1. Disclosure element

- **Decision**: a `button` with `aria-expanded` and `aria-controls` around the run's title and
  held line, next to the run's tick box; the items list renders only while open.
- **Rationale**: the head holds a tick box, and an interactive control inside a `<summary>` is
  awkward (a click on the tick box would also toggle the `<details>` unless every handler stops
  it, and screen readers announce the summary's content oddly). A separate button keeps the tick
  box out of it (FR-006), is reachable by Tab, and Enter and Space work natively (FR-005).
- **Alternatives considered**: `<details>`/`<summary>` as the project groups use (rejected for the
  tick box reason above; its open state is also the DOM's, not React's, so keeping it across a
  reload needs extra wiring); a clickable `div` (rejected: no keyboard access without rebuilding
  a button).

## R2. Where the open state lives

- **Decision**: `QuarantinePage` holds `Set<runId>` in React state, empty at mount; after every
  reload it is pruned to the run IDs in the new list.
- **Rationale**: the page unmounts when the user goes to another page, so every visit starts
  collapsed (FR-001); a reload (restore, purge) keeps the component, so opened runs stay open
  (FR-008). Pruning drops runs that vanished.
- **Alternatives considered**: saving it in settings or session storage (rejected: the user chose
  collapsed on every visit).

## R3. Render closed items or not

- **Decision**: do not render the items of closed runs.
- **Rationale**: lighter page with many runs; hidden checkboxes would otherwise still be in the
  DOM for scripts but not for people. Ticks live in page state, so nothing is lost (FR-007).
- **Alternatives considered**: render with `hidden` (rejected: no benefit to users, and tests
  would pass while the user could not see the rows).

## R4. Effect on the tests

- **Decision**: `yarn smoke`'s Quarantine script and the e2e spec open the runs they tick in
  first; a new e2e test covers collapsed by default, ticking a closed run and the open state
  after a restore.
- **Rationale**: both find item tick boxes by `data-testid="quarantine-item"`, which exist only
  in open runs now. The run's button gets `data-testid="quarantine-run-toggle"`.
