// What the result screens of removal, Undo, restore and purge say, and what the lists keep from
// them. Pure, so the dialogs, the Quarantine page and their tests say the same.
import type { RemovalMode, RemovalResultView } from '../../../shared/api.ts';
import { plural } from './format.ts';

/** What a row says after a removal left its item in the list, until the next scan. */
export interface StayNote {
  text: string;
  /**
   * The removal started on it and stopped (partly deleted, a tool that stopped halfway): part of
   * it may be gone, unlike a skipped item, which a re-check left untouched.
   */
  failed: boolean;
}

/** What the row and the result say first about a failed item, before its reason. */
export const FAILED_NOTE = 'Did not finish, part of it may be gone; scan again';

/** A group's note: a member that did not finish comes first, since part of it may be gone. */
export function groupNote(notes: readonly (StayNote | undefined)[]): StayNote | null {
  return notes.find((n) => n?.failed === true) ?? notes.find((n) => n !== undefined) ?? null;
}

/**
 * The notes after one more removal: a "did not finish" note stays until the next scan, even when a
 * retry skips the item untouched, since the earlier attempt may already have taken part of it.
 */
export function mergeNotes(
  current: ReadonlyMap<string, StayNote>,
  added: ReadonlyMap<string, StayNote>,
): Map<string, StayNote> {
  const merged = new Map(current);
  for (const [id, note] of added) {
    if (note.failed || merged.get(id)?.failed !== true) {
      merged.set(id, note);
    }
  }
  return merged;
}

/**
 * The note for each item that did not leave its place, by finding ID: a skipped item says why
 * the re-check left it alone; a failed one says that part of it may be gone and to scan again.
 */
export function stayNotes(result: RemovalResultView): Map<string, StayNote> {
  const notes = new Map<string, StayNote>();
  for (const i of result.items) {
    if (i.status === 'skipped') {
      notes.set(i.findingId, { text: `Skipped: ${i.reason ?? 'Not removed'}`, failed: false });
    } else if (i.status === 'failed') {
      notes.set(i.findingId, { text: i.reason === null ? FAILED_NOTE : `${FAILED_NOTE} · ${i.reason}`, failed: true });
    }
  }
  return notes;
}

/** What each button did, as the result screen says it. */
const MODE_DONE: Record<RemovalMode, string> = {
  quarantine: 'moved to quarantine',
  trash: 'moved to the Trash',
  permanent: 'deleted',
};

/** What the result screen's heading says the button did; "Nothing was …" when every item stayed. */
export function resultHeading(
  result: RemovalResultView,
  mode: RemovalMode,
  command: boolean,
  rows: number,
  folders: string,
): string {
  if (result.aborted !== null) {
    return 'Nothing was removed';
  }
  const done = result.items.filter((i) => i.status === 'moved' || i.status === 'trashed' || i.status === 'deleted');
  if (done.length === 0) {
    // A failed item may have left its place in part (partly deleted, a tool that stopped halfway),
    // so only skipped items let the heading say that nothing happened.
    if (result.items.some((i) => i.status === 'failed')) {
      return 'The removal did not finish';
    }
    // Named after the button pressed: a skipped Move to Trash must not read "0 items deleted".
    return command ? 'Nothing was deleted' : `Nothing was ${MODE_DONE[mode]}`;
  }
  const verb = done.some((i) => i.status === 'moved')
    ? MODE_DONE.quarantine
    : done.some((i) => i.status === 'trashed') ? MODE_DONE.trash : MODE_DONE.permanent;
  return `${plural(rows, 'item', 'items')}${folders} ${verb}`;
}

/**
 * "1 item (2 folders and files)": `rows` counted as the lists count them (one project's folders are
 * one item) and `raw` folders and files as the main process counts them. Only when `exact` (nothing
 * was skipped, so every row went whole) do the two match up; otherwise only `raw`, as items.
 */
export function countedText(rows: number, raw: number, exact: boolean): string {
  return exact && rows !== raw
    ? `${plural(rows, 'item', 'items')} (${plural(raw, 'folder or file', 'folders and files')})`
    : plural(raw, 'item', 'items');
}

/**
 * The heading after Delete for good in Quarantine. `rows` is what the confirmation counted,
 * `purged` the folders and files deleted, `skipped` the messages of what stayed. A skipped item may
 * be partly deleted (or the app could not finish), so with nothing purged it says that the
 * deletion did not finish, never that nothing happened.
 */
export function purgeHeading(rows: number, purged: number, skipped: number): string {
  if (purged === 0) {
    return skipped > 0 ? 'The deletion did not finish' : 'Nothing was deleted';
  }
  return `${countedText(rows, purged, skipped === 0)} deleted for good`;
}
