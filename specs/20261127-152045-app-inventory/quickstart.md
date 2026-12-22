# Quickstart: validate the app inventory

Everything below runs on temporary fake homes with fixture apps. Never validate this feature by
removing an app from your own Mac (constitution, Principle VI).

## Prerequisites

`corepack enable`, then `yarn install`, from the repository root.

## Unit tests

```sh
yarn test packages/core/src/apps/inventory.test.ts packages/core/src/removal/apps.test.ts
```

Expected: all pass. They cover:

- `findApps`: apps in the given folders and one folder down, nothing else.
- `scanApps`: bundle-ID matches count, name matches are only shown; a symbolic link pointing outside
  the home folder is never counted; App Store apps, apps with extensions and apps that ship with
  macOS are told apart; running state, and unknown when it cannot be checked; a bundle ID or
  JetBrains folder name never reaches outside its folder; folders two JetBrains builds share are
  never taken; "no Spotlight date" stays unknown.
- `removeApp`: the app to the Trash and its own data to quarantine, never name-only matches; nothing
  moves without the action log; the typed word and the ticked warning; running or unknown apps are
  kept; nothing moves when the app cannot be moved or has files open; a changed data folder is
  skipped; protected or unknown apps are refused; `brew uninstall` only for the cask that links to
  exactly this app; data stays when another copy uses it; a shared JetBrains folder is never taken,
  even when Spotlight does not know the other build.

## Smoke test

```sh
yarn smoke
```

It builds the app and starts it without a window on a fake home with `Applications/Fixture.app`,
so the inventory never measures the real `/Applications`. Expected: `SMOKE OK`. The parts for this
feature: before the first scan Apps and folders offers a scan (`SMOKE LIST UI`); `removeApp` with
the typed word `yes` keeps the app, with `delete` moves it to the stand-in Trash in the fake home
(`SMOKE REMOVAL`), and the statistics count that Trash move.

## End-to-end tests

`apps/desktop/e2e/app-removal.spec.ts` adds two builds of one IDE to the fake home, removes one
through the dialog (both steps, the lowercase hint, the typed word) and checks that the app is in
the fake Trash, its own data folder left and the folder it shares with the other build stayed. The
smoke test also calls `removeApp` through the bridge.
