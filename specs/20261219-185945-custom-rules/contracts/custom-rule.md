# Contract: a custom rule file

`packages/core/src/rules/custom/<name>.ts` exports one `CustomRule` (or a few, for a family), and
`packages/core/src/rules/custom/index.ts` lists it:

```ts
import type { CustomRule } from '../types.ts';
import { exampleCache } from './example-cache.ts';

export const CUSTOM_RULES: readonly CustomRule[] = [exampleCache];
```

Files the project ships once and never edits afterwards: `rules/custom/index.ts`,
`docs/custom-rules-evidence.md`, `docs/custom-rules.md` (generated). Everything else in
`rules/custom/` belongs to the user.

## The loader refuses a custom rule when

| Check | Reason shown |
|---|---|
| ID does not match `custom(/[a-z0-9]+(-[a-z0-9]+)*)+` | `its ID must start with custom/ and use only lower-case letters, digits, hyphens and slashes` |
| ID starts with `custom/refused-` | `IDs starting with custom/refused- are kept for refused rules` |
| ID repeats a global or another custom rule's | `its ID is already used by another rule` |
| `version` is not a whole number from 1 | `its version must be a whole number from 1` |
| `title`, `why` or `after` missing or empty | `it needs a title` / `a why text` / `an after text (shown with every finding)` |
| `list` is not `review` | `custom rules can only be Needs review` |
| `action.kind` is `command` | `custom rules cannot delete for good with a tool command` |
| `action.kind` is neither `quarantine` nor `report` | `its action must be quarantine or report` |
| `risk` missing or empty | `it needs a risk text (what the user accepts by removing it)` |
| no `sources` and no `reasoning` | `it needs a source or a reasoning text` |
| `evidence` not a section of `docs/custom-rules-evidence.md` | `its evidence must be a section of docs/custom-rules-evidence.md` |
| no `roots` or no `find` | `it needs roots and find` |

A refused rule offers nothing. The scan lists it under "could not check" as
`Refused custom rule <id>: <reasons>`, and `yarn check` fails until it is fixed.

## Tests every custom rule needs

Next to the rule, `rules/custom/<name>.test.ts`, with fake homes from `testing/fixture.ts`: it
finds the folder; nothing for a symbolic link; nothing (or blocked) while the owner runs and when
that cannot be told; nothing for a folder without the markers; and, where it sits next to secrets,
the secret is never in the report.
