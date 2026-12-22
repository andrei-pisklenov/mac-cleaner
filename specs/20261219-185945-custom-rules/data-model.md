# Data model: Custom rules

## CustomRule (`rules/types.ts`)

A `Rule` without `origin`, with `list: 'review'`. Written by the user (or their agent) in
`rules/custom/<name>.ts` and listed in `CUSTOM_RULES` in `rules/custom/index.ts`.

| Field | Rule |
|---|---|
| `id` | `custom/<lowercase letters, digits, hyphens, slashes>`; unique among all rules |
| `list` | `'review'` only |
| `action` | `quarantine` or `report`; never `command` |
| `risk` | required, non-empty |
| `sources` / `reasoning` | at least one source, or a reasoning text |
| `evidence` | `docs/custom-rules-evidence.md#<anchor of its section>` |
| everything else | as any `Rule` (roots, claims, find, why, after, version) |

## Rule.origin

`origin?: 'custom'`, set only by the loader. Global rules have none.

## Loaded custom rules

`loadCustomRules(defs, takenIds)` returns `{ rules, refused }`: `rules` holds the valid rules with
`origin: 'custom'` and a stand-in per refused one (`custom/refused-<n>`, finds nothing, reports
"not checked" with the reasons); `refused` lists `{ position, id, reasons[] }` (position counted
from 1) for tests and docs.

## Finding.origin

`origin?: 'custom'` copied from the rule. Present only on custom findings. Journals and statistics
record the rule ID, whose `custom/` prefix tells custom items apart there.

## Report additions

- App `ScanReportView.customRuleCount`: number of custom rules (stand-ins included), always present
  (0 without custom rules; the window shows nothing for it). CLI full report `customRules` and
  summary `customRules`: the same number, only when > 0.
- `FindingView.custom: boolean`.
- Summary `totals.review.custom: { items, bytes }`, only when > 0.

## Overlap note

`ScanProblem` in `nothingFound`: `{ ruleId: <custom id>, message: "Left to <global id>: <~ path>" }`.
