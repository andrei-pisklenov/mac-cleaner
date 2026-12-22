# Contract: the deleting process

## Core API (`packages/core/src/removal/`)

- `purgeEntry(home, entry, deleter?)` (`moves.ts`): today's checks (both real paths exist; the
  entry is its own real path, strictly inside the real quarantine root, matched by the deny-list's
  quarantine entry), then the names from `home` to the entry (each a single component), `stat` of
  `home` and `lstat` of the entry (refused when it is a link), then one request. Resolves when the
  stored entry is gone, with `{ note }` when the delete reported a problem all the same (spec
  FR-011); otherwise throws an `Error` whose message is the reason of
  [data-model.md](../data-model.md). Without `deleter` it opens one and closes it.
- `openDeleter(spawn?, options?)` (`delete-protocol.ts`): `{ deleteEntry(request), close() }`.
  Starts the process at the first request; one request at a time; a reply that does not parse,
  a process that exits or fails to start, and the time limit (`options.timeoutMs`, default
  600,000 ms) end the request with the matching reason and kill the process; the next request
  starts a new one. `close()` kills it.
- `setDeleteProcess(spawn)` (`delete-protocol.ts`, exported from core): the spawner every later
  `openDeleter()` uses; `null` restores the default (`forkDeleteProcess`, `delete-fork.ts`).
- `serveDeletes(port)` (`delete-serve.ts`, the only module behind `@mac-cleaner/core/delete-process`,
  with the types): the process side; answers each request with `deleteEntryHere(request)`
  (`delete-walk.ts`).
- `purgeItems` (`purge.ts`) opens one deleter per call and closes it in `finally`.

## The walk (`deleteEntryHere`, `delete-walk.ts`)

Runs only inside a deleting process: it calls `process.chdir`. Synchronous `fs` calls only, so no
other work runs between a check and the step it guards. Steps as in [research.md](../research.md)
section 2: `chdir(home)` and confirm it, then each name of `steps` (`lstat`: a plain folder on the
same volume, not a link; `chdir`; `stat('.')` equal), then the entry (`lstat` equal to the purge's
identity), then the entry's tree with a stack of its own. Every identity is device and inode from
`lstatSync`/`statSync`. It never calls a function that follows a link to delete or list
(`unlinkSync` and `rmdirSync` by name, `readdirSync('.', { withFileTypes: true })`); only folders
and entries of unknown type are `lstat`ed, for the identity their entering is checked against. A
folder on another volume than the entry is noted (EXDEV) and never entered. After a `chdir` that
fails, `stat('.')` must still be the folder it stood in, or the walk stops.

## Spawners

| Where | Spawner | Entry | Environment |
|---|---|---|---|
| CLI, tests | `forkDeleteProcess` (`child_process.fork`) | `packages/core/src/removal/delete-worker.ts` | `{}`, `execArgv: []`, stdio `ignore`/`ignore`/`inherit`/`ipc` |
| App (dev and packaged) | `spawnUtilityDeleteProcess` (`utilityProcess.fork`, `apps/desktop/src/main/deleteProcess.ts`) | `out/main/deleteWorker.js` (built from `apps/desktop/src/main/deleteWorker.ts`) | `{}`, stdio `ignore`, service name "Mac Cleaner deleting" |

The forked process exits when its channel closes (the purge closed it or the parent died). The
utility process spawner also ends a request on Electron's `error` event, and sends nothing once it
was killed, also when it was killed before it started.

## Lint

- `CHILD_PROCESS_FILES.core` gains `packages/core/src/removal/delete-fork.ts` and nothing else.
- `@typescript-eslint/no-restricted-imports`: production code outside the removal module may not
  import `@mac-cleaner/core/delete-process` nor `**/removal/delete-{walk,serve,protocol,fork}*`;
  only `apps/desktop/src/main/deleteWorker.ts` and `deleteProcess.ts` may import the subpath.
- `delete-walk.ts` lives in the removal module, the one place allowed to delete.
