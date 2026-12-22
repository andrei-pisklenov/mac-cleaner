# Quickstart: validate Large folders

Everything here runs on temporary trees and fixture homes. Do not measure or change your own home
folder to try the view (constitution, Principle VI).

## Prerequisites

```bash
corepack enable
yarn install
```

## Unit tests

```bash
yarn test largeFolders timeLeft walkCountStore LargeFolders
```

| File | What it proves |
|---|---|
| `packages/core/src/measure/tree.test.ts` | Level-by-level sizes, largest first; depth limit; libraries and `.git` sized without listing, also deeper than the levels; protected and synced folders never entered; links not followed, hard links once; a subfolder as its own root; protected roots, links and outside folders refused; unreadable folders counted; cancel |
| `apps/desktop/src/main/largeFoldersService.test.ts` | `~` paths only; subfolders from the cache, deeper ones by a new walk, path bar home; protected folders never listed; links to findings and coverage; unknown IDs and no walk during a scan; a folder replaced by a link refused; Measure again updates the folders above; opening deeper leaves them as measured; the time-left wiring (first walk, kept count, restart, Measure again, share before the walk starts, inode scaling, deeper folders, no count from a subfolder) |
| `apps/desktop/src/main/timeLeft.test.ts` | The steps; no estimate on a first walk; share at once, time left after 10 s; counts down without rising; "almost done" from 99 %; dips and sustained slowdowns; fast first moment; leaning on the previous speed; nonsense speeds and time going back ignored; inode scaling and its limits |
| `apps/desktop/src/main/walkCountStore.test.ts` | Counts only; an older file without a duration; a broken file is no count; validation |
| `apps/desktop/src/renderer/src/model/progress.test.ts` | Time left in words, elapsed time, the progress line on first and later walks |

Expected: all pass.

## Smoke test

```bash
yarn smoke
```

Builds the app and starts it hidden on a fixture home. Expected line: `SMOKE LARGE FOLDERS OK`,
which checks through the bridge and the window that Home lists `workspace` and `Library` sorted,
the path bar `Home/workspace`, a `node_modules` folder linked to Needs review, coverage inside
`workspace`, Mail `closed`, the Photos library `size-only`, no absolute path, and that the link
opens Needs review (`apps/desktop/src/main/smoke/exclusions.ts`).

## End-to-end test

```bash
yarn e2e
```

About a minute, hidden window, fixture homes, never takes focus. The spec
`apps/desktop/e2e/large-folders.spec.ts` scans, measures, opens `workspace` and `old-app`, follows
the link to Needs review and comes back to Home through the path bar.
