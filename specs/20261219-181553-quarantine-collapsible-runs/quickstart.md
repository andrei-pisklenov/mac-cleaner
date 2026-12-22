# Quickstart: Collapsible cleanup runs on the Quarantine page

## Automated

```bash
yarn check   # lint, typecheck, unit tests, build
yarn smoke   # the Quarantine script opens runs, ticks, purges and restores on a fake home
yarn e2e     # apps/desktop/e2e/quarantine.spec.ts: collapsed by default, tick a closed run, open state after restore
```

## By hand (fake home)

1. `node apps/desktop/scripts/smoke.mjs --screenshots <dir>` (read only on your home folder)
   saves a screenshot of the Quarantine page; it opens every `details` but not the run buttons,
   so it shows the collapsed rows.
2. In `yarn dev` on a fake home (see `docs/architecture.md`), quarantine items in two cleanups:
   - The page shows two rows with date, item count and held line; no items.
   - Click one row: its items show, the chevron turns, the other row stays closed.
   - Tick the closed row's tick box: the footer counts its items; the row stays closed, and its
     title ends in "· N selected" with the same N as the footer.
   - Open the row, untick one item, close it: the title shows one fewer; open, the count is gone.
   - Press Restore: the opened row stays open, the closed one stays closed.
   - Go to History and back: both rows are closed.
3. Tab to a row's button and press Space and Enter: it opens and closes.
