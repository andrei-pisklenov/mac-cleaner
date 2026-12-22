---

description: "Open items of the app inventory, found while writing its specs after the fact"
---

# Tasks: App inventory (Apps and folders)

**Input**: Design documents from `/specs/20261127-152045-app-inventory/`

**Prerequisites**: plan.md, spec.md, research.md, data-model.md

**Note**: the feature was built before Spec Kit; the built work is not listed here. These are the
only open items, both found in the code while writing [plan.md](./plan.md). Both are done.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies)
- **[Story]**: Which user story this task belongs to (US1 to US4 in [spec.md](./spec.md))

## Open items

- [x] T001 [P] [US1] The origin check reads `/opt/homebrew/Caskroom` and `/usr/local/Caskroom` of
  this Mac directly, also when the app scans a fake home (smoke, end-to-end), unlike the isolated
  system probe (constitution, Principle VI; `docs/architecture.md`, "Stack and tooling": a fake-home scan asks
  nothing about this Mac's own data). Done in core: `scanApps` takes `caskroomRoots` like
  `appFolders` (tested in `packages/core/src/apps/inventory.test.ts`). The app's scan
  (`apps/desktop/src/main/scanService.ts`) gets the same folders as removal from
  `apps/desktop/src/main/index.ts`: none on a fake home (tested in
  `apps/desktop/src/main/scanService.test.ts`)
- [x] T002 [P] [US3] The removal dialog said "Homebrew uninstalls it (brew uninstall --cask …)"
  whenever a Caskroom folder was named like the app, while removal runs Homebrew only when the
  Caskroom entry links to exactly this bundle. The inventory now uses the same check
  (`caskIndex` in `packages/core/src/apps/homebrew.ts`), and removal refuses an app whose cask
  appeared or went away since the scan, so the dialog's text and the route always agree
