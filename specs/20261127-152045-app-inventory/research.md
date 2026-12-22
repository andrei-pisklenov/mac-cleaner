# Research: App inventory (Apps and folders)

Decisions as PLAN.md and deletion-design.md recorded them, with their dates, and what the code
does where the earlier design differs.

## No date is not "unused"

- **Decision**: an app is "Unused" only when Spotlight has a last-use date older than the
  threshold. Apps with no date are shown as "Last use unknown" with the other signals, never as
  unused. Running apps and apps that ship with macOS are never unused.
- **Rationale**: on a test Mac 13 of 42 apps (VS Code, Safari, ...) had no Spotlight date.
- **Alternatives considered**: treating a missing date as "never used" (rejected: it would mark
  apps in daily use).

## The threshold

- **Decision**: 180 days by default, adjustable from 30 to 730 days (steps of 10) with a slider in
  the list's filter bar and in Settings; saved when the slider is let go. The command line uses a
  fixed 180 days.
- **Rationale**: PLAN.md §2.1 set 180 days and a "slider in settings"; the code has the same slider
  in the list's filter bar too.

## What counts as the app's data (M1)

- **Decision**: data counts when it is named after the exact bundle ID, sits in a known data folder
  of that app, or comes from a JetBrains IDE's own `product-info.json`. A name-only match is shown
  but not counted. The places checked by bundle ID are, in `~/Library`: `Application Support`,
  `Containers`, `Caches` (also `<id>.ShipIt`), `HTTPStorages` (also `<id>.binarycookies`),
  `WebKit`, `Logs`, `Preferences/<id>.plist`, `Saved Application State/<id>.savedState` and
  `Application Scripts`. Known folders are listed per bundle ID (LM Studio, Ollama, VS Code,
  Cursor, Docker Desktop). Name matches are `Application Support`, `Caches` and `Logs` by app name.
- **Rationale**: an exact bundle ID or the vendor's own data folder name is proof; a name is a guess
  (PLAN.md §2.2: strong matches are selected, weak ones shown, never pre-selected).
- **Decision** (fixed 2026-11-29): the bundle ID and the folder names from the app's own files are
  untrusted input: only plain names that stay inside their folder are used.
- **Alternatives considered** (PLAN.md §2.2, not built): Group Containers with the app's team ID
  when no other installed app has that team, `~/Library/LaunchAgents`, and vendor folders shared
  with other installed apps (`Google`, `JetBrains`) as weak matches.

## Signals and exclusions planned in PLAN.md §2.1, not built

- **Decision**: the signals are Spotlight's last-use date and use count, the newest change in the
  app's own data folders, and running now. Apps with app extensions get a note ("Has extensions
  that can work without opening it"). Apps whose bundle ID starts with `com.apple.` and that have
  no App Store receipt are "Part of macOS" and cannot be removed; `/System/Applications` is not
  listed at all.
- **Alternatives considered**: PLAN.md §2.1 also named a login item signal, and excluding apps
  managed by MDM or security software and apps with system extensions or launch daemons (vendor
  uninstaller recommended instead). None of these is built.

## Origin

- **Decision**: the list shows App Store (a `_MASReceipt` receipt), macOS, Homebrew cask or
  Downloaded. A cask counts only when its Caskroom entry links to exactly this bundle; a name that
  only looks like a cask token is never enough. The list, the remove dialog ("Homebrew uninstalls
  it") and removal use this one check (`caskIndex` in `packages/core/src/apps/homebrew.ts`), so the
  dialog never promises a route removal does not take. An earlier version guessed the cask from the
  app's name for the list and the dialog only.
- **Alternatives considered** (PLAN.md §2.2, not built): suggesting `brew uninstall --zap` and
  showing "vendor uninstaller found". `--zap` is not used (decision 2026-11-27, below).

## Shared JetBrains folders (found and fixed 2026-12-04)

- **Decision**: a JetBrains IDE's
  `~/Library/{Caches,Application Support,Logs}/JetBrains/<dataDirectoryName>` belongs to it only
  when no other JetBrains build uses that name (a rollback copy the JetBrains Toolbox keeps, two
  builds of one version side by side), found the way the JetBrains cache rules find builds.
  Otherwise, and when Spotlight cannot rule it out, the folder is "Shared with another app": not
  counted, never ticked, and refused by the removal module, also when the other build appears
  after the scan. A copy in the Trash does not count as installed.
- **Rationale**: removing one build must never take the other's settings, plugins and caches.

## Removing an app (decisions 2026-11-27, deletion-design.md slice C)

- **Decision**: the app bundle goes to the Trash (Homebrew casks: `brew uninstall --cask`, without
  `--zap`); an app that needs an admin password is not moved, and the window offers Show in Finder
  (admin prompts stay in M3); the app's data goes to quarantine as Needs review items. The
  confirmation is one tick for the warnings, then the typed word `delete`.
- **Decision**: the app goes first. If it does not go (password needed, Homebrew failed, still in
  place), nothing else moves. Then the data folders go into one quarantine run, list Needs review:
  never purged automatically, restorable from Quarantine or the result's "Restore its data".
- **Decision**: when another copy of the app (same bundle ID) is installed, or Spotlight cannot
  check for one, the data folders stay.
- **Alternatives considered**: `brew uninstall --zap`, which PLAN.md §2.2 had suggested; the
  decision of 2026-11-27 runs Homebrew without it.

## One list instead of "Big apps & items"

- **Decision**: PLAN.md §2 planned a list "Big apps & items" with large apps, unused apps and the
  largest folders, Quarantine or Trash modes and "the full file list of the app". The built list is
  Apps and folders: apps only, with their parts; the largest folders became the
  [Large folders](../20261204-165329-large-folders/spec.md) view (2026-12-04). There is no mode
  choice: the app goes to the Trash or Homebrew, its data to quarantine. "Remove app and its files"
  was done early, in M2 slice C; admin-owned apps still go through Finder.
