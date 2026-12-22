# Mac Cleaner

Find what you no longer need on your Mac, see why it can go, and remove only what you choose.

Mac Cleaner scans your Mac for caches, leftovers of apps you removed, old backups, stale build
folders and unused apps. For each item it says what it is, why it can go, and what happens after you
remove it. Safe items come ready-ticked with a link to the owner's documentation; everything
uncertain is left for you to decide. A cleanup starts only when you confirm it, and by default you
can undo it.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/media/safe-dark.png">
    <img src="docs/media/safe-light.png" alt="The Safe to remove list: six ticked caches such as npm, Yarn and Homebrew, 9.9 GB together. A panel on the right explains why the npm cache is safe to remove, what happens afterwards and which documentation says so." width="100%">
  </picture>
</p>

> **Use at your own risk.** Mac Cleaner removes files. It checks every item again right before it
> moves it and keeps a way back by default, but it comes with no warranty (see the
> [MIT license](LICENSE)). Read what each item is before you remove it, and keep backups
> (Time Machine) of anything you care about.

## Quick start

You need a Mac, Git and [Node.js 24](https://nodejs.org/) (details and options are in
[Build and run from source](#build-and-run-from-source)). There is no download: you build the app
yourself.

```bash
git clone https://github.com/andrei-pisklenov/mac-cleaner.git
cd mac-cleaner
corepack enable
yarn install
yarn dev
```

That opens the app. A scan only reads, so it is safe to look around: nothing changes until you
confirm a cleanup. To keep the app, run `yarn package` and drag `Mac Cleaner.app` to
`/Applications`. Prefer the terminal? See [From the command line](#from-the-command-line).

## What it does

- **Safe to remove**: caches and other data that a tool rebuilds by itself, each from a
  hand-written rule with a source.
- **Needs review**: things only you can judge, such as leftovers of uninstalled apps, old iPhone
  backups, installers in Downloads or `node_modules` of projects you stopped working on.
- **Apps and folders**: your installed apps with their data and when you last opened them. Remove
  an app together with its data.
- **System** and **Large folders**: what else takes space, to look at only.
- **Trash or quarantine first**: removed items can be restored, and History shows what was done.
  The exceptions are the caches of Docker, uv and pnpm: the tool deletes them itself, for good, so
  they are never ticked for you and run one at a time.
- **Never suggest this**: hide an item or a whole rule until you undo it in Settings.

Nothing leaves your Mac: there is no account, no tracking and no network code in Mac Cleaner itself.

### Needs review

Mac Cleaner never ticks these for you. Each one says what you would give up.

<p align="center">
  <img src="docs/media/needs-review.png" alt="The Needs review list with nothing ticked: an old iPhone backup, Xcode build data, Gradle caches, node_modules of two old projects and two installers. The panel on the right warns that an old backup may be the only copy of some photos or messages." width="100%">
</p>

Before anything in this list moves, you tick its warning and then type `delete`.

<p align="center">
  <img src="docs/media/confirm.png" alt="The confirmation dialog, step 1 of 2, Check what you give up: two items, each with its warning and its own box to tick, and a Continue button that is off until you tick one." width="100%">
</p>

### Large folders

See what takes space in your home folder, level by level. This view only measures; folders that a
rule covers link to their item in the lists.

<p align="center">
  <img src="docs/media/large-folders.png" alt="Large folders: the home folder's subfolders sorted by size, from Library with 27.6 GB down to Downloads, each with a bar, its dates and how many items the rules found in it." width="100%">
</p>

The screenshots show a demo home folder with made-up files.

### Status

The project is young, and the version number says so. Every rule is listed in
[docs/rules.md](docs/rules.md), with the evidence in
[docs/rules-evidence.md](docs/rules-evidence.md); what is built and what comes next is in
[docs/architecture.md](docs/architecture.md).

## Principles

The full list, binding for every change, is the
[constitution](.specify/memory/constitution.md). In short:

- **Scanning only reads.** Nothing changes until you confirm a cleanup.
- **"Safe" is a fixed list of rules, never a guess.** Each rule names its location, explains why it
  is safe and links to the owner's documentation. Anything inferred goes to "Needs review".
- **Removal can be undone by default.** In the app, Safe items go to the Trash (or to quarantine,
  or are deleted for good with a separate red button); items that need review go to quarantine
  (or the Trash) and are deleted for good only from the Quarantine page, after you confirm it.
  Quarantine keeps Safe items restorable for 30 days by default (a setting in the app; always 30
  days for command line runs) and items that needed review until you decide. The command line uses
  quarantine, or deletes for good with `--permanent`.
- **Open source, built by you.** There are no downloads of the app and no downloaded rules. You
  read the code, build it on your Mac and run what you built.

## Build and run from source

Requirements: macOS on Apple silicon or Intel, Node.js 24 (see `.nvmrc`) with Corepack. Node 24
ships Corepack; on newer Node versions install it first with `npm install --global corepack`.
Your home folder must be on the Mac's own disk: a home folder on a network disk is not supported.
Mac Cleaner reaches its data folders there by their identity (macOS's `/.vol`), and on a disk
without it, it refuses to write or read them rather than fall back to paths, so removal, restore
and saving settings stop with a message (see [SECURITY.md](SECURITY.md)).

Get the code and install its packages as in the [Quick start](#quick-start); `yarn dev` then runs the
app from source with live reload.

Build the app (`apps/desktop/release/mac-arm64/Mac Cleaner.app`, or `mac/` on Intel):

```bash
yarn package
```

Then drag `Mac Cleaner.app` to `/Applications` if you want to keep it.

To update, get the new code, build again and replace the app:

```bash
git pull && yarn install && yarn package
```

To uninstall, first restore anything you still want from the Quarantine page, then delete the app and
the three data folders listed under [From the command line](#from-the-command-line). Deleting them
deletes what is in quarantine too.

### Full Disk Access

macOS hides some folders (iPhone backups, the Trash, Mail, many app containers) from every app
until you allow it. Open **System Settings › Privacy & Security › Full Disk Access** and turn on
Mac Cleaner. Without it, the app checks what it can and marks the rest "Not checked".

When you run `yarn dev`, the permission applies to the Electron binary in `node_modules` instead.

### Keep the permission across rebuilds (optional)

macOS ties the permission to the app's signature. By default `yarn package` signs ad hoc, which
gives every build a new signature, so you have to allow access again after each rebuild. To avoid
that, create a local signing certificate once:

```bash
./scripts/create-signing-identity.sh
```

It adds a self-signed certificate "Mac Cleaner Local Signing" to your login keychain (macOS asks
for your password to trust it for code signing). `yarn package` then uses it automatically. It is
trusted only on your Mac. Remove it in Keychain Access when you no longer need it; after that, the
permission has to be granted again.

Know the trade-off before you create it: any program that runs as you can use this certificate,
through `codesign`, without a prompt. It can sign its own code as Mac Cleaner, and macOS then
gives that code Mac Cleaner's Full Disk Access. Without the certificate (ad hoc signing, the
default) this is not possible, because the permission is tied to the exact build.

macOS remembers the permission by the app's identifier plus this certificate, so it stays when
the code changes. Tested: a rebuild with a different code hash kept the permission.

When you test this yourself from Terminal, start the app with `open "…/Mac Cleaner.app"`, not by
running the binary inside it. Started directly, macOS checks Terminal's permission instead of the
app's.

## From the command line

The same scanner runs in Terminal. From the repository root, after `yarn install`:

```bash
yarn mac-cleaner scan --summary
```

It lists what is safe to remove with the reasons, how much needs review (the app shows those
items), and what was not checked; it changes nothing. To remove the Safe items that are ready:

```bash
yarn mac-cleaner plan --safe
```

```bash
yarn mac-cleaner remove --plan <code>
```

`plan` prints the items, the total and a confirmation code; `remove` moves exactly those items
to a quarantine you can undo for 30 days (`yarn mac-cleaner quarantine list`,
`yarn mac-cleaner restore <run-id>`). A code is valid for 15 minutes and works once. Needs
review items are never removed from the command line. Items you hid in the app with "Never
suggest this" stay hidden here too (`yarn mac-cleaner exclusions list`).
Quarantined items still use their space until the quarantine is purged: once their retention is over,
`yarn mac-cleaner quarantine purge --expired` deletes them for good (the app does this at
start). To free the space at once, make the plan with
`yarn mac-cleaner plan --safe --permanent`: the same Safe items are then deleted for good, which
cannot be undone. Every command has `--json` for scripts
and AI agents: with Claude Code (or a similar agent) in this repository, say "clean my Mac" and
it follows this flow and asks before it removes anything; other agents find their way in
[AGENTS.md](AGENTS.md). Details: [docs/cli.md](docs/cli.md).

Mac Cleaner keeps its own data in three folders, which it never offers for removal: the
quarantine and the command line's plans in `~/Library/Application Support/MacCleaner`, the app's
settings in `~/Library/Application Support/Mac Cleaner` (with a space) and the action log in
`~/Library/Logs/MacCleaner`.

## Finding more to clean: custom rules

After a cleanup, ask your AI agent (Claude Code or another agent that can run commands) in this
repository: "Find out what else takes space on my Mac and what of it I can delete". It follows the
project skill [`.claude/skills/add-cleanup-rules`](.claude/skills/add-cleanup-rules/SKILL.md): it
only reads your Mac, shows what takes space and whether each folder can go and why, with the
owners' documentation as proof, and, if you want, writes **custom rules** for your Mac. Custom
rules are code in `packages/core/src/rules/custom/`, always in Needs review and marked **Custom**
in the app; you remove their items there. They live in files the project never edits, so
`git pull` keeps them; they are listed in [docs/custom-rules.md](docs/custom-rules.md).

The project's own rules are each a TypeScript file backed by a source;
[docs/adding-rules.md](docs/adding-rules.md) shows how to add one, and how a custom rule becomes
one.

## Development

| Command | What it does |
|---|---|
| `yarn dev` | Run the app with live reload |
| `yarn lint` / `yarn lint:fix` | ESLint, which also checks and fixes formatting (no Prettier) |
| `yarn typecheck` | TypeScript in every workspace |
| `yarn test` | Unit tests (Vitest) |
| `yarn build` | Build main, preload and renderer into `apps/desktop/out` |
| `yarn smoke` | Start the built app without a window or Dock icon, scan and remove on a temporary fake home through the UI bridge and check the results |
| `yarn e2e` | End-to-end tests (Playwright): build the app, then click through scan, removal, Undo, the Needs review dialog, Quarantine, History, Settings, "Never suggest this", the list filters and Large folders in the hidden window, each test on its own temporary fake home. Local only: CI does not run it |
| `yarn build`, then `node apps/desktop/scripts/smoke.mjs --screenshots <dir>` | Like `yarn smoke` (which builds first; this uses the last build), but scans your home folder (read only) and saves screenshots of the hidden window, light and dark |
| `yarn scan` / `yarn scan --json` | Read-only scan from the command line (dry run); changes nothing |
| `yarn package` | Build `Mac Cleaner.app` locally |
| `yarn icon` | Render the app icon (`apps/desktop/build/icon.svg`) to `icon.png` and `icon.icns` |
| `yarn check` | Lint, typecheck, test and build in one go |
| `yarn rules-doc` | Write `docs/rules.md` from the rules (needed after changing a rule) |

Dependencies are installed only when they are at least 7 days old (`npmMinimalAgeGate` in
`.yarnrc.yml`), and install scripts run only for packages listed in `dependenciesMeta`.

The layout of the repository, the stack and where Mac Cleaner keeps its own data on your Mac are
in [docs/architecture.md](docs/architecture.md).

### Security model of the app

- The window runs sandboxed with context isolation and without Node. It can only call the
  functions the preload script exposes, and the main process answers only its own page.
- The built page has a strict Content Security Policy and cannot open windows or navigate away.
- The packaged app has Electron's fuses set so that no other program can start it as plain Node
  (`ELECTRON_RUN_AS_NODE`), with `NODE_OPTIONS` or with a debugger and borrow its Full Disk Access;
  it loads only its own, integrity-checked `app.asar`. It is signed with the hardened runtime, so
  macOS ignores `DYLD_*` variables and refuses debuggers; it has only the JIT entitlement V8 needs
  and the one that lets a self-signed build load its own Electron framework.
- Every file move and deletion lives in one guarded module (`packages/core/src/removal/`), which
  checks each item again right before it moves. ESLint rejects `rm`, `unlink`, `rename` and similar
  calls anywhere else, and `chmod`, `utimes`, `symlink` and similar calls outside tests; it allows
  `child_process` only in the few files that start tools, listed in `eslint.config.js`. Writing a
  file is not covered: the app and the CLI write their own settings, logs and plans. This is a
  tripwire for mistakes, not a sandbox. The only other places allowed to move or delete are the
  app's move to the Trash (`apps/desktop/src/main/trash.ts`) and the build scripts and tests, which
  touch only temporary folders they made, each with a comment that says why.
- The window sends item IDs, or for Remove app the `~` paths of the ticked data folders, and the
  main process looks each one up in its own scan: nothing the window sends is used as a path.
- Accepted risk: to measure and clean developer caches, a scan runs your own developer tools
  (`docker`, `pnpm`, `uv`, `simctl`, and `brew` when you remove an app installed as a Homebrew
  cask). Some of them are found in folders you can write to (`~/.local/bin`, `~/.cargo/bin`,
  `~/.docker/bin`, `~/Library/pnpm`, nvm's folders, and usually `/opt/homebrew/bin` and
  `/usr/local/bin`), so another program running as you could replace them. macOS may let these
  child processes use Mac Cleaner's Full Disk Access. Restricting the tool locations is planned;
  until then, grant Full Disk Access only if you trust what is installed in those folders.

## Contributing and security

Contributions are welcome: see [CONTRIBUTING.md](CONTRIBUTING.md). New rules need a source; the
rule-proposal issue template asks for what is needed. Please report security problems, including
anything that makes Mac Cleaner offer or remove the wrong thing, privately as described in
[SECURITY.md](SECURITY.md).

## License

[MIT](LICENSE)
