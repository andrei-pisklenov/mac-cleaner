# Implementation Plan: Mac Cleaner never follows a link in its own data folders

**Branch**: `claude/data-files-no-links` | **Date**: 2026-12-21 | **Spec**: [spec.md](./spec.md)

## Summary

One small module in core, `packages/core/src/removal/data-files.ts`, becomes the only way into Mac
Cleaner's three data folders. It takes an absolute path below one of them, finds the home folder in
front of the data folder's name, and walks down one name at a time. Each step looks at one name
inside a folder that is addressed by its device and inode through macOS's `/.vol/<dev>/<ino>/`
(never by path), refuses a link or anything that is not a plain folder (and, for Mac Cleaner's own
folders, one not owned by the user), and creates a missing folder (0700) the same way. At the end
it opens or creates the file by its name in that identified folder with `O_NOFOLLOW` and
`O_NONBLOCK`, checks the open file (`fstat`: plain file, the user's, one name), and only then reads
or writes. Whole-file writes create a random temporary name with `O_EXCL` and rename it over the
old name inside the same identified folder; the action log is appended after the same checks.
Every caller moves to it: the journal (`realIo`, `readManifest`, `listRuns`), the run lock, the
quarantine root and run folders, the statistics and History reads, `readExclusions`, the app's
`SettingsStore` and `WalkCountStore`, and the CLI's `PlanStore`. The app checks its settings
folder the same way before it hands it to Electron. Separately, `checkFixtureHome` gets the
folders' identities from `index.ts` and refuses a fixture that is, holds or lies inside the real
home by device and inode, and any fixture spelled through `/System/Volumes/`. A packaged build takes
the fixture's temporary folder from `getconf DARWIN_USER_TEMP_DIR` (`apps/desktop/src/main/userTempFolder.ts`,
fixed path, no shell, empty environment, timeout) instead of TMPDIR, and "inside the temporary
folder" is judged by device and inode (FR-011).

After the second review (FR-012, FR-013): a refused run mode ends at once, before Chromium starts;
the window uses an in-memory session (`WINDOW_PARTITION`, with `app:` served and permissions denied
on it); Chromium's `sessionData` is a new folder of each start (`sessionDataFolder`: the app's in
the per-user temporary folder, a test run's as `Session-<hex>` inside the fixture's settings
folder), while `userData` stays the settings folder for the single-instance lock; the per-start
folders are left to macOS's temporary-folder clean-up rather than deleted by a walk another program
could redirect. `RunMode` keeps the fixture's identity, and `fixtureUnchanged` is checked right
before the smoke removal and purge steps and the purge at start.

## Technical Context

**Language/Version**: TypeScript 6.0 (`strict`, ESM) on Node 24 (Electron 45)

**Primary Dependencies**: none new; Node `fs` (sync metadata calls, `fs.promises` for reading
content) and `crypto.randomBytes`

**Storage**: the existing data files, unchanged in format; see [data-model.md](./data-model.md)

**Testing**: Vitest on fake homes in the temporary folder (`data-files.test.ts`: every refusal,
the swap seam, hard link, named pipe, owner; plus the callers' own tests:
`journal`/`lock`/`quarantine`, `stats`, `history`, `exclusions`, `settings`, `walkCountStore`,
`plan`, `runMode`), the review's `symlink-write.mjs` and a swap racer in the scratchpad, `yarn
smoke`, `yarn e2e`, `yarn package` + `smoke:packaged`

**Target Platform**: macOS 13+ (Electron's minimum), APFS or HFS+ home volume

**Project Type**: desktop app (Electron) with a shared core library and a CLI

**Performance Goals**: a few metadata calls per folder level; no change the user can notice

**Constraints**: no native module; no `process.chdir` in the app or CLI process (research R2);
rename and unlink stay in `packages/core/src/removal/` (constitution IV, ESLint unchanged except
one test file allowed to start `mkfifo`); agent A owns moves/restore/purge, so `quarantine.ts`
changes only where it makes folders and removes its empty run; `JournalIo` keeps its shape

**Scale/Scope**: one new core module and its test; changes in `journal.ts`, `lock.ts`,
`quarantine.ts` (folders only), `stats/history.ts`, `stats/stats.ts`, `exclusions.ts`, the app's
`settings.ts`, `walkCountStore.ts`, `runMode.ts`, `index.ts`, `testServices.ts`, `userTempFolder.ts`,
`window.ts`, `appProtocol.ts`, `removalViews.ts`, `smoke/run.ts`, `smoke/exclusions.ts`, the CLI's
`plan.ts`, `commands/plan.ts`, `commands/remove.ts`; e2e `guard.spec.ts` and `settings.spec.ts`;
SECURITY.md, `docs/architecture.md`, README, six older specs (pointer lines)

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Principle | How this change meets it | Result |
|---|---|---|
| I. Scanning only reads | A scan still writes nothing; reads of data files only get stricter | PASS |
| II. Safe is an allowlist | Untouched | PASS |
| III. Protected data is never offered | The app's own data stays deny-listed; the new checks make sure its writes never reach protected data through a link | PASS |
| IV. Removal is guarded | Rename and unlink of data files stay in `packages/core/src/removal/`; `settings.ts` loses its own ESLint exception because the atomic save moves into the removal module; the helper refuses any path outside the three data folders, so it can never touch the user's files | PASS |
| V. Explain every item | Every refusal names the place with `~` and says what to do (FR-006) | PASS |
| VI. Real home never a test subject | Tests use fake homes; the fixture check gets stronger (FR-009); experiments run in the scratchpad | PASS |
| VII. Open, local | No binaries, no network; no native module (uses `/.vol` paths and open flags Node passes through) | PASS |
| Constraints: system commands | The packaged app's test run starts `/usr/bin/getconf` (fixed path, no shell, empty environment, 5 s timeout) only with a fixture home; one test starts `/usr/bin/mkfifo` (fixed path, no shell) | PASS |

Re-check after Phase 1: unchanged, PASS. The constitution names "the atomic save of
`settings.json`" as an ESLint exception; after this change that exception is no longer needed in
`settings.ts`. The sentence stays true as a list of allowed kinds, so no amendment is made here;
it is listed for the owner as a wording follow-up.

## Project Structure

### Documentation (this feature)

```text
specs/20261221-122204-data-files-no-links/
├── spec.md
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/
│   └── data-files.md
├── checklists/requirements.md
└── tasks.md
```

### Source Code (repository root)

```text
packages/core/src/
├── removal/
│   ├── data-files.ts          # new: the only way into the data folders
│   ├── data-files.test.ts     # new
│   ├── journal.ts             # realIo, readManifest, listRuns through data-files
│   ├── lock.ts                # lock create/read/remove through data-files
│   └── quarantine.ts          # plainQuarantineRoot, run folders, removeEmptyRun (folders only)
├── stats/{history,stats}.ts   # action log reads
└── exclusions.ts              # settings read
apps/desktop/src/main/
├── settings.ts, walkCountStore.ts, testServices.ts
├── runMode.ts                 # identity check of the fixture
└── index.ts                   # settings folder check before app.setPath; identities for runMode
apps/cli/src/
├── plan.ts                    # PlanStore
└── commands/{plan,remove}.ts  # refusal text, exit code 3
eslint.config.js               # data-files.test.ts may start /usr/bin/mkfifo
SECURITY.md, docs/architecture.md
```

**Structure Decision**: the helper lives in the removal module because it renames and removes
files (ESLint allows that only there) and because every caller that changes data files is either
there already or reaches it through `@mac-cleaner/core`.

## Complexity Tracking

| Violation | Why Needed | Simpler Alternative Rejected Because |
|-----------|------------|-------------------------------------|
| Paths through `/.vol/<dev>/<ino>/<name>` | The only way pure Node has to name a file relative to a folder by identity (no `openat`/`renameat`); a racer replaced a protected file 23 times in 20,000 writes by path and 0 times through `/.vol` | `process.chdir` changes the folder of the whole app or CLI process while other work runs; a separate process per write adds a process start to every save and a new packaged entry; checking identity before and after a rename only notices once the protected file is gone (research R1, R2) |
| `userTempFolder.ts` may start `/usr/bin/getconf` | The per-user temporary folder (confstr `_CS_DARWIN_USER_TEMP_DIR`) has no Node API; `os.tmpdir()` follows TMPDIR and Electron's temp path follows `MAC_CHROMIUM_TMPDIR` (both checked) | A native module (not allowed); trusting the environment (the finding) |
| One test file may start `/usr/bin/mkfifo` | Node cannot make a named pipe, and FR-003's "never wait on a special file" needs one to fail without `O_NONBLOCK` | Leaving the pipe untested would leave a check without a test (FR-010) |
