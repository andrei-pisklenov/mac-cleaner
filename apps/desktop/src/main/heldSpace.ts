// Space that is used now and comes back later, for the sidebar lines under "Your disk": what the
// Trash holds (back when the user empties it in Finder) and what quarantine holds (back when it is
// deleted for good). Read only: nothing here moves, deletes or empties anything.
import { listTrash, sizeTrash } from '@mac-cleaner/core';
import type { TrashListing } from '@mac-cleaner/core';

import type { HeldSpace } from '../shared/api.ts';

type TrashView = HeldSpace['trash'];

interface TrashMeterDeps {
  list: (home: string) => Promise<TrashListing>;
  size: typeof sizeTrash;
}

const EMPTY: NonNullable<TrashView> = { items: 0, bytes: 0, partial: false };

/**
 * Measures `~/.Trash` and keeps the result while the Trash's top level stays the same (its items
 * and the folder's date), so the window coming back does not walk a big Trash again. Reads that
 * arrive during a measurement of the same Trash wait for it; a changed Trash cancels it.
 */
export function trashMeter(home: string, deps: TrashMeterDeps = { list: listTrash, size: sizeTrash }): {
  read: () => Promise<TrashView>;
  dispose: () => void;
} {
  let cached: { signature: string; value: NonNullable<TrashView> } | null = null;
  let running: { signature: string; promise: Promise<NonNullable<TrashView>>; abort: AbortController } | null = null;
  let disposed = false;

  const read = async (): Promise<TrashView> => {
    if (disposed) {
      return null;
    }
    const listing = await deps.list(home);
    if (listing.status === 'unreadable') {
      return null;
    }
    if (listing.status === 'missing' || listing.names.length === 0) {
      return EMPTY;
    }
    if (cached?.signature === listing.signature) {
      return cached.value;
    }
    if (running?.signature === listing.signature) {
      return running.promise;
    }
    running?.abort.abort();
    const abort = new AbortController();
    const { signature } = listing;
    const promise = deps.size(listing, abort.signal).then(({ bytes, unreadable }) => {
      const value = { items: listing.names.length, bytes, partial: unreadable > 0 };
      if (!abort.signal.aborted) {
        cached = { signature, value };
      }
      return value;
    }).finally(() => {
      if (running?.abort === abort) {
        running = null;
      }
    });
    running = { signature, promise, abort };
    return promise;
  };

  return {
    read,
    dispose: () => {
      disposed = true;
      running?.abort.abort();
      running = null;
    },
  };
}

/** How long a reading waits for the Trash before it goes out with the last known Trash value. */
const TRASH_WAIT_MS = 300;

/**
 * Reads the held space. The quarantine bytes are cheap and always fresh; the Trash may need a long
 * walk, so a reading waits for it only `waitMs` and otherwise goes out with the last known Trash
 * value (null before the first measurement: the line stays hidden). When that measurement ends,
 * `onLate` asks for a new reading, which finds it cached. A failed Trash measurement keeps the last
 * value; a failed quarantine read gives null, so the window keeps what it has.
 */
export function heldSpaceReader(
  trash: () => Promise<TrashView>,
  quarantineBytes: () => Promise<number>,
  onLate: () => void,
  waitMs: number = TRASH_WAIT_MS,
): () => Promise<HeldSpace | null> {
  let lastTrash: TrashView = null;
  return async () => {
    // Set from the measurement's callbacks, which run after this reading may have gone out.
    const state = { done: false, late: false };
    const trashNow = trash().then((value) => {
      lastTrash = value;
      state.done = true;
      if (state.late) {
        onLate();
      }
    }, () => {
      state.done = true;
    });
    let timer: ReturnType<typeof setTimeout> | undefined;
    const waited = new Promise<void>((resolve) => {
      timer = setTimeout(resolve, waitMs);
    });
    try {
      const [quarantine] = await Promise.all([quarantineBytes(), Promise.race([trashNow, waited])]);
      state.late = !state.done;
      return { trash: lastTrash, quarantineBytes: quarantine };
    } catch {
      state.late = !state.done;
      return null;
    } finally {
      clearTimeout(timer);
    }
  };
}
