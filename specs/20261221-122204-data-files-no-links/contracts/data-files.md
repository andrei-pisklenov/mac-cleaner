# Contract: `packages/core/src/removal/data-files.ts`

Internal to the monorepo (exported through `@mac-cleaner/core`). Every path argument is absolute
and lies in one of the three data folders (data-model.md); any other path throws a plain `Error`
("not a Mac Cleaner data path") before touching the disk.

| Function | Does | Missing place | Link / not plain / not the user's |
|---|---|---|---|
| `ensureDataFolder(folder)` / `ensureDataFolderSync(folder)` | creates missing levels (0700), checks all | created | throws `DataPlaceRefused` |
| `createDataFolder(folder)` | parent as above; the last level created exclusively | — | throws; EEXIST rethrown |
| `writeDataFile(file, text)` | temp (`O_EXCL`) + rename in the identified folder; folders created | created | throws, old file untouched, temp taken back |
| `appendDataFile(file, text)` | opens (creates only as new) and appends after `fstat` checks; folders created | created | throws, nothing written |
| `createDataFile(file, text, { makeFolders })` | new file only; `false` when the name exists | `ENOENT` rethrown unless `makeFolders` | throws |
| `readDataFile(file)` | text, after `fstat` checks | `null` | throws |
| `removeDataFile(file)` | unlinks the entry (a link as a link) | `false` | folders on the way refused |
| `removeDataFolder(folder)` | removes an empty folder | — | refused |
| `listDataFolder(folder)` | names in the folder | `null` | throws |
| `isDataPlaceRefused(error)` | type guard | | |

`dataFileHooks` (tests only; production never sets it): `uid` (the owner the checks expect) 
`afterLook(name)` (runs after a folder name was checked and before the next step uses it) and
`volRoot` (replaces `/.vol`, so a test can stand for a disk without it).

Callers and what they do with `DataPlaceRefused`: see spec FR-006 and FR-007.
