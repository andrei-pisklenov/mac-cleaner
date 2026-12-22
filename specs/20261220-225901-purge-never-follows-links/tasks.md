---

description: "Task list for: deleting a quarantine entry for good never follows a link swapped in during the delete"
---

# Tasks: Deleting a quarantine entry for good never follows a link swapped in during the delete

**Input**: Design documents from `specs/20261220-225901-purge-never-follows-links/`

**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/delete-process.md

**Tests**: requested by the spec (SC-001 to SC-004) and the constitution (tests for what changed,
fake homes only).

**Organization**: tasks are grouped by user story.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies)
- **[Story]**: Which user story this task belongs to (US1, US2)

## Phase 1: Setup

- [X] T001 Add the export `"./delete-process": "./src/removal/delete-protocol.ts"` to packages/core/package.json, and add `packages/core/src/removal/delete-fork.ts` (only it) to `CHILD_PROCESS_FILES.core` in eslint.config.js with a comment naming the deleting process (contracts/delete-process.md, Lint)

---

## Phase 2: Foundational (the walk and its process)

**Purpose**: the deleting process both stories rely on.

- [X] T002 Write the walk `deleteEntryHere(request, hooks?)` in packages/core/src/removal/delete-walk.ts per research.md 2 and contracts/delete-process.md: `chdir` to `data-model.md` Delete request.parent and confirm Delete request.parentDevice / Delete request.parentInode, `lstat` Delete request.name (a single component; refuse `/`, `.`, `..`) and confirm Delete request.device / Delete request.inode, unlink a non-folder, walk a folder (chdir, confirm, list `.`, lstat each child, recurse or unlink by name, chdir `..`, confirm the parent, rmdir); synchronous `fs` only; stop at the first identity mismatch and return the `changed` reply; pass over other errors, keeping the first one's path relative to the entry and its code, and return the `problems` reply; the replies set data-model.md Delete reply.kind (`changed` or `problems`), Delete reply.path (relative to the entry, never absolute), Delete reply.code and Delete reply.more; an optional `hooks.beforeEnter(name)` lets tests change a folder in the instant before `chdir`
- [X] T003 Write packages/core/src/removal/delete-protocol.ts: the request and reply types (data-model.md Delete request, Delete reply), `parseReply` (rebuilds data-model.md Delete reply.kind, Delete reply.path, Delete reply.code and Delete reply.more field by field and refuses a reply whose id is not the data-model.md Delete request.id it waits for), `serveDeletes(port)` (process side, calls `deleteEntryHere`), `openDeleter(spawn?, { timeoutMs })` (one request at a time, starts the process on first use, 600,000 ms default limit, kills it on a time limit, an exit, a start error or an unparsable reply and maps each to its reason in research.md 6; the next request starts a new process; `close()`), `setDeleteProcess(spawn | null)`, and the `DeleteProcess` / `SpawnDeleteProcess` types
- [X] T004 [P] Write packages/core/src/removal/delete-fork.ts (`forkDeleteProcess`: `fork` of `delete-worker.ts` with `env: {}`, `execArgv: []`, stdio `ignore`/`ignore`/`inherit`/`ipc`) and packages/core/src/removal/delete-worker.ts (IPC entry for `serveDeletes`, exits on `disconnect`), following packages/core/src/measure/fork.ts and worker.ts
- [X] T005 In packages/core/src/removal/moves.ts make `purgeEntry(home, entry, deleter?)` keep today's checks, refuse a link, take the entry's and its folder's `lstat` identities and send one request whose fields are data-model.md Delete request.parent (the folder's checked real path), Delete request.parentDevice, Delete request.parentInode, Delete request.name (the entry's base name), Delete request.device and Delete request.inode; after the reply, `lstat` the entry: gone resolves, otherwise throw with the reason of data-model.md "Purge outcome per item"; without `deleter`, open one and close it; remove the recursive `rm`
- [X] T006 In packages/core/src/removal/purge.ts open one deleter in `purgeLocked` (only when an item needs deleting), pass it to `purgeEntry` for every item and close it in `finally`; export `setDeleteProcess` from packages/core/src/removal/index.ts and packages/core/src/index.ts

**Checkpoint**: the existing purge tests run through the forked deleting process.

---

## Phase 3: User Story 1 - A purge deletes only what is inside the stored entry (Priority: P1) 🎯 MVP

**Goal**: no swap of a folder for a link, during or before the delete, makes it delete outside
the stored entry.

**Independent Test**: the race test in packages/core/src/removal/delete-walk.test.ts.

- [X] T007 [US1] Tests in packages/core/src/removal/delete-walk.test.ts, all in the temporary folder (the race runs through the forked process; the deterministic cases call the walk in the test process, which Vitest's default forks pool allows, and restore `process.cwd()` after each test): the race (a stored entry of a few hundred folders under a fake home's quarantine, an outside folder with files, a racer that renames each folder not yet deleted away and puts a link to the outside folder in its place while `purgeEntry` runs through the forked process; a few timings; every outside file stays; the item is complete or partly deleted with the reason of FR-003) (SC-001); deterministic cases with `deleteEntryHere` and `hooks.beforeEnter`: a folder swapped for a link to an outside folder right before `chdir` gives `changed` and the outside folder keeps every file; a folder swapped for another folder (same name, other inode) gives `changed`; the folder the walk is in moved away gives `changed` on the way up; a link inside the entry is removed as a link (US1/AC2); a single-file entry; a request whose entry or parent identity does not match deletes nothing
- [X] T008 [US1] Test in packages/core/src/removal/purge.test.ts: an entry nothing touches is purged and gone (US1/AC3); an entry whose folder is swapped for a link right before the purge's request (the identity check) stays partly deleted with a reason and deletes nothing outside
- [X] T009 [P] [US1] Write apps/desktop/src/main/deleteProcess.ts (`spawnUtilityDeleteProcess`: `utilityProcess.fork` of `deleteWorker.js`, `env: {}`, stdio `ignore`, service name "Mac Cleaner deleting") and apps/desktop/src/main/deleteWorker.ts (parentPort entry for core's `serveDeletes` from `@mac-cleaner/core/delete-process`), following measureProcess.ts and measureWorker.ts (a utility process ends with the app); add `deleteWorker: 'src/main/deleteWorker.ts'` to the main build input in apps/desktop/electron.vite.config.ts
- [X] T010 [US1] In apps/desktop/src/main/index.ts call `setDeleteProcess(spawnUtilityDeleteProcess)` at start, next to `setLogSource('app')`, before any purge (FR-007, FR-008)

**Checkpoint**: a purge in the CLI, the tests and the app deletes only inside the entry.

---

## Phase 4: User Story 2 - What cannot be deleted is reported as today (Priority: P2)

**Goal**: partly deleted stays as the guarded removal spec says, with honest reasons.

**Independent Test**: unreadable and unwritable folders in a stored entry on a fake home.

- [X] T011 [US2] Tests in packages/core/src/removal/delete-walk.test.ts and purge.test.ts: a folder without read and execute permission (0o000) and one without write permission (0o500) inside an entry: every other part is gone, the item is partly deleted with "Could not delete <relative path> (EACCES)" and " and <n> more" when there are more, one `error` line, a confirmed retry after the permissions are fixed purges it (US2/AC1, AC2; SC-003); the time limit with a fake process that never answers and `timeoutMs` 50 gives a reason starting "Deleting took longer than" and the process is killed, the reason's text for the default limit is "Deleting took longer than 10 minutes" (FR-005), and a fake process that exits gives "The deleting process stopped before it finished" (US2/AC3); keep the existing purge tests passing (SC-002)
- [X] T012 [US2] Test in packages/core/src/removal/delete-walk.test.ts: a tree deleted through `purgeEntry` takes less than three times Node's recursive `rm` of an equal tree plus three seconds (generous, so a busy machine cannot fail it), timing only the deletes, with a 60 s test timeout for building the trees; measure 20,000 files in 1,000 folders by hand against `/bin/rm -rf` and record it in research.md (SC-004)

---

## Phase 5: Polish & Cross-Cutting Concerns

- [X] T013 [P] SECURITY.md: remove the sentence that names this as a known open gap; say that deleting for good never follows links: each folder is confirmed by device and inode before anything in it is listed or deleted (FR-009)
- [X] T014 [P] docs/architecture.md: add this spec to the Features table; remove the follow-up bullet about the purge's recursive `rm` (FR-009)
- [X] T015 [P] specs/20261127-160314-guarded-removal/spec.md FR-015 and specs/20261219-235718-restore-safety/spec.md FR-013: a short pointer line to this spec, as earlier follow-up specs did (FR-009)
- [X] T016 `yarn check`, `yarn smoke`, `yarn e2e`, `yarn package` and `yarn workspace @mac-cleaner/desktop smoke:packaged`; confirm no Electron process is left running; then `/speckit-converge`

---

## Dependencies & Execution Order

- T001 first. T002 before T003 (serveDeletes calls the walk); T004 after T003; T005 after T003;
  T006 after T005.
- US1: T007 and T008 after T006; T009 after T003 (in parallel with T005 to T008); T010 after T009.
- US2: T011 and T012 after T006.
- Polish after both stories; T013 to T015 in parallel; T016 last.

## Parallel Examples

- After T003: T004 and T009 together.
- Polish: T013, T014 and T015 together.

## Implementation Strategy

1. MVP: Phases 1 to 3 close the vulnerability in the CLI, the tests and the app.
2. Phase 4 keeps what the user sees for partly deleted items honest.
3. Phase 5 updates the docs and runs every check, the packaged smoke run included (it proves the
   utility process deletes in the packaged app).

---

## Phase 6: Final delete-walk review fixes

Done after the final review of the delete walk. T017 replaces the request fields T002 and T005 cite (Delete request.parent,
Delete request.parentDevice, Delete request.parentInode) with data-model.md Delete request.home,
Delete request.homeDevice, Delete request.homeInode and Delete request.steps; T022 moves
`serveDeletes` (T003) to delete-serve.ts.

- [X] T017 [US1] M1: in packages/core/src/removal/delete-walk.ts reach the stored entry from data-model.md Delete request.home (confirmed against Delete request.homeDevice / Delete request.homeInode) one name of Delete request.steps at a time (lstat a plain folder on the same volume, chdir, stat('.') equal), then Delete request.name against Delete request.device / Delete request.inode; in packages/core/src/removal/moves.ts send only names below the home folder; test in packages/core/src/removal/delete-walk.test.ts that a run folder swapped for a link between the real-path check and the delete deletes nothing in the link's target, and that every folder on the way swapped for a link stops the walk (spec FR-006, Edge Cases)
- [X] T018 [US1] S1: note a folder on another volume than the entry (EXDEV) and never enter it, in packages/core/src/removal/delete-walk.ts (spec FR-010; not testable without mounting a volume)
- [X] T019 [US1] S2: worker-thread swapper tests in packages/core/src/removal/delete-walk.test.ts aimed at the check after entering (empty folders, a wait between the look and the chdir) and at the way up (full folders parked in the outside folder); each fails when its check is removed (SC-001)
- [X] T020 [US2] N1 and N3: the walk keeps its folders on a stack of its own (5,000 levels checked by hand, a 300-level test) and checks stat('.') after a failed chdir, in packages/core/src/removal/delete-walk.ts (spec Edge Cases)
- [X] T021 [US2] N2: a stored entry gone after a delete that did not finish as asked is purged with that reason on the item and its purge log line, in packages/core/src/removal/moves.ts and purge.ts, with a test in packages/core/src/removal/purge.test.ts (spec FR-011, data-model.md "Purge outcome per item")
- [X] T022 N4: packages/core/src/removal/delete-serve.ts holds serveDeletes and the types, the only module behind `@mac-cleaner/core/delete-process`; eslint.config.js lets only apps/desktop/src/main/deleteWorker.ts and deleteProcess.ts import it, and no production file outside the removal module import the deleting modules (contracts/delete-process.md, Lint)
- [X] T023 [US1] N5: apps/desktop/src/main/deleteProcess.ts ends a request on Electron's `error` event and sends nothing once killed, also before the process started (contracts/delete-process.md, Spawners)
- [X] T024 N7: the path of data-model.md Delete request.steps is `<QUARANTINE_FOLDER>/<run>/items`, no `runs` folder

---

## Phase 7: Re-review test gaps

Done after the re-review of the delete walk. The seams are test-only `WalkHooks`; the deleting process never
passes any, so the walk's behaviour is unchanged.

- [X] T025 [US1] R1: a hook between the walk's look at a folder above the entry and its chdir (`afterLook`), and a test in packages/core/src/removal/delete-walk.test.ts that swaps the run folder for a link to a victim with `items/1` at that moment, with the purge's identity taken through the link: the walk stops (changed) and the victim keeps its files; it fails when the check after each step down is removed (spec FR-006)
- [X] T026 [US1] R2: a seam for the device the three volume checks read (`deviceOf`) and one test per check in packages/core/src/removal/delete-walk.test.ts (a folder on the way down, the entry, a folder inside the entry on another device); each fails when its check is removed (spec FR-010)
- [X] T027 [US2] R3: a seam for the chdir into a folder inside the entry (`chdir`) and a test in packages/core/src/removal/delete-walk.test.ts in which a failed chdir moves into a folder holding files named like the entry's children: the walk stops (changed) and that folder keeps its files; it fails when the check after a failed chdir is removed (research.md 2, step 4)
