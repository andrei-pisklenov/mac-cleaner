# Data Model: Docker's space, explained

| Where | Field | Meaning |
|---|---|---|
| `Candidate`, `Finding` | `countedElsewhere?: true` | The size is part of something else the scan shows; sums skip it. |
| `FindingView` | `countedElsewhere: boolean` | The same for the window. |
| `AppPart` | `holds?: string` | What the folder holds that may exist nowhere else. |
| `AppPartView` | `holds: string \| null` | The same for the window; not null means unticked at first. |

Both reach `scan --json` as optional fields. Nothing is stored.
