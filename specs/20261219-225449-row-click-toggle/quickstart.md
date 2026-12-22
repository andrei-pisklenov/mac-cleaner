# Quickstart: A click on a row ticks its box

Prerequisites: `corepack enable`, `yarn install`. Everything runs on fake homes.

1. `yarn check`: lint, typecheck, unit tests, build.
2. `yarn smoke`: the app still starts, scans and removes on a fake home.
3. `yarn e2e` (about a minute, hidden window):
   - `quarantine.spec.ts`: a click on an item's title ticks it and the footer counts it; a second
     click unticks it; a click on the box toggles it once; a click on a folder row inside an open
     project ticks that folder, the project and the cleanup stay open; a drag across a path does
     not tick, and the next clicks on rows still do; the row shows the pointer
     ([contract](./contracts/window-ui.md));
   - `app-removal.spec.ts`: a click on a data folder's name unticks it and the total drops; the
     "All data folders" row unticks and ticks them all; the app's own row does nothing; with a
     second copy of the app installed, the boxes are disabled, a row click changes nothing and the
     row shows no pointer;
   - every other spec passes unchanged (SC-002).
4. By hand (`yarn dev`): the pointer shows on the rows that tick and not on rows without a box.
