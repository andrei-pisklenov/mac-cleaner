# Research: Custom rules and the skill that finds them

## Where custom rules live, and git

- **Decision**: TypeScript files in `packages/core/src/rules/custom/`, registered in
  `rules/custom/index.ts` (`CUSTOM_RULES`), which the project ships with an empty list and never
  edits again. Evidence in `docs/custom-rules-evidence.md` (shipped with an intro only), listed in
  the generated `docs/custom-rules.md`. The user commits them on their own local branch.
- **Rationale**: rules are code (constitution II, VII); the CLI and `scripts/rules-doc.mjs` import
  `.ts` directly, so no build-time glob. Files the project never edits cannot conflict on
  `git pull`. Committing keeps them reviewable and ready for an upstream pull request.
- **Alternatives considered**: a JSON/YAML file of paths loaded at run time (breaks "rules are
  code", needs a parser and a trust model); gitignored custom files (lost on a fresh clone, not
  reviewable, and the doc staleness check could not run); auto-discovery of files by glob (needs a
  bundler feature the CLI and the doc script do not share).
- **Known limit**: if a later version changes how `docs/custom-rules.md` is rendered, the check
  fails until the user runs `yarn rules-doc`; the failure message says so.

## Enforcing "custom means Needs review"

- **Decision**: a loader (`rules/custom-rules.ts`, owned by the project) validates every entry of
  `CUSTOM_RULES`: ID matches `custom/<lowercase words>` and is unique among all rules; `list` is
  `review`; `action.kind` is not `command`; `risk` is set; `sources` or `reasoning` is set;
  `evidence` points into `docs/custom-rules-evidence.md`. A valid rule is copied with
  `origin: 'custom'`. A refused one becomes a stand-in rule `custom/refused-<n>` that finds nothing
  and reports "not checked: refused custom rule <id>: <reasons>"; `index.test.ts` fails while any
  custom rule is refused. The `CustomRule` type also limits `list` to `'review'` and leaves out
  `origin`, so most mistakes fail the typecheck first.
- **Rationale**: types can be bypassed with a cast; the runtime check is what the app relies on.
  The registry, not the file, decides the origin (FR-002). A stand-in keeps the scan going and
  shows the reason where the user already looks for rules that could not check.
- **Alternatives considered**: throwing at load (one bad file would stop the app from starting);
  silently dropping (FR-003 wants the reason shown).

## Rule set version

- **Decision**: `RULES_VERSION` stays the global rule set's version. Reports add `customRules`
  (the number of custom rules) only when there is at least one, and each finding of a custom rule
  has `origin: 'custom'`.
- **Rationale**: bumping `RULES_VERSION` would edit a project file; statistics and journals record
  rule IDs, and the `custom/` prefix tells custom items apart there without a new field. Restore
  works from the journal, so it does not need the rule (a deleted custom rule's items can still be
  restored). With no custom rules every output is byte-for-byte as today.

## Overlap with global rules

- **Decision**: after all rules ran, the scanner drops a custom finding whose path equals, contains
  or lies inside a folder of a global rule: its findings' paths, the folder its tool command works
  on (`measuredPath`, uv and pnpm, which have no path on the finding) and its `claims`; it adds a
  "nothing found" note to the custom rule: "Left to <global rule ID>: <~ path>". Global findings
  are never dropped. (Found in review: comparing finding paths alone let a custom rule quarantine
  uv's cache by hand next to `uv cache clean`.)
- **Rationale**: when the project later adds a rule for the same folder, the reviewed rule wins
  and the size is not counted twice. The removal guard runs the rule again before removing, so it
  needs no change.
- **Alternatives considered**: refusing the custom rule (it may still find other folders); a
  `claims` requirement (does not cover folders outside `~/Library/Caches`).

## Showing custom

- **Decision**: app: a `Custom` chip in the row title and in the details' Rule line, with "Written
  on this Mac; not reviewed by the Mac Cleaner project". CLI text summary: the Needs review line
  says how many items are custom; JSON: `totals.review.custom` `{ items, bytes }` only when there
  are any (additive field, `schemaVersion` stays 1 as `docs/cli.md` allows). Plans: a custom
  finding is never planned, also if a future change let review items into plans.
- **Rationale**: FR-009/010; additive JSON keeps agents reading version 1 working.

## Tests in the real window

- **Decision**: a fixture custom rule `custom/smoke-fixture` (a folder
  `~/.mac-cleaner-custom-fixture` with a marker file) in `apps/desktop/src/main/smoke/customRule.ts`
  (the core package has no testing export). The app's main process adds it only
  when the home is a checked fixture home (the same gate as the fixture Trash), so smoke and e2e
  see a custom item; a real home can never get it.
- **Alternatives considered**: shipping a sample custom rule (would appear on every Mac); an
  environment switch alone (could be set on a real home).

## The skill

- **Decision**: rewrite `.claude/skills/add-cleanup-rules/SKILL.md` for users: setup, read-only
  inventory and scan, coverage, a "what takes space" report with verdicts, research, then custom
  rules on the user's yes, checks, commit on yes, and how to rebuild and review in the app. Keep
  `inventory.sh` and `coverage.mjs` (which learns to mark custom findings). Add
  `references/patterns.md`: detection patterns with the existing rule to copy, the traps found on
  2026-12-19, and a checklist of common locations by family. Agent-neutral wording.
  `docs/adding-rules.md` stays the maintainers' path for global rules and gets "From custom to
  global".
- **Rationale**: the user decided one skill for users; maintainers add global rules in their own
  sessions without it.
- **Research input**: the 2026-12-19 research (notes outside the repository) measured on a real Mac
  where Docker's disk image, an app's VM bundle, VS Code workspace storage of deleted folders,
  editor `CachedData` of old builds and Electron apps' Chromium caches in `Application Support`
  were the largest uncovered data, and found that `app-caches/unnamed` can offer whole tool folders
  that hold more than a cache (Poetry's `virtualenvs`, Deno's `location_data`, pipx's `.run-key`).
  Those become traps in the reference file; fixing the global rule is a separate change.
