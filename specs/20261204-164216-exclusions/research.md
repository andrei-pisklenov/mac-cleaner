# Research: Exclusions ("Never suggest this")

Decisions as PLAN.md, deletion-design.md and docs/cli.md recorded them, with their dates.

## Users can only narrow

- **Decision**: no downloaded rules and no user-written rules. Users can only narrow ("Never
  suggest this"): built 2026-12-04 for one item, one project's folders or everything a rule finds.
- **Rationale**: "Safe" is an allowlist of hand-written rules with sources (constitution,
  Principle II); a user rule would be a guess the project cannot review.
- **Alternatives considered**: user-written rules (rejected, PLAN.md §3a).

## Where they are stored

- **Decision**: stored with the app's settings, in the same `settings.json`, listed in Settings with
  "Suggest again". They are kept apart from the other settings in memory, so saving a slider never
  sends or overwrites them, and every write goes through one queue with a temporary file and a rename.
- **Rationale** (code comments): the file is in the app's own data folder, which is deny-listed;
  a crash or a full disk leaves the old file or the new one, never half of one.

## Applied on every read of the latest scan (2026-12-04)

- **Decision**: the latest scan is read with the user's exclusions applied every time, so an item
  hidden after the scan can no longer be removed or shown in Finder; the request for it is skipped
  and logged as `skip`. The CLI does the same with a plan's fresh scan. Exclusions live outside the
  removal module and only ever take items away; the module itself is unchanged.
- **Rationale**: an item hidden after the scan must not be removable through a selection or plan
  made before.

## The command line honours and lists, the app writes (decision 2026-12-04)

- **Decision**: the command line reads the same file; it honours and lists the exclusions. Adding
  and undoing happens in the app, so the two never write the file at once. `scan` leaves hidden
  items out and counts them; `plan --safe` never plans one (an `--exclude` for one is accepted);
  `remove --plan` skips an item hidden after the plan was made and removes the rest.
- **Decision**: when the settings file exists but cannot be read, nothing is hidden: `scan` says
  so, `plan` and `remove` refuse (exit 3), since they could otherwise take an item the user excluded.
- **Alternatives considered**: `exclusions add` and `remove` in the CLI (not built: two writers of
  one file).

## The record comes from the scan, not the window

- **Decision**: the window sends only a kind and an ID; title, `~` path, rule and rule title come
  from the latest scan or the rules list. A target the latest scan does not hold is refused.
  "Suggest again" is always possible, also for an item or rule that no longer exists.
- **Rationale**: the main process trusts only IDs from the window (constitution, Principle VII).

## Limits on the stored list

- **Decision**: the file is untrusted input: only well-formed entries are kept, one per kind and ID,
  at most 2,000 ("more than anyone would set by hand"), texts at most 1,000 characters; a missing
  date reads as 1970-01-01.
- **Rationale**: a damaged or hostile file must not grow the lists without bound.
