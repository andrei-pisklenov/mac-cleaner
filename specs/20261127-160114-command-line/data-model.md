# Data Model: Command line

The field lists of every JSON document (summary, plan, removal, refusal, error, quarantine,
restore, purge, stats, exclusions, scan) are in [docs/cli.md](../../docs/cli.md), which is the
contract; they are not repeated here. This file describes the one record the CLI keeps itself, how
it is checked and how it changes state. Quarantine runs, manifests and the action log belong to
[guarded removal](../20261127-160314-guarded-removal/spec.md); the exclusions file to
[exclusions](../20261204-164216-exclusions/spec.md).

## Removal plan record

Where: `~/Library/Application Support/MacCleaner/cli-plans/<code>.json`. The folder is created with
mode 0700 and lies in the deny-listed `MacCleaner` folder, so no rule can offer it. The file is
mode 0600 and holds the `mac-cleaner.plan` document of `docs/cli.md` without `problems`
(`PlanV1` in `apps/cli/src/plan.ts`).

What it holds: IDs, sizes, rule IDs and versions, and display text (titles and `~` paths). It never
holds an absolute path, and `remove` never reads a path from it.

### Validation when read (`isPlan`, `PlanStore.load`)

- `schema` is `mac-cleaner.plan`, `schemaVersion` is 1, `code` is a string equal to the requested
  code, `mode` is `quarantine` or `permanent`, `createdAt`, `expiresAt` and `scannedAt` are
  strings, `rulesVersion` is a number and `usedAt` is a string or null.
- Both thresholds are whole numbers within the Settings' limits (`validThresholds`).
- `items` is a list whose entries have a string `id`, `title` and `ruleId`, a string or null
  `path`, a number `bytes` and a number `ruleVersion`.
- No file for the code reads as "no plan with this code". A file that cannot be read, is not
  valid JSON or fails any check above is refused as damaged ("the plan file … cannot be read";
  amended 2026-12-19, before it read as "no plan with this code" too).

### Checks before use (`planRefusal`, then `checkPlanAgainstScan`)

1. The code computed from the file equals its `code` (else "changed after it was made").
2. `usedAt` is null.
3. `createdAt` parses and is not in the future.
4. At most 15 minutes passed since `createdAt`.
5. `rulesVersion` equals the current rules version.
6. A fresh scan of the plan's rules, with the plan's thresholds, finds every item that was not
   hidden since, as a Safe, quarantine-kind finding of a project (not custom) rule of the same rule
   version; `remove` scans only those of the plan's rules (else the whole plan is refused).
7. Per item: waiting now, or a size change beyond max(10 %, 10 MB), skips that item.
8. Checks 1–5 run again right before the claim, so a plan that expired during the fresh scan is
   refused and stays unused (amended 2026-12-19, for SC-002; before, the age was checked only
   when `remove` started).

### States

```text
(none) --plan --safe, items > 0--> stored (usedAt null)
stored --remove: checks 1-6 and 8 pass, claim created--> used (usedAt set)
stored --15 minutes pass--> expired (refused; the file stays)
stored --file edited--> unusable (code mismatch; the file stays)
```

`plan --safe` with no ready item stores nothing and prints `code: null`. Used and expired plans stay
in the folder, marked: the CLI may not delete files.

## Plan claim

Where: `cli-plans/<code>.used`, created with the exclusive flag (`wx`) and mode 0600, holding the
time of the claim. Created after checks 1–6 and 8 pass and before anything moves. If it exists, the
removal is refused as "already used", whatever the plan file says. It is never removed.

## Confirmation code

Eight characters of Crockford's base32 (`0-9`, `A-Z` without I, L, O, U) in two groups of four,
`XXXX-XXXX`. Input is accepted in any case, with or without the dash or spaces; I and L read as 1,
O as 0 (`normalizeCode`). Anything that does not reduce to eight such characters is refused before
any file is read, so a code can never name a file outside the folder.

## Inputs and outputs that are not stored

- **Summary** (`SummaryV1`, `summary.ts`): built per run from the scan, the app list, the hidden
  totals and the thresholds; Needs review and System totals count a group once (`items`) and every
  path (`paths`).
- **Removal result** (`RemovalOutcome`, `removal-port.ts`): `runId`, optional `aborted`, `moved`,
  `deleted`, `skipped`; the CLI adds the skips of hidden items and of the plan check in front of
  the module's own skips.
- **Thresholds** (`thresholds.ts`): `staleProjectDays` (default 180, 30–730) and
  `staleWorktreeDays` (default 14, 7–365).
