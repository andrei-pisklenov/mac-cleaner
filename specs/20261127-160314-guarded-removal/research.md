# Research: Guarded removal

Decisions behind the built feature, moved from `docs/deletion-design.md` and `docs/PLAN.md`
(sections 2, 4.3 to 4.5, M2, Q1). Dates are the dates the decisions were made. Where the source
docs give no reason or no alternative, this file says so instead of guessing one.

## Docker and other tool commands (Q1, 2026-11-26)

- **Decision**: cache folders go to quarantine where possible (npm, Yarn, uv, Homebrew). The
  Docker build cache is Safe and deleted for good by Docker (`docker builder prune --all
  --force`). Unused images, stopped containers and volumes are report only, with the command shown
  for the user to run.
- **Rationale**: Docker cannot quarantine its build cache; its figure is space inside its disk
  image. Volume data cannot be recovered (rule catalog, `docker/unused-volumes`).
- **Alternatives considered**: not recorded in the source docs.
- **Since 2026-12-04**: the uv cache (`uv cache clean`) and the pnpm store (`pnpm store prune`)
  are tool commands too; uv calls it "never safe to modify the cache directly". A command has no
  path for the scanner to check, so a rule whose tool works on a folder (uv, pnpm) asks the tool
  for it and offers it only when it is a real folder strictly inside the home folder and not
  protected; the re-check asks again. uv and pnpm report no total: the guard measures that folder
  right before and after the command and records the difference as freed.

## How a tool command runs (slice C)

- **Decision**: the command and arguments come from the rule in the rules list, never from the
  report, and the tool is looked up only in fixed places (`TOOL_LOCATIONS` in
  `removal/commands.ts`, built from `rules/shared/tool-paths.ts`: docker, uv, pnpm; no shell, no PATH). The tool deletes for good, so a command runs only when the request
  names its finding in `runCommands` as well, and that finding is the request's only item (the
  main process refuses anything else). In the window it is not selectable: it sits in the group
  "Removed by its own tool" and runs from its details, with a button that names the command and a
  "cannot be undone" tick. The CLI's plans never include it.
- **Decision**: the rule's `find()` runs again first (Docker is asked again); its sizes are
  rounded and move, so they are not compared. The result reports what Docker says it freed. A
  command that exits with an error or runs into the 20-minute timeout is "failed; it may have
  removed part of it". If the run is aborted for path items (no open-files listing), no command
  runs either.
- **Rationale**: the tool deletes for good, so it must be chosen on its own and confirmed as
  irreversible.
- **Alternatives considered**: not recorded in the source docs.

## Trash mode (slice C, built 2026-11-27)

- **Decision**: Move to Trash is the main button of the Safe list and the second button of the
  Needs review list (with a warning that Mac Cleaner cannot follow the items into the Trash).
  Items get the same re-checks, then Finder's own move (Electron `shell.trashItem`, injected into
  the guard from one small file in the main process, `apps/desktop/src/main/trash.ts`). There is
  no quarantine journal: Put Back in Finder restores, and the space returns when the user empties
  the Trash. The Trash keeps no journal, so its request line is logged first; when it cannot be
  written, nothing moves. After the move, the original path must be gone (or hold another object);
  otherwise "failed". (Changes with [restore-safety](../20261219-235718-restore-safety/spec.md): a log line that cannot be written stops the
  request as a whole, and an item still in its place after Finder's move is skipped.) Needs review items go to the Trash only from their own button.
- **Decision**: the core refuses Trash mode when no trasher is injected, so the CLI cannot use it.
  The smoke test injects a stand-in that moves into the fake home's `.Trash`, because
  `shell.trashItem` knows nothing about the fake home.
- **Rationale**: not recorded beyond the above.
- **Alternatives considered**: not recorded in the source docs.

## Moving first, deleting later

- **Decision**: quarantine is a rename on the same disk: instant, no copy, and reversible. "Delete
  for good" (Safe list only) is a quarantine move followed by an immediate purge, so it goes
  through exactly the same checks. Only `rename` moves things; `EXDEV` (another disk) is a skip,
  never a copy. Nothing is deleted outside the quarantine folder: purge only removes entries whose
  real path is inside the quarantine root and listed in a run manifest.
- **Rationale**: the source gives the properties above (instant, no copy, reversible, same checks).
- **Alternatives considered**: not recorded in the source docs.

## Containment checked twice

- **Decision**: the low-level move and purge functions check containment themselves, whatever
  their callers checked: the move (`moveEntry`) only inside the home folder, with one end in the
  real quarantine root (every move goes into or out of it), never a link, never onto an existing
  destination, not even a link that points nowhere; the purge (`purgeEntry`) only real paths
  strictly inside the quarantine root.
- **Rationale**: stated in the code: "whatever their callers checked".
- **Alternatives considered**: not recorded.

## Purge: Safe automatically, Needs review only on confirmation (2026-11-27)

- **Decision**: purge runs by run or item on request (typed confirmation in the window), and
  automatically after the retention period for items from the Safe list only. Items from the
  Needs review list stay until the user confirms their purge; the app reminds them. In the code
  the reminder is the Quarantine page's note on runs whose time is up but that hold Needs review
  items, and the sidebar's quarantine tooltip. Files that cannot be removed (for example owned by
  root after a `sudo` install) leave the item "purge incomplete"; only a confirmed purge tries it
  again.
- **Rationale**: not recorded for the split itself. The automatic purge does not retry an
  incomplete item, or it would fail on the same files at every start.
- **Alternatives considered**: not recorded in the source docs.

## Selecting and progress (2026-11-29)

- **Decision**: the Quarantine view ticks items like the lists, with a select-all checkbox, and
  Restore or Delete for good (typed "delete") from the footer. Every list has a select-all
  checkbox, and removal and purge show a progress bar.
- **Rationale**: not recorded beyond the decision.
- **Alternatives considered**: a Select none button, which the select-all checkbox replaced.

## Removing an app (slice C, decisions 2026-11-27)

- **Decision**: the app bundle goes to the Trash (Homebrew casks: `brew uninstall --cask`,
  without `--zap`); an app that needs an admin password is not moved, the window offers Show in
  Finder (admin prompts stay in M3); the app's data goes to quarantine as Needs review items. In
  the code a cask counts only when its `Caskroom/<token>/<version>/` link points to exactly this
  bundle, and the data stays when another installed copy of the app uses it.
- **Rationale**: not recorded for each choice. For admin prompts in general, PLAN M3 notes that a
  privileged helper needs a stable Apple-signed identity, which a build-from-source project cannot
  assume.
- **Alternatives considered**: not recorded in the source docs.

## The button chooses the mode (2026-11-28)

- **Decision**: there is no removal-mode setting any more. The button the user pressed chooses the
  mode (Safe: Move to Trash, Move to Quarantine, Delete for good; Needs review: Move to
  Quarantine, Move to Trash). Deleting for good (the Safe list's red button, or a tool command)
  needs the dialog's "I understand this cannot be undone" tick, sent as `irreversible` in the
  request; the main process refuses it otherwise. Old settings files lose `removalMode` on load.
- **Rationale**: not recorded beyond the decision.
- **Alternatives considered**: the earlier removal-mode setting, and the rule that the stored
  setting and the request had to agree; both replaced by this decision.

## Groups recorded in the journal (2026-11-29)

- **Decision**: the manifest keeps a finding's group (ID, title, folder with `~`). The group is
  only shown: Quarantine lists a project's folders as one entry and restores them together, which
  restores each folder on its own. A group that does not read as three strings is dropped and the
  item stays; runs written before groups have none; an entry moved aside on restore gets none
  (restore moves nothing aside since [restore-safety](../20261219-235718-restore-safety/spec.md)).
- **Rationale**: the lists show a project's folders as one row (one tick); Quarantine shows them
  the same way.
- **Alternatives considered**: not recorded.

## One purge or restore of a run at a time (2026-11-29)

- **Decision**: the app runs every remove, restore and purge request in order, and the core
  module locks each run, so a double click cannot start two purges that race on the same entries.
  The manifest is written after every purged item. Across processes (the app's purge at start and a
  `quarantine purge` or `restore` from the command line) a lock file in the run folder (`.lock`,
  created exclusively, holding the process ID) keeps them apart: the second waits up to 3 seconds,
  then refuses; a lock whose process is gone is taken over. Staleness is judged by the process,
  not by age, because a large purge can take minutes.
- **Rationale**: before this, six clicks on a slow 10 GB purge left a gone item recorded as partly
  purged. When the app starts (and before `quarantine purge --expired`), items a purge left partly
  purged whose quarantine entry is gone by now are recorded as purged (`repairVanished`). It
  deletes nothing; it fixes records whose quarantine entry was deleted outside the app or by an
  interrupted purge.
- **Alternatives considered**: not recorded.

## One box ticks every warning (2026-12-04)

- **Decision**: with more than one Needs review item, a box above the warnings ticks them all at
  once. The warnings stay on screen and the typed `delete` is still needed.
- **Rationale**: ticking dozens of items one by one, after choosing them in the list, was too much.
- **Alternatives considered**: ticking each warning (the earlier behaviour, still possible).

## Exclusions narrow removal (2026-12-04)

- **Decision**: the latest scan is read with the user's exclusions applied every time
  (`ScanService.latestReport`), so an item hidden after the scan can no longer be removed or shown
  in Finder; the request is skipped and logged as `skip`. The CLI does the same with a plan's
  fresh scan. Exclusions live outside the removal module and only ever take items away; the module
  itself is unchanged.
- **Rationale**: hidden items cannot be removed.
- **Alternatives considered**: not recorded.

## Action log records more (2026-12-04)

- **Decision**: every line says where it came from (`source`: `app` or `cli`, set once by each
  process); a purge starts with its own `request` line (`reason: "purge: <why>"`, `count`); `purge`
  and `command` lines carry the volume's free space right before and after (`freeBefore`,
  `freeAfter`, from `statfs` like `df`). History shows "command line" on lines that came from the
  CLI and "macOS: +N free" on measured deletions; the statistics use the same fields.
- **Rationale**: not recorded beyond its use. The difference is approximate: other programs write
  at the same time, and a Time Machine local snapshot can keep deleted data on the disk.
- **Alternatives considered**: not recorded.

## Open files: one snapshot per run

- **Decision**: one `lsof` listing per removal run, taken after the slow checks; if it cannot be
  taken or is cut off, nothing is removed. Order of a run: slow re-checks (rule, walk) first, then
  the process and open-files snapshot, then the quick `lstat` checks and renames in a tight loop.
  The listing has 60 seconds, then 2 more to stop; after that it is killed and no longer waited for
  (`system/run-program.ts`), because an `lsof` blocked inside the kernel ends for no signal
  (seen 2026-12-22: a removal waited without end).
- **Rationale**: not recorded. The source notes the limit: it is a snapshot, so a tool starting a
  moment later can still be affected.
- **Alternatives considered**: not recorded.

## Re-running the rule reuses the project walk

- **Decision**: the rule runs again (`find()`) with a fresh context and system probe, nothing
  cached from the scan. One exception, which gives the same answer: the project rules
  (`project-artifacts/*`, `tool-old-versions/nvm`) reuse the last walk of the home folder's
  projects folder by folder, only where a folder's device, inode and ctime are unchanged; changed,
  just-changed and unreadable folders are listed again (`lastWalk` in `rules/shared/projects/walk.ts`; measurements
  in [read-only-scanner](../20261127-111504-read-only-scanner/spec.md)). What the files say
  (`.nvmrc`, `package.json`, git) and every change date are read fresh.
- **Rationale**: the same answer as a full walk, without walking the whole home folder again.
- **Alternatives considered**: a full walk at every re-check (the earlier behaviour).
