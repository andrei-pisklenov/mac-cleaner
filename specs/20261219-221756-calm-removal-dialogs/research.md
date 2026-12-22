# Research: Calmer removal confirmation dialogs

## 1. What groups items

- **Decision**: an entry's main warning is the first text `attribute()` returns that applies to
  every member (for a single finding: its first warning). Entries with the same main warning text
  form a group; an entry with no warnings is a group of its own with no warning text.
- **Rationale**: the scanner puts the rule's risk first (`packages/core/src/scanner.ts`, warnings
  are `[rule.risk, ...item warnings]`), so items of one rule share it. Grouping by text, not by
  `ruleId`, also merges two rules that share a risk text, and never groups items whose first text
  differs (a rule without a risk whose first item warning differs per item).
- **Alternatives considered**: grouping by `ruleId` (a rule without a risk would group items whose
  visible first warnings differ, so the group header would not be the warning each tick covers);
  grouping by any shared warning (an item could belong to two groups).

## 2. Shortening a warning line

- **Decision**: the short line removes every parenthesised part (` (…)`) and the attribution that
  `attributedText` adds; when that changes the text, the full text is listed in the opened part.
  The main warning of a group is never shortened.
- **Rationale**: the long parts of item warnings are lists in parentheses (`shortList` in the
  node_modules rule: package names, registries, local folders) and the folders a warning applies
  to; the sentence around them carries the risk.
- **Alternatives considered**: CSS line clamp (cuts the risk mid-sentence); a tooltip (not
  keyboard reachable, forbidden by FR-003).

## 3. Expand and collapse

- **Decision**: native `<details>`/`<summary>` per item row, closed by default; the tick sits
  beside the `<details>`, not in its summary, so ticking never opens the row and no interactive
  control is nested in the summary.
- **Rationale**: keyboard and screen reader support for free; `Modal.tsx` already counts
  `summary` as focusable; `HistoryPage` uses the same element.
- **Alternatives considered**: a button with `aria-expanded` like the Quarantine run toggle
  (more code for the same result).

## 4. Accessible names

- **Decision**: item tick "I understand: <item title>", group tick "Select every item under this
  warning (<n>)" plus the group's position, "Tick all" keeps "Select every warning below".
  (Changes with [tick-all-label-in-name](../20261220-211714-tick-all-label-in-name/spec.md): the
  group tick is "All <n> under this warning: <short warning>" and "Tick all" is named by its
  visible text, so voice control users can say what they see.)
- **Rationale**: several ticks in one dialog need distinct names (FR-005); the item title is the
  natural name.
