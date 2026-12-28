# Data Model: Cleanup commands for Docker and Ollama

Nothing is stored. All fields are optional or additive, so other rules are not touched.

## CleanupOption (core)

| Field | When | Meaning |
|---|---|---|
| `id` | always | Stable and unique within the item, such as `volumes/one` or `models/one/<name>` |
| `template` | always | The declared option it comes from (`models/one`); equal to `id` for fixed ones |
| `group` | always | Heading: Containers, Images, Volumes, Everything unused except volumes, Models |
| `title` | always | What the option is, such as "One volume" |
| `command` | always | The exact text shown and copied |
| `replace` | placeholders only | The word the user replaces, such as `VOLUME_NAME` |
| `effect` | always | `deletes` or `lists` |
| `shows` | `lists` | What the listing shows |
| `deletes`, `stays`, `getBack` | `deletes` | The three texts of FR-003 |
| `asksFirst` | `deletes` | Whether the tool asks before it deletes |
| `warning` | optional | A strong warning, such as for all unused volumes |
| `frees` | models only | Bytes, or `null` when unknown |

## Where it is

| Type | Field | Meaning |
|---|---|---|
| `Rule` | `cleanup?` | Every option the rule can give; names are placeholders. For the rules document and the check |
| `Candidate`, `Finding` | `cleanup?` | The options that apply now, narrowest first |
| `Candidate`, `Finding` | `cleanupNote?` | A step before them ("Open Docker Desktop first"), or why there are none |
| `FindingView` | `cleanup`, `cleanupNote` | The same for the window: an empty list and `null` when absent |

## Rules

- The `template` of each option of a candidate MUST be the `id` of one of its rule's options, with the
  same `effect`; otherwise the scanner reports an error and leaves the options out, not the finding.
- IDs within one finding are unique.
- A rule has `cleanup` or `action.command`, never both. A custom rule has no `cleanup`.
- `cleanup` never affects what can be ticked, totals, the removal guard or a finding's ID.

## OllamaModel (the reader's result)

| Field | Meaning |
|---|---|
| `name` | As Ollama shows it, with its version; `null` when it may not go into a command |
| `frees` | Allocated bytes of the files only this model names; `null` when unknown |

The same name in both index folders is one model whose files are those of both.

## State of the Docker disk item

| Docker | Options | Note |
|---|---|---|
| Docker Desktop answers | All | none |
| Docker Desktop's engine, closed | All | Open Docker Desktop first |
| Another engine or machine | None | Which of the two, without naming the machine |
| Command missing, or context unknown | None | Why |
