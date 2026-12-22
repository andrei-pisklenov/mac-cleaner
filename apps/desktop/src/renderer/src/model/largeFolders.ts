// The order of the Large folders rows.
import type { LargeFolderEntryView } from '../../../shared/api.ts';
import { sortRows } from './dates.ts';
import type { Dated, Sort } from './dates.ts';

/** Subfolders in the chosen order; folders that were not measured (protected, synced) stay last. */
export function orderedFolders(children: readonly LargeFolderEntryView[], sort: Sort): LargeFolderEntryView[] {
  const measured = (entry: LargeFolderEntryView): boolean => entry.access !== 'closed' && entry.access !== 'synced';
  const dated = (entry: LargeFolderEntryView): Dated => ({
    bytes: entry.bytes,
    title: entry.name,
    created: entry.created,
    updated: entry.newestChange,
  });
  return [
    ...sortRows(children.filter(measured), sort, dated),
    ...children.filter((entry) => !measured(entry)),
  ];
}
