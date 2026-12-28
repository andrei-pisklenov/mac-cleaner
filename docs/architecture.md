# Mac Cleaner: architecture

A macOS app that finds files you no longer need (caches, leftovers, old backups, stale developer
artifacts, unused apps), explains why each one can or cannot be removed safely, and removes only
what you approve, after a checked and recoverable deletion. Open source (MIT). No binaries are
published: everyone clones the repository, reads the code, builds the app locally or runs it from
source.

This document describes what holds the whole app together. The project began with one plan
(`docs/PLAN.md`) and a deletion design (`docs/deletion-design.md`); when it adopted
[Spec Kit](https://github.com/github/spec-kit), their content moved into the feature specs below,
the principles and the safety model into the constitution, and both files were removed. The
specs still name them as their sources.

| What | Where |
|---|---|
| Principles and the safety model, binding for every change | [`.specify/memory/constitution.md`](../.specify/memory/constitution.md) |
| One spec per feature: what and why (`spec.md`), how (`plan.md`, `research.md`, `data-model.md`), open work (`tasks.md`) | [`specs/`](../specs/) |
| Every rule, generated from the code | [rules.md](rules.md) |
| Sources and reasoning behind every rule | [rules-evidence.md](rules-evidence.md) |
| Adding a rule, step by step | [adding-rules.md](adding-rules.md) |
| Custom rules written on this Mac (`rules/custom/`), generated, and their evidence | [custom-rules.md](custom-rules.md), [custom-rules-evidence.md](custom-rules-evidence.md) |
| The command line and its JSON formats | [cli.md](cli.md) |
| The stack, the layout and decisions that concern the whole app | this document |

## Features

The features built before Spec Kit have specs written after the fact. Folder names carry the
time of the feature's first commit; new specs get the time `/speckit-specify` runs.

| Spec | Status |
|---|---|
| [Read-only scanner](../specs/20261127-111504-read-only-scanner/spec.md): walker, sizing, deny-list, rule engine, scan speed | Implemented |
| [Findings report](../specs/20261127-141652-findings-report/spec.md): Overview, Safe and Needs review lists, Full Disk Access onboarding | Implemented |
| [App inventory](../specs/20261127-152045-app-inventory/spec.md): Apps and folders, unused apps, app footprint | Implemented |
| [Command line](../specs/20261127-160114-command-line/spec.md): scan, plans, removal, quarantine, the agent flow | Implemented |
| [Guarded removal](../specs/20261127-160314-guarded-removal/spec.md): re-checks, quarantine, Trash, tool commands, history | Implemented |
| [Cleanup statistics](../specs/20261128-130511-cleanup-statistics/spec.md) | Implemented |
| [System list](../specs/20261204-163144-system-list/spec.md), report only | Implemented |
| [Exclusions](../specs/20261204-164216-exclusions/spec.md): "Never suggest this" | Implemented |
| [Large folders](../specs/20261204-165329-large-folders/spec.md), with the time left | Implemented |
| [Disk space indicators](../specs/20261204-191657-disk-space-indicators/spec.md) in the sidebar | Implemented |
| [Collapsible cleanup runs](../specs/20261219-181553-quarantine-collapsible-runs/spec.md) on the Quarantine page | Implemented |
| [Created and updated dates](../specs/20261219-182526-finding-dates/spec.md): item dates, sortable lists | Implemented |
| [Custom rules](../specs/20261219-185945-custom-rules/spec.md) for one Mac, and the skill that finds them | Implemented |
| [List filters](../specs/20261219-215110-list-filters/spec.md): Safe to remove and Needs review by days since the last update and by size | Implemented |
| [Calmer removal confirmation dialogs](../specs/20261219-221756-calm-removal-dialogs/spec.md): each warning once, details on demand | Implemented |
| [Collapsible list sections](../specs/20261219-222529-list-collapsible-sections/spec.md): each section of the findings lists folds, ticks counted on its header | Implemented |
| [Row click ticks the box](../specs/20261219-225449-row-click-toggle/spec.md): Quarantine items and folders, Remove app's data folders | Implemented |
| [Restore safety](../specs/20261219-235718-restore-safety/spec.md): restore never moves aside what stands at an item's place, a whole run takes only what the removal moved, skipped versus failed, an object moved by mistake stays restorable | Implemented |
| [Select-all boxes named by their words](../specs/20261220-211714-tick-all-label-in-name/spec.md): the confirmation's tick-all and group boxes, Remove app's, Quarantine's and the lists' select-all (WCAG 2.5.3) | Implemented |
| [Numbers and dates follow the Mac's region](../specs/20261220-214112-mac-region-formats/spec.md) in the window; the command line follows the terminal, its JSON stays en-US | Implemented |
| [Deleting for good never follows a link](../specs/20261220-225901-purge-never-follows-links/spec.md): a purge walks each stored entry in a process of its own and confirms every folder by device and inode, so a link swapped in during the delete is never followed | Implemented |
| [Checked moves](../specs/20261221-121628-checked-moves/spec.md): moves into and out of the quarantine reach both ends by name in that process and move in two steps through a shared folder, so a folder swapped for a link redirects neither end; a move to the Trash that may have taken something else fails | Implemented |
| [A warning for items from places macOS protects](../specs/20261221-121023-protected-place-warning/spec.md): an iPhone backup or an app's sandbox container going to quarantine, where other programs can read it; the dialogs and the Quarantine page say so | Implemented |
| [Never a link in Mac Cleaner's own data folders](../specs/20261221-122204-data-files-no-links/spec.md): every data file is reached by identity from the home folder and never written or read through a link; a smoke fixture home is checked by device and inode | Implemented |
| [Docker's space, explained](../specs/20261223-160139-docker-space-explained/spec.md): Docker Desktop's disk as a report-only item, also while Docker is closed, in no total; Remove app leaves it unticked and says what it holds | Implemented |
| [Cleanup commands for Docker and Ollama](../specs/20261228-145953-cleanup-commands/spec.md): every Terminal command that cleans them, each with what it deletes, ready to copy and never run by the app | Implemented |
| [Home, one map of the disk](../specs/20261228-144920-home-disk-map/spec.md): scans skip a folder macOS does not answer for and stop at once; the map of the whole disk replaces the Overview | In progress: story 1 (stuck folders) implemented |

Not built yet, each a candidate for its own spec:

- **System removal**: System list items to quarantine through the macOS admin prompt; the plan
  and what it must respect are in the [System list plan](../specs/20261204-163144-system-list/plan.md).
- **Tool locations**: start docker, pnpm, uv, simctl and brew only from locations the user cannot
  write to without admin rights, so a planted binary cannot run with the app's Full Disk Access
  ([SECURITY.md](../SECURITY.md), "Known and accepted"); those tools in home folders would then be
  reported as not checked. Homebrew's own folders are usually writable by the user, so brew needs
  its own answer there.

Smaller follow-ups, each too small for a spec of its own:

- The command line exits with 5 ("Mac Cleaner itself failed") when another process holds a
  quarantine run's lock; a code of its own would tell agents to try again later
  ([command line](../specs/20261127-160114-command-line/spec.md)).
- `retentionDays` is optional in the removal options and falls back to the default; every caller
  passes it, so it could be required
  ([guarded removal](../specs/20261127-160314-guarded-removal/spec.md)).
- Unit tests create their folders in the system temporary folder and delete them after each test
  file; their own `TMPDIR` would keep a crashed run's leftovers in one place.
- The Remove app dialog could name the other apps a Homebrew cask installed before the user
  confirms; today removal refuses such an app with that reason only after the confirmation
  ([app inventory](../specs/20261127-152045-app-inventory/spec.md)).
- A `settings.json` that cannot be read could be kept as `settings.json.damaged` before the app
  saves new settings; today the next save replaces it, and its exclusions are lost
  ([exclusions](../specs/20261204-164216-exclusions/spec.md)).
- Remove app could send the ticked data folders by their part IDs (as Show in Finder does)
  instead of their `~` paths; main only matches the paths against a fresh look at the app, but IDs
  would make "the window sends only IDs" true without an exception.
- On a signed build, check whether a program running as the user can replace a library in
  `Mac Cleaner.app/Contents/Frameworks` and keep the app's Full Disk Access (library validation is
  off; macOS App Management protection may block the change), and say which in SECURITY.md.

## Layout

```
mac-cleaner/
├── packages/
│   └── core/              # Pure TypeScript, no Electron: walker, rules, sizing, guard,
│                          # quarantine, log. Fully unit-tested on fake folder trees.
├── apps/
│   ├── desktop/           # Electron: main (all file access, uses core), preload (typed API),
│   │                      # renderer (React, sandboxed, no Node)
│   └── cli/               # `mac-cleaner`: scan, summary, plans and removal of Safe items
│                          # (Node 24 runs the TypeScript directly)
├── specs/                 # Spec Kit: one folder per feature (spec, plan, research, open tasks)
├── .specify/              # Spec Kit: constitution, templates, scripts
├── scripts/               # the local signing identity, rules.md generator
└── docs/                  # this document, the rules and their evidence, the command line
```

- **Main process** owns file access outside a scan, all changes and most programs the app starts: the system probe
  (`packages/core/src/system/probe.ts`: `ps`, `lsof`, `mdfind`, `mdls`, `plutil`, `tmutil`,
  `hdiutil`, `sw_vers`, and `lsregister` for the installed apps), the developer tools the rules
  query and removal runs (`docker`, `pnpm`, `uv`, `xcode-select` and `simctl`, `brew`), and
  `osascript` for free space. All of them run through `packages/core/src/system/run-program.ts`,
  which stops waiting at the time limit even for a program that cannot be ended. The files allowed
  to start programs are listed in `eslint.config.js`. The command line runs the same core code, probe included. No
  native Node modules, so building needs no compiler toolchain.
- **Renderer** runs with `contextIsolation`, `sandbox`, no Node. It talks to main through a typed
  preload API (`apps/desktop/src/shared/api.ts`); main checks every message with hand-written
  validation. The window names items by ID; only Remove app names the ticked data folders by their
  `~` path, which main matches against a fresh look at that app. Main never uses a value from the
  window as a path.
- **Scan process** (`packages/core/src/scan-process/`): every scan, Large folders walk and the rules'
  re-check before a removal run in a process of their own (a utility process in the app, a Node fork
  in the command line). macOS can hold up a read for ever, and such a read keeps a file thread of its
  process: four of them would stop the main process and keep it from quitting. In the scan process
  every read goes through `packages/core/src/reads.ts`, which names a folder waited for after 5
  seconds and skips it after 20; a rule that met a skipped folder offers nothing. Stop ends the
  process at once. The folders a rule found are measured in further processes, which in the app only
  the main process can start, so it passes their messages on.
- **Known limit**: the last checks of each item right before it moves (its place, size and open files)
  still run in the main process, as do restores, purges and the Trash size. A folder that stops
  answering at that moment can hold one of them up.
- **Purge** deletes each stored entry in a deleting process of its own (a utility process in the
  app, a Node fork in the command line), which walks the entry with `process.chdir` and confirms
  every folder by device and inode, so it never follows a link
  ([purge-never-follows-links](../specs/20261220-225901-purge-never-follows-links/plan.md)).
- **Moves** into and out of the quarantine (removal, Remove app's data, restore) go through the
  same deleting process: it reaches both ends from the home folder by name, confirming every
  folder, and renames in two steps through the deepest shared folder (a staging name
  `.MacCleaner-moving-…` or `.MacCleaner-restoring-…` there), using only the current folder,
  `..` and one final name, so no folder swapped for a link redirects either end
  ([checked-moves](../specs/20261221-121628-checked-moves/plan.md)). The Trash keeps Finder's own
  move, checked right before and after.
- **Electron security**: no remote content, strict CSP, `will-navigate` blocked; fuses and the
  rest are in the README's "Security model of the app".

## Signing and permissions

- Full Disk Access is required to see Containers, Mail-adjacent data and iOS backups. How the app
  asks for it and what it shows without it is in the
  [findings report spec](../specs/20261127-141652-findings-report/spec.md).
- macOS ties the grant to the app's signature. An ad-hoc signed rebuild loses it. The build script
  signs with a local self-signed certificate created once by `scripts/create-signing-identity.sh`,
  so the grant survives rebuilds (checked: Full Disk Access survived a from-scratch rebuild and a
  build with a different code hash, started through LaunchServices so the permission check is
  attributed to the app). The cost: any program running as the user can use that certificate
  through `codesign` to sign code that macOS treats as Mac Cleaner; the README says so before the
  certificate is created, and SECURITY.md lists it as accepted.
- Hardened runtime: the app is signed with it, so macOS ignores `DYLD_*`
  variables and refuses debuggers. Two entitlements only (`apps/desktop/build/entitlements.mac.plist`):
  `allow-jit` for V8, and `disable-library-validation`, because a self-signed or ad hoc build has
  no Team ID and library validation would refuse the app's own Electron framework. The designated
  requirement stays "identifier and local certificate", so Full Disk Access still survives rebuilds;
  checked with `codesign -d -r-` and `smoke:packaged`, for the local identity and ad hoc (as CI).
- What is not signed, and why (`apps/desktop/electron-builder.yml`): Electron's
  `locale.pak` files get no signature of their own, because the framework's signature already seals
  them (a changed `locale.pak` fails `codesign --verify --deep --strict`). Signatures carry no
  secure timestamp, because only notarization needs one and a self-signed or ad hoc build cannot be
  notarized; with a Developer ID the timestamp must come back. Together these cut `yarn package`
  from about 4 minutes to about 10 seconds (721 `codesign` calls, each waiting for Apple's timestamp
  server, down to 61 local ones). The designated requirement, hardened runtime and entitlements did
  not change.
- Running from source (`yarn dev`): the grant goes to the Electron binary in `node_modules`, as
  documented in the README.

## Stack and tooling

| Area | Choice |
|---|---|
| Language | TypeScript 6.0, `strict`, ESM, type-checked per workspace (`tsc -p`). Kept on 6.0.x (`~6.0.0`) until typescript-eslint supports newer versions |
| Runtime | Node ≥ 24 (`engines`, `.nvmrc`); Electron 45, which bundles Node 24.22 |
| Package manager | Yarn 4 via Corepack, workspaces, `nodeLinker: node-modules`, `npmMinimalAgeGate` 7 days, install scripts off except for Electron (`dependenciesMeta`) |
| Lint + format | ESLint 10 flat config, `typescript-eslint` strict type-checked, `@stylistic/eslint-plugin` for formatting, `eslint --fix` as the formatter. No Prettier. |
| UI | React with one plain stylesheet, light/dark following the system |
| Build | `electron-vite` for main/preload/renderer, `electron-builder` for a local `.app` (`--dir`, no publishing) |
| Tests | Vitest for core and main; a smoke test that starts the app with no window or Dock icon (`yarn smoke`); Playwright `_electron` end-to-end tests (`yarn e2e`, `apps/desktop/e2e/`) in the same hidden window on fake homes, never taking focus; run locally, not in CI |
| CI | GitHub Actions. On Linux, for every push to `main` and every pull request (`ci.yml`): install, lint, typecheck, the tests that don't need macOS (the list of those that do is in `vitest.config.ts`), the command line's start and build. On macOS, started by hand (`ci-mac.yml`), because GitHub's Mac runners are often not available: all tests, package (ad hoc signed) and a smoke test of the packaged app. No artifacts uploaded. Actions pinned to commit SHAs; Dependabot proposes their updates after 7 days |
| Releases | Conventional Commits. `release-please` keeps a release pull request with `CHANGELOG.md` and the version in the root and all three workspace `package.json` files (so a built app reports it); merging it tags the version and makes a GitHub Release with notes only (source tarball, no binaries). The repository must allow Actions to create pull requests. The pull request is opened with `GITHUB_TOKEN`, so CI does not start on it by itself: close and reopen it, or give the action a GitHub App token (`.github/workflows/release-please.yml`) |
| Specs | Spec Kit 1.5.1 with the Claude Code integration (skills in `.claude/skills/speckit-*`), shell scripts, timestamp numbering; the version and upgrade command are in [CONTRIBUTING.md](../CONTRIBUTING.md) |

How tests keep to the constitution's principle VI: besides the fake home in `ctx.home`, the smoke
and end-to-end tests run with an `isolated` system probe (`packages/core/src/system/probe.ts`). It
runs tools only from inside the fake home (apart from read-only `plutil`, `mdls`, `hdiutil info`
and `sw_vers`) and sees none of this Mac's processes, Spotlight matches for an app's bundle ID or
Time Machine snapshots, so a test can never list, and act on, this Mac's Docker images or caches.
Tools inside the fake home run only in a run from source (`homeTools`, set by `runMode.ts`; the
end-to-end tests plant a stand-in `uv` there). The packaged app, which may hold Full Disk Access,
runs none of them, since anyone can write into the temporary folder; its isolated probe runs only
the read-only tools above.
Unit tests build their fake homes with `makeTempDir` (`packages/core/src/testing/fixture.ts`),
which deletes each folder it created after the last test of the file.

Three read-only looks at this Mac remain, and none of them can make a test act on anything:

- the installed apps (Spotlight, LaunchServices, `/Applications`) and the open files (`lsof`). Both
  only make the app offer less: an installed app keeps its leftovers off the list, and an open
  file holds its item back. A test on a busy Mac may see fewer findings, never more;
- the Full Disk Access check (`apps/desktop/src/main/fullDiskAccess.ts`), which probes the real
  home folder in smoke and end-to-end runs too.

`apps/desktop/src/main/runMode.ts` decides the run mode once: a fixture home counts only inside
the temporary folder and outside the real home, both judged by device and inode of the folders and
every folder above them (so `/System/Volumes/Data/Users/<name>` or another case of the home is
refused too); in a packaged build the temporary folder is the per-user one macOS defines (`getconf
DARWIN_USER_TEMP_DIR`, `userTempFolder.ts`), never TMPDIR or `MAC_CHROMIUM_TMPDIR`, the packaged app refuses smoke and end-to-end mode
without one, and `smoke.mjs --screenshots` (a developer tool, not a test, from source only; the
packaged app refuses `MAC_CLEANER_SMOKE_SCREENSHOTS`) scans the real home read only: removal,
restore, purge and settings changes are refused in the main process. The run mode is decided
before Electron is ready, so a test run on a fixture home also moves Electron's `userData` into
the fixture home's `Library/Application Support/Mac Cleaner`, next to its settings, and its
`sessionData` (Chromium's caches and storage) into a new `Session-<hex>` folder inside it, and
writes nothing into the real home's Application Support. The app itself keeps `userData` (the
single-instance lock) in its settings folder and gives Chromium's `sessionData` a new folder of each
start in the per-user temporary folder, named by `/.vol/<device>/<inode>` (`newSessionFolderIn`); the window's session lives in memory (`window.ts`
`WINDOW_PARTITION`). A refused run mode ends at once, before Chromium starts, and a smoke run
confirms its fixture home's device and inode again right before it removes or purges. The screenshot run has no fake home: it keeps Chromium's data in a new
temporary folder, never in the real app's folder, so it can run next to the open app. The app also
refuses to start as root (`sudo`), with the same sentence as the command line.

## Where Mac Cleaner keeps its data

All three folders are on the deny-list, so no rule ever offers them (`packages/core/src/app-data.ts`):

| Folder | What | Written by |
|---|---|---|
| `~/Library/Application Support/MacCleaner` | the quarantine (`Quarantine/`) and the command line's plans (`cli-plans/`) | core, for the app and the command line |
| `~/Library/Application Support/Mac Cleaner` | the app's `settings.json` (retention, thresholds, "Never suggest this"); the command line only reads it | the app (core's `APP_USER_DATA_FOLDER`; Electron's `userData` is set to the same folder) |
| `~/Library/Logs/MacCleaner` | the action log (`actions.jsonl`), the source of the statistics | core |

Every create, write, append, rename, read, listing and removal in these folders goes through one
module, `packages/core/src/removal/data-files.ts`: it walks from the home folder one name at a
time, refuses a link or anything but a plain folder (Mac Cleaner's own folders must also be the
user's), and names each checked folder only by `/.vol/<device>/<inode>/`, so a folder swapped for
a link afterwards cannot redirect the next step. Files are opened with `O_NOFOLLOW` and
`O_NONBLOCK` and must be plain files of the user's with a single name; whole files (manifests,
settings, the Large folders count, plans) are written under a new random name and renamed over the
old one in the same folder, and the action log is only appended to. A refusal is a
`DataPlaceRefused` that names the place with `~`. The app runs the same folder check on its
settings folder before Electron uses it, and refuses to start when it fails
([spec](../specs/20261221-122204-data-files-no-links/spec.md)).

The two Application Support folders differ only by the space: Electron would name `userData` after
the product name, and the app sets it to core's folder of that name, while core chose `MacCleaner`
for the quarantine and plans. Merging them would move existing data and needs its
own spec.

## Decisions that concern the whole app

- **App name**: "Mac Cleaner" (bundle name, the data folders above, CLI `mac-cleaner`).
- **One mode, no Basic and Advanced modes.** A default Basic mode with only the Safe list and no
  Full Disk Access, and an Advanced mode adding Needs review, Apps, System and Large folders, were
  considered and not built: every list is shown, Full Disk Access is asked for as before, and each
  list keeps its own checks and confirmations.
