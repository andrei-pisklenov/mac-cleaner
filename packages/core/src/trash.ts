// The Trash's top level and its size, without changing anything: shared by the Trash rule
// (rules/safe/trash.ts) and the app's sidebar line (apps/desktop/src/main/heldSpace.ts).
import { readdir, stat } from 'node:fs/promises';
import path from 'node:path';

import { measure } from './measure/measure.ts';

/** Finder keeps its view settings here even in an empty Trash. */
const IGNORED = new Set(['.DS_Store', '.localized']);

/** What `~/.Trash` holds at its top level, without measuring anything. */
export type TrashListing =
  | { status: 'missing' }
  | { status: 'unreadable' }
  | {
    status: 'listed';
    folder: string;
    /** Top-level items, without Finder's own files; sorted. */
    names: string[];
    /**
     * Changes when an item is added, removed or renamed in the Trash, so a measurement can be
     * reused while it stays the same.
     */
    signature: string;
  };

/** Lists `~/.Trash`. Reading it needs Full Disk Access; without it the Trash is `unreadable`. */
export async function listTrash(home: string): Promise<TrashListing> {
  const folder = path.join(home, '.Trash');
  try {
    const names = (await readdir(folder)).filter((name) => !IGNORED.has(name)).sort();
    const { mtimeMs } = await stat(folder);
    return { status: 'listed', folder, names, signature: `${String(mtimeMs)}\0${names.join('\0')}` };
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'ENOENT' ? { status: 'missing' } : { status: 'unreadable' };
  }
}

/** Allocated bytes of the listed items; `unreadable` counts entries that could not be read. */
export async function sizeTrash(
  listing: Extract<TrashListing, { status: 'listed' }>,
  signal?: AbortSignal,
): Promise<{ bytes: number; unreadable: number }> {
  let bytes = 0;
  let unreadable = 0;
  for (const name of listing.names) {
    try {
      const size = await measure(path.join(listing.folder, name), signal ? { signal } : {});
      bytes += size.bytes;
      unreadable += size.unreadable;
    } catch (error) {
      if (signal?.aborted === true) {
        throw error;
      }
      unreadable += 1;
    }
  }
  return { bytes, unreadable };
}
