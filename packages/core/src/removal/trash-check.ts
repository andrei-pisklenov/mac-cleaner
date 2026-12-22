// The checks around Finder's move to the Trash (specs/20261221-121628-checked-moves/ FR-009,
// FR-010). Finder takes a path and looks it up itself, so its move cannot be tied to the folders
// the app checked: a folder swapped for a link in the instant between the check and Finder's
// lookup sends another object to the Trash. The Trash keeps it, with Put Back, and nothing is
// deleted. What can be pinned is pinned: a check with no other work before Finder's call, and an
// after-check that reports a move of something else as failed, never as skipped or trashed.
import { lstatSync, realpathSync } from 'node:fs';
import { lstat, readdir } from 'node:fs/promises';
import path from 'node:path';

import { realPathOrNull } from '../realpath.ts';
import { CHANGED, errorText, stillInPlace } from './quarantine.ts';

export const TRASH_OTHER = 'Finder reported it moved, but something else may have been moved to the Trash; '
  + 'check the Trash and use Put Back on anything you did not choose';

/**
 * Right before Finder's move, synchronously so nothing else runs before the call: every folder
 * above the item is a plain folder at its own path, and the item is the checked object, not a
 * link. Null when it may go, otherwise why it stays (nothing has moved).
 */
export function readyForTrash(real: string, checked: { device: number; inode: number }): string | null {
  try {
    if (realpathSync.native(path.dirname(real)) !== path.dirname(real)) {
      return 'A folder on the way is now a link';
    }
    const now = lstatSync(real);
    if (now.isSymbolicLink() || now.dev !== checked.device || now.ino !== checked.inode) {
      return CHANGED;
    }
  } catch (error: unknown) {
    return errorText(error);
  }
  return null;
}

/**
 * After Finder reported success: true when the checked object left its place for the Trash. The
 * object must be gone from its place and its folder still a plain folder at its own path; when the
 * item is on the home folder's volume and `~/.Trash` can be read, the Trash must hold the checked
 * object at its top level (Finder may rename it on a name clash, but keeps the object).
 */
export async function trashedAsChecked(
  home: string,
  real: string,
  checked: { device: number; inode: number },
): Promise<boolean> {
  if (await stillInPlace(real, checked)) {
    return false;
  }
  const folder = path.dirname(real);
  if (await realPathOrNull(folder) !== folder) {
    return false;
  }
  const homeStats = await lstat(home).catch(() => null);
  if (homeStats?.dev !== checked.device) {
    // Another volume keeps its own Trash; there the checks above are all there is.
    return true;
  }
  const trash = path.join(home, '.Trash');
  let names: string[];
  try {
    names = await readdir(trash);
  } catch {
    // The Trash cannot be read (no Full Disk Access): the checks above are all there is.
    return true;
  }
  // The names that keep the start first (Finder renames "x.app" to "x 2.app" on a clash), then the rest.
  const stem = path.parse(path.basename(real)).name;
  const likely = names.filter((n) => n.startsWith(stem));
  for (const name of [...likely, ...names.filter((n) => !n.startsWith(stem))]) {
    const stats = await lstat(path.join(trash, name)).catch(() => null);
    if (stats !== null && !stats.isSymbolicLink() && stats.dev === checked.device && stats.ino === checked.inode) {
      return true;
    }
  }
  return false;
}
