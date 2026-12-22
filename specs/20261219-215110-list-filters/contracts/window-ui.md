# Contract: the filter bar in the window

No window API change and no new IPC channel. The filter bar shows in Safe to remove and Needs
review once a scan found at least one item in that list; never in System.

## Controls

| Element | `data-testid` | Notes |
|---|---|---|
| Age picker (`<select>`, label "Not updated for") | `filter-age` | Options: Any, 1 month, 2 months, 3 months, 6 months, 1 year, Own… (values `any`, `30`, `60`, `90`, `180`, `365`, `own`) |
| Own days (`<input type="number">`, "days") | `filter-age-days` | Shown while the age picker is on Own…; min 0, step 1 |
| Size picker (`<select>`, label "At least") | `filter-size` | Options: Any, 100 MB, 500 MB, 1 GB, 5 GB, Own… (values `any`, `100000000`, `500000000`, `1000000000`, `5000000000`, `own`) |
| Own size (`<input type="number">`) | `filter-size-value` | Shown while the size picker is on Own…; min 0, decimals allowed |
| Own size unit (`<select>`) | `filter-size-unit` | MB, GB |
| "Filter shows N of M items" line | `filter-note` | Only while the filter hides at least one row; M counts the list's rows, N the shown ones. When N is 0 it reads "No item matches the filter (M hidden)" and carries `data-empty="true"`, in place of the rows |
| Clear (button in the line) | `filter-clear` | Sets both pickers to Any |

## Behaviour

- A preset or a size unit applies at once; there is no Apply button. An own number applies on
  Enter or when its field loses focus (blur), not while it is typed.
- An own value that is not a number ≥ 0 (for days: a whole number) leaves the last valid value
  in force, and the field shows that value again; 0 is Any.
- The pickers show the list's own filter; each list keeps its own while the app runs.
- Large folders' "In <list>: <item>" link clears that list's filter when the filter hides the item.
- `select-all`, the section lines, the footer and the `remove-<list>-<mode>` buttons count and
  take shown rows only.
