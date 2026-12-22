# Research: Command line

Decisions behind the built command line, with the dates the sources give. Sources: `docs/cli.md`,
`docs/PLAN.md`, `CLAUDE.md`, the `clean-my-mac` skill, the code comments in `apps/cli/src/` and the
commit messages named below. Where no alternative is recorded, it says so.

## 1. A plan with a one-time code, no `--yes` or `--force`

- **Decision**: removal from the command line goes scan → plan → remove with the plan's code
  (2026-11-27, when the summary, plans and the agent flow were added to the
  CLI, which until then only ran `scan`). The code is the only way in; there is no
  `--yes` or `--force` (`docs/cli.md`).
- **Rationale**: an agent drives the CLI, but the user decides; the code ties the user's yes to
  one exact list of items and a total that the user saw.
- **Alternatives considered**: a confirmation flag (`--yes`, `--force`), rejected by
  `docs/cli.md` ("There is no `--yes` or `--force`").

## 2. What the code covers

- **Decision**: the code is the first 40 bits of a SHA-256 over the scan time, the plan time, the
  rules version, the mode, both thresholds and the sorted item IDs with sizes, written as eight
  Crockford base32 characters in two groups (`plan.ts` `planCode`). Plan time and rules version
  were bound in on 2026-11-27, the thresholds on 2026-12-04.
- **Rationale**: editing `createdAt` or `rulesVersion` in a plan file must break the code, "so the
  15-minute limit and the rules check cannot be dodged". Crockford's alphabet has no
  I, L, O or U, "so a code read aloud or retyped is hard to get wrong"; typed I and L read as 1,
  O as 0 (`normalizeCode`).
- **Alternatives considered**: none recorded.

## 3. A code works once: an exclusive claim

- **Decision**: `remove` claims the plan by creating `<code>.used` exclusively once the fresh scan
  matches, then marks the plan used (2026-11-29).
- **Rationale**: two runs of one code must not both remove, and a plan edited back to unused must
  stay used. "Works once" is a guard against mistakes, not a security boundary: anyone who can
  edit the user's files could reset it, and `remove` still moves only Safe items a fresh scan finds
  ready (`docs/cli.md`).
- **Alternatives considered**: `usedAt` in the plan file alone, the earlier design.

## 4. Plans live 15 minutes

- **Decision**: a plan expires 15 minutes after it was made; a creation time in the future is
  refused (`plan.ts` `PLAN_LIFETIME_MS`, `planRefusal`).
- **Rationale**: not recorded.
- **Alternatives considered**: none recorded.

## 5. A fresh scan, a tolerance at the plan step, exact checks in the removal module

- **Decision**: `remove` scans the plan's rules again with the plan's thresholds. A missing item or
  one of another kind refuses the whole plan; a waiting item or a size moved by more than 10 % (at
  least 10 MB) skips only that item (`checkPlanAgainstScan`). The removal module then checks every
  item exactly against that fresh scan (path, device and inode, size, file count, newest change,
  open files).
- **Rationale**: the plan file sits in the user's own folder, so `remove` never trusts it for
  paths and resolves the IDs against a fresh scan (`plan.ts` header comment); the exact checks are
  the removal module's, against that fresh scan (`docs/cli.md`). Why 10 % and 10 MB is not
  recorded.
- **Alternatives considered**: none recorded.

## 6. Only ready Safe items that go to quarantine

- **Decision**: Needs review items are never planned; items their own tool deletes (Docker build
  cache, uv cache, pnpm store) are listed as not included; deleting for good needs `--permanent`
  (`docs/cli.md`, `buildPlan`).
- **Rationale**: Needs review items need the app's per-item warnings and typed confirmation;
  tool commands cannot be undone.
- **Alternatives considered**: none recorded.

## 7. The CLI never purges on its own

- **Decision**: `quarantine purge --expired` deletes Safe items of runs past their retention, as
  the app does at start; Needs review items are never purged there (2026-11-29).
  Retention is 30 days for CLI runs (`RETENTION_DAYS`).
- **Rationale**: "A CLI-only user never got quarantine space back". Before it, the
  docs stopped promising the space back after 30 days and pointed to `--permanent`.
- **Alternatives considered**: none recorded. The skill runs the purge only after the user's yes.

## 8. Exit codes: 5 for Mac Cleaner's own failures

- **Decision**: 0 done, 1 rules failed, 2 wrong usage, 3 refused, 4 root, 5 Mac Cleaner itself
  failed; with `--json`, exit 5 prints only a `mac-cleaner.error` object (2026-11-29).
  An aborted removal and a restore that restored nothing but refused something exit 3
  (2026-11-27).
- **Rationale**: "Exit 5, never 1: agents read exit 1 as 'the report is still valid'" (`main.ts`).
- **Alternatives considered**: exit 1 for crashes, the earlier design.

## 9. The summary is an allowlist

- **Decision**: the summary copies named fields, never spreads findings, and every string passes
  `scrubHome`, which replaces the home folder only as a whole path (`/Users/al` never turns
  `/Users/alice` into `~ice`) (core's `scrubHome` in `packages/core/src/paths.ts`, which the
  summary, plans, exit-5 messages and the scanner's problem messages all use).
- **Rationale**: the summary is shown in chats; absolute paths, raw facts and tool output must not
  leak into it.
- **Alternatives considered**: none recorded.

## 10. Exclusions are honoured and listed, never changed

- **Decision**: the CLI reads the app's "Never suggest this" choices and only lists them; adding
  and undoing happens in the app, "so the two never write the file at once" (decision 2026-12-04,
  `docs/cli.md`). When the file cannot be read, `plan` and `remove` refuse. Details in the
  [exclusions spec](../20261204-164216-exclusions/spec.md).
- **Rationale**: a plan could otherwise hold an item the user said never to suggest.
- **Alternatives considered**: none recorded.

## 11. Threshold flags with the Settings' limits

- **Decision**: `scan` and `plan` take `--stale-project-days <30-730>` and
  `--stale-worktree-days <7-365>`; the plan keeps them and `remove` takes no threshold flags
  (2026-12-04; `docs/PLAN.md` section 3: "The CLI takes both thresholds as flags").
- **Rationale**: the rules must find again what the plan saw. Today only Needs review rules use
  them, so they do not change what `plan --safe` contains (`docs/cli.md`).
- **Alternatives considered**: none recorded.

## 12. Never as root

- **Decision**: every command refuses to run with uid 0 (exit 4).
- **Rationale**: the CLI cleans the home folder of the user who runs it, as that user
  (`docs/cli.md`; constitution, Principle IV).
- **Alternatives considered**: none recorded.
