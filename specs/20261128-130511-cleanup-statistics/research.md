# Research: Cleanup statistics

Decisions behind the built feature, moved from `docs/deletion-design.md` "Statistics". Dates are
the dates the decisions were made.

## Say "Deleted", not "freed" (2026-12-04)

- **Decision**: what the statistics count is what Mac Cleaner deleted, not what macOS shows as
  free. The window and the CLI say "Deleted"; the data and the JSON keep the name `freed`.
- **Rationale**: "166 GB freed" was reported on a Mac with 131 GB free. A Time Machine local
  snapshot keeps deleted files on the disk until the next backup or until macOS removes it, and a
  tool's own figure (Docker) is space inside its disk image.
- **Alternatives considered**: "freed", the earlier wording.

## Show what a local snapshot may still keep (2026-12-04)

- **Decision**: when a local snapshot (`tmutil listlocalsnapshotdates /`, no admin rights) is
  older than deletions, show "A Time Machine snapshot from <date> may still keep up to N of this on
  your disk". N counts what was deleted after the oldest snapshot.
- **Rationale**: a local snapshot keeps deleted files until the next backup or until macOS
  removes it. N is an upper bound, since what was created after the snapshot is not in it.
- **Alternatives considered**: not recorded in the source docs.

## Measure free space around each deletion (2026-12-04)

- **Decision**: `purge` and `command` log lines carry the volume's free space right before and
  after (`freeBefore`, `freeAfter`, see [guarded-removal research](../20261127-160314-guarded-removal/research.md)).
  The statistics show, for deletions measured since 2026-12-04, how much more free space macOS
  reported right afterwards.
- **Rationale**: not recorded beyond the decision. The number is approximate: other programs
  write at the same time, and a snapshot can keep the space.
- **Alternatives considered**: not recorded.

## Stages kept apart

- **Decision**: Freed ("Deleted") = quarantined items that were purged (automatically after the
  retention, "Delete for good" in Quarantine, permanent mode) and tool commands (`command` events:
  the Docker build cache with what Docker reports, and `brew uninstall --cask` when an app is
  removed). Held = items in quarantine (manifest state `moved`); they still use their space. Moved
  to the Trash (`trash` events) is freed only when the user empties the Trash, which the app
  cannot see, so it is never added to Freed. Restored is never counted.
- **Rationale**: the stages are kept apart because only one of them is deleted for good.
- **Alternatives considered**: not recorded.

## Two sources, combined

- **Decision**: the manifests know every quarantined item with its list, rule, title, size and
  state, and they stay after a purge (the run folder is not removed). Held comes from them alone,
  so it matches the Quarantine page, unless a manifest missed its last write and the log already
  has the purge or restore (then the statistics show less held, and correctly so). The action log
  is append-only and also has what has no manifest: `trash` and `command` events (matched by
  name), and the purges and restores of runs whose manifest is gone.
- **Decision**: quarantined items are keyed by run ID and finding ID, so a `quarantine` followed by
  a `purge` of the same item counts once. Where the two disagree, the more advanced state wins
  (purged or restored over moved): both writes can fail on their own (a full disk), and neither
  state goes back. Trash and command events count once per log line.
- **Decision (2026-11-28, the day the feature was built)**: a log line never lifts a failed,
  pending or partly purged item back to held.
- **Decision**: a removed app counts under the category "Removed apps" and the Needs review list:
  the bundle by its `trash` or `command` event (finding ID `app:…`, no rule ID), its data folders
  like any quarantined item (rule ID `apps/remove-app`). Items moved aside on restore ("replaced on
  restore") are not counted; they are recorded with size 0 anyway.
- **Rationale**: both writes can fail on their own (a full disk); each source has what the other
  lacks (the manifests: list, rule, title, state; the log: Trash, commands, runs whose manifest is
  gone).
- **Alternatives considered**: not recorded.

## How freed space came back (2026-12-04)

- **Decision**: every purge records why, as `purgedBy` on the manifest item and on its `purge`
  log line: `retention` (its time in quarantine was up: the app at start, or `quarantine purge
  --expired`), `chosen` ("Delete for good" in Quarantine) or `permanent` (permanent mode, deleted
  right after the move). The manifest's value wins; the log line fills in when the manifest missed
  its last write. Tool commands count as `tool`; purges from before the field existed as
  `unknown` ("not recorded"). History shows the split under Deleted, `mac-cleaner stats` as
  "Deleted, by how", the JSON as `freedBy`.
- **Rationale**: History and `stats` show how the deleted space came back.
- **Alternatives considered**: not recorded.
- **Note** (from the code): items `repairVanished` records as purged carry no `purgedBy`, so they
  count as `unknown` unless the manifest already had one.

## Read the log whole; no rotation (measured 2026-12-04)

- **Decision**: the log is read whole, and that stays so. No rotation.
- **Rationale**: a log of 100,000 events (26 MB, decades of use at the observed rate of a few dozen
  lines a week) takes about 0.1 s for the statistics and under 20 ms for History's last 300 lines.
  The app and the command line both append to the log, and moving it aside while one of them
  writes would lose lines.
- **Alternatives considered**: rotation, rejected for the reason above.

## Months in local time

- **Decision**: "This month" and the chart go by the date the space was freed, in local time.
- **Rationale**: not recorded.
- **Alternatives considered**: not recorded.
