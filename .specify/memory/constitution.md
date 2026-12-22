<!--
Sync Impact Report
- Version change: 1.1.2 -> 1.1.3 (PATCH: wording of an existing principle)
- Modified principles: IV. Removal Is Guarded and Reversible by Default (the ESLint exceptions no
  longer name the atomic save of settings.json; Mac Cleaner's own data files are reached only
  through the removal module's checked data-files helper, never through a link)
- Added sections: none
- Removed sections: none
- Templates: none need changes (they read the constitution at runtime)
- Deferred TODOs: none
-->
# Mac Cleaner Constitution

Mac Cleaner is an open-source (MIT) macOS app that finds files the user no longer needs, explains
why each one can or cannot be removed, and removes only what the user chooses. It removes files on
other people's Macs, so every principle below serves one rule: when in doubt, report only.

## Core Principles

### I. Scanning Only Reads

- A scan MUST NOT create, change, move or delete anything outside the app's own data folder; it
  only reads (`lstat`, `readdir`, Spotlight metadata, read-only tool queries).
- Removal is a separate, guarded step. It acts only on findings of the latest scan, chosen by ID,
  never on paths sent by the window or typed by the user. (Removing an app names its ticked data
  folders, which are only matched against a fresh look at that app.)
- Features that only look (Large folders, the app inventory, the System list in v1) stay read only
  until a spec explicitly adds a removal path through Principle IV.

Rationale: a user must be able to run a scan with no risk at all; trust in the report comes first.

### II. "Safe" Is an Allowlist, Never a Guess

- An item MAY appear in the Safe list only when a hand-written rule names its location, cites a
  source that says the data is rebuildable (Apple's folder semantics or the owning tool's own
  documentation; observation on real Macs finds candidates, never proves safety), and waits while
  the owning app or tool runs.
- Two exceptions, each only when the rule's evidence section states and justifies it: a tool with
  no single process to wait for (the npm cache, which npm uses inside many tools at any time) MAY
  rely on the removal guard's open-files check instead of waiting, when the tool's own
  documentation says its cache is rebuildable and verifies itself; and a Safe-list rule MAY be
  report-only (the Trash is listed for its size, but Mac Cleaner never empties it).
- Everything inferred by heuristics (leftovers of uninstalled apps, unused apps, old backups,
  stale projects, caches without a named rule) MUST go to Needs review.
- Anything the rules cannot classify is shown or skipped, never offered for removal.
- Every rule has an evidence section in `docs/rules-evidence.md`, fixture tests with negative
  cases (a symbolic link, the owner running, a path outside the rule's roots), stays generic (no
  user names, absolute home paths or values from one Mac), and is listed in the generated
  `docs/rules.md`.
- Custom rules, written for one Mac in the user's own clone (the `add-cleanup-rules` skill), are
  code in `packages/core/src/rules/custom/`, like every rule. They MUST be Needs review only:
  never Safe, never a tool command that deletes for good, never in a command-line plan. The
  registry marks them custom and refuses one that breaks this or whose ID is not under `custom/`;
  the app, the command line and their docs show them as Custom. They meet the same bar as global
  rules, except that their evidence is in `docs/custom-rules-evidence.md` and they are listed in
  the generated `docs/custom-rules.md`, so they never touch a file the project edits. A custom
  rule becomes global only through the project's review.

Rationale: a guess that deletes the wrong folder costs the user data; an allowlist with sources
can be reviewed by anyone. A rule reviewed only by its author and an agent stays behind the review
dialog.

### III. Protected Data Is Never Offered

- Credentials, keys, tokens, settings and user documents MUST NOT be offered in the Safe or Needs
  review lists. Only removing a whole app (Apps list) takes its settings with it, and it says so.
- The deny-list (`packages/core/src/deny.ts`) is closed by default: system folders, other users'
  homes, Keychains, Mail, Messages, Photos and Music libraries, iCloud Drive, `CloudStorage`
  folders, `.git` folders, `.ssh`, `.gnupg` and the app's own data are never a candidate, and the
  walker does not enter them (libraries and `.git` may be sized from metadata only).
- The walker reads metadata only (`lstat`, `readdir`) and never opens a file, never follows
  symbolic links and never crosses a volume boundary, so scanning never downloads cloud files;
  files not downloaded from iCloud count as using no space.
- A configured tool location is untrusted input: it is used only when it lies strictly inside the
  home folder, is not denied and contains the tool's own marker entries.

Rationale: some data cannot be rebuilt or synced deletions spread to other devices; the safest way
to protect it is to never look at it as a candidate.

### IV. Removal Is Guarded and Reversible by Default

- `packages/core/src/removal/` is the only code allowed to rename, delete, copy or truncate the
  user's files; ESLint enforces it, and each exception (the move to the Trash, test cleanup of
  temporary folders) is disabled for one place with a comment. Mac Cleaner's own data files and
  folders (settings, journals, the action log, plans) are reached only through that module's
  checked data-files helper, never through a link.
- Right before anything moves, the guard checks every item again: the rule still finds it, the
  real path is inside the rule's roots and the home folder, on the same disk, owned by the user,
  not denied, unchanged (device, inode, size, file count, newest change) and not open in any
  program. A failed or uncertain check skips the item and says why.
- Every list's main action keeps a way back (the Trash or quarantine, restorable). Deleting for
  good is a separate, explicit action, only for Safe items or from the Quarantine page after the
  user confirms it, and every removal, restore, purge and tool command is logged.
- The command line removes only Safe items, only through a confirmed plan with a one-time code,
  and never as root. Agents follow the `clean-my-mac` skill and never run `remove` or
  `quarantine purge` without the user's yes to that exact plan.

Rationale: this is the only part of the app that changes the user's Mac, so every step is checked
at the moment it happens and every step can be undone or followed in the log.

### V. Explain Every Item

- Every finding states its rule, its evidence, its size, what happens after removal and how to get
  it back. Buttons say exactly what they do; none is a bare "Delete".
- Numbers are honest: sizes are allocated blocks with hard links counted once; a size with
  unreadable parts is shown as a lower bound and an unknown size as unknown; "no date" is
  "unknown", never "unused"; what could not be checked (no Full Disk Access, partial reads) is
  shown as not checked.

Rationale: the user decides; the app's job is to give them what they need to decide well.

### VI. The Real Home Folder Is Never a Test Subject

- `packages/core` gets the home folder and environment only from `ctx.home` and `ctx.env`, never
  `os.homedir()` or `process.env` (enforced by lint).
- Unit, smoke and end-to-end tests run on temporary fake homes; with a fake home the app's system
  probe is isolated: it sees none of this Mac's processes, Spotlight matches for an app's bundle
  ID, Docker data or Time Machine snapshots. It still reads, read only, this Mac's installed apps
  (Spotlight, LaunchServices, `/Applications`) and open files (`lsof`); both can only make the app
  offer less, so a test may see fewer findings, never more. Smoke and end-to-end runs keep
  Electron's user and session data inside the fake home. Nothing in a test may change anything
  outside its fake home.
- Nobody working on this project deletes, moves or changes files in their real home folder to try
  something, not even a rule. `scan --json` output (absolute paths) is never committed or pasted.

Rationale: a cleaner's bugs delete things; they must only ever delete things in a temp folder.

### VII. Open, Local and Built From Source

- No binaries are published and no rules are downloaded: users clone, read, build and run what
  they built. The app loads no remote content.
- The window runs sandboxed with context isolation and no Node, behind a strict CSP; it talks to
  the main process only through the typed preload API, and the main process validates every
  message and trusts only IDs. The packaged app keeps its Electron fuses and hardened runtime.
- Facts about the user's Mac (statistics, scan results) stay on the Mac.

Rationale: an app with Full Disk Access must be one the user can read end to end.

## Technology and Security Constraints

- Electron + React + TypeScript (`strict`, ESM) in Yarn 4 workspaces on Node 24; ESLint is also
  the formatter (no Prettier); Vitest for tests; Playwright `_electron` for end-to-end tests.
- `packages/core` is pure TypeScript with no Electron; `apps/desktop` holds main, preload and the
  renderer; `apps/cli` reuses the same core. No native Node modules.
- Dependencies are installed only when at least 7 days old (`npmMinimalAgeGate`), install scripts
  run only for packages listed in `dependenciesMeta`, and GitHub Actions are pinned to SHAs.
- System commands run from fixed paths, without a shell, with a minimal environment and a
  timeout. The app never runs as root; admin-only actions go through the macOS admin prompt.
- The current architecture and the decisions behind it are in `docs/architecture.md`.

## Development Workflow

- Spec Kit is the development framework. Every new feature or change of behaviour starts with
  `/speckit-specify` and goes `/speckit-clarify` (when anything is unclear) → `/speckit-plan` →
  `/speckit-tasks` → `/speckit-analyze` → `/speckit-implement` → `/speckit-converge`, in
  `specs/<timestamp>-<name>/`. The spec states what and why; the plan checks itself against this
  constitution before any code is written.
- A bug fix MAY skip a new spec when an existing spec already states the right behaviour; when
  the spec was silent or wrong, the fix updates that spec. Dependency updates and typo fixes need
  no spec.
- New or changed global cleanup rules follow `docs/adding-rules.md`: the rule's evidence section
  is its specification; bump the rule's `version` and `RULES_VERSION`, then run `yarn rules-doc`.
  Custom rules follow the `add-cleanup-rules` skill and bump neither `RULES_VERSION` nor a file
  the project edits.
- `yarn check` (lint, typecheck, tests, build) passes before every commit; `yarn smoke` for
  changes to the app or removal; `yarn e2e` and a test in `apps/desktop/e2e/` for changes to the
  window.
- Commits follow Conventional Commits; one topic per pull request, with tests for what changed.
  When behaviour changes, its spec and the docs (README, `docs/`, `CLAUDE.md`, the skills in
  `.claude/skills/`) change in the same pull request.

## Governance

- This constitution supersedes every other practice in the repository. `CLAUDE.md`, the README,
  `CONTRIBUTING.md` and the docs refer to it instead of restating it.
- Amendments go through `/speckit-constitution`, in a pull request that says why, with the
  version bumped by semantic versioning: MAJOR for a principle removed or redefined, MINOR for a
  principle or section added or materially expanded, PATCH for wording.
- Every plan has a Constitution Check, every pull request review checks compliance, and any
  complexity a principle does not allow is justified in the plan's Complexity Tracking table.
- Runtime guidance for agents is in `CLAUDE.md`; the Spec Kit version and its upgrade command are
  in `CONTRIBUTING.md`.

**Version**: 1.1.3 | **Ratified**: 2026-12-16 | **Last Amended**: 2026-12-21
