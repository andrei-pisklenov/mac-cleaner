# Data model: Created and updated dates, sortable lists

## Core

| Entity | New field | Meaning |
|---|---|---|
| `Measurement` (measure/measure.ts) | `createdMs: number` | Birth time of the measured root, ms since the epoch; 0 when unknown |
| `Finding` (scanner.ts) | `created?: string`, `createdMs?: number` | ISO and exact birth time of the item; absent when unknown or not a path. Updated stays `newestChange` / `newestChangeMs` |
| `FolderNode` (measure/tree.ts) | `createdMs: number` | Birth time of the folder itself; 0 when unknown or when the folder is not entered |
| `AppPart` (apps/inventory.ts) | `created: string \| null` | Birth time of the data folder |

## Window (shared/api/)

| View | New field |
|---|---|
| `FindingView` | `created: string \| null` (Updated stays `newestChange`) |
| `AppPartView` | `created: string \| null` |
| `LargeFolderEntryView` | `created: string \| null` |
| `SettingsView` | `dateForm: 'relative' \| 'absolute'` |

## Window state (renderer)

- **Sort**: `{ key: 'size' | 'created' | 'updated'; descending: boolean }`; one per list (`safe`,
  `review`, `system`, `large`), default `{ key: 'size', descending: true }`.
- **Entry dates**: an `Entry` (row) gets `created` (oldest known of its members) and `updated`
  (newest known), each ISO or `null`.

## Validation

- A time that is not a finite number above 0 is unknown.
- `dateForm` other than the two values falls back to `relative`.
