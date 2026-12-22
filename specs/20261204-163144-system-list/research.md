# Research: System list, report only

Decisions as PLAN.md recorded them, with their dates. The sources and reasoning of each rule are in
`docs/rules-evidence.md` (sections in brackets); they are not repeated here.

## Report only in v1

- **Decision**: findings in folders that need an admin password (`/Library`, `/private/var`, Time
  Machine local snapshots, launch daemons) are shown in the app's System view and in the CLI
  (`scan`, and totals and rows in `scan --summary`), never selectable: no checkboxes, no removal
  buttons, and the removal guard refuses them (built 2026-12-04).
- **Rationale**: removing them needs admin rights, which the app does not use in v1; the later
  path is quarantine through the macOS admin prompt (PLAN.md §2 table, M3; see
  [plan.md](./plan.md)).
- **Alternatives considered**: a privileged helper (rejected in M3: it needs a stable Apple-signed
  identity, which a build-from-source project cannot assume).

## Where the rules read

- **Decision**: the rules read the system folders below `ctx.systemRoot` (`/` on a Mac; tests and
  the smoke test pass a fixture folder). Paths are shown as they are on the Mac.
- **Rationale**: tests must never read the real `/Library` (constitution, Principle VI).

## Whose files may be shown

- **Decision**: the scanner's checks stay the same for the System list except two: a System path
  may lie outside the home folder, and it may be owned by root as well as by the user; never by
  another user.
- **Rationale**: most of `/Library` and `/private/var/log` belongs to root; `/Library/Caches` lets
  every user write, so other users' files can be there.

## Time Machine local snapshots [28]

- **Decision**: information only: count, oldest and newest date from `tmutil listlocalsnapshots /`;
  size unknown.
- **Rationale**: macOS counts them as free space and deletes them when space is needed.

## Rotated system logs [31]

- **Decision**: only rotated archives directly in `/Library/Caches`, `/Library/Logs` and
  `/private/var/log`, named like newsyslog's (`<name>.log.<n>`, optionally `.gz` or `.bz2`; also
  `.out`), never active logs; one row per folder. Narrowed on 2026-12-04 so that a cache file or a
  versioned name that only ends in digits is never taken for an archive.
- **Rationale**: the evidence says to touch only rotated archives, never active log files;
  newsyslog already caps how many archives it keeps, so the gain is small.

## Launch jobs without their program [32]

- **Decision**: launch agents and daemons in `/Library` whose program is missing: `Program`, then
  `ProgramArguments[0]`. A bare command name, a path in `/Volumes`, a path the scan may not enter or
  an unreadable job file is not judged. The code also leaves a job with `BundleProgram`, a job with
  neither key, and a job file owned by another user unjudged.
- **Rationale**: only an absolute path that does not exist proves the program is gone; a
  disconnected disk or a closed folder proves nothing.

## Orphan data in `/Library/Application Support` and `/Library/Updates` [34]

- **Decision**: researched, not built.
- **Rationale**: `/Library/Updates` is protected by System Integrity Protection (and stays on the
  deny-list); `/Library/Application Support` holds vendor-named folders, often of agents with no
  app, that no check can tie to an uninstalled app.

## The System folders themselves

- **Decision**: `/Library/Caches`, `/Library/Logs`, `/Library/Application Support`,
  `/Library/LaunchAgents`, `/Library/LaunchDaemons` and `/private/var/log` are never a candidate;
  what is inside may be listed (PLAN.md §4.1).
