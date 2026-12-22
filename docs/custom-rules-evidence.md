# Evidence for custom rules

Custom rules are rules written for one Mac, in `packages/core/src/rules/custom/`, usually with the
`add-cleanup-rules` skill. They are always in Needs review and show as Custom; the project did not
review them (constitution, principle II). The list of custom rules is generated into
[custom-rules.md](custom-rules.md); the project's own rules are in [rules.md](rules.md) and
[rules-evidence.md](rules-evidence.md).

The Mac Cleaner project ships this file once and never edits it again, so your sections survive
`git pull`. Add one section per custom rule below, in the same shape as the sections of
`rules-evidence.md`, and set the rule's `evidence` to `docs/custom-rules-evidence.md#<anchor>`
(the anchor is the heading in lower case, punctuation removed, spaces as hyphens):

```markdown
### Example tool cache `~/.example/cache`
- **Verdict:** Review (custom, written on <date>)
- **Rule in the app:** `custom/example-cache`
- **Evidence:** [Example docs | Example](https://example.com/docs/cache) (official) says the cache
  is downloaded again when needed.
- **After deletion:** The tool downloads what it needs on its next run.
- **Notes:** What sits next to it (tokens, settings) and how the rule leaves it out.
```

To offer a custom rule to the project, see "From custom to global" in
[adding-rules.md](adding-rules.md).

## Rules
