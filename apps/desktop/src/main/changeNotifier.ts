// Pushes the sidebar's numbers again after a change, and once more a moment later.
/** APFS can give back the blocks of a large delete a moment later, so the space is read once more. */
const REREAD_MS = 2000;

/**
 * Sends a fresh value (the disk space, or the space held in the Trash and quarantine) to the
 * window after something may have changed it: right away, and once more after `rereadMs`. A new change
 * restarts the second read, so a burst of changes ends with one late read.
 */
export function changeNotifier<T>(
  read: () => Promise<T | null>,
  send: (value: T) => void,
  rereadMs: number = REREAD_MS,
): { changed: () => void; dispose: () => void } {
  let timer: ReturnType<typeof setTimeout> | null = null;
  // Reads can finish out of order; only the newest one is sent.
  let latest = 0;
  const readAndSend = async (): Promise<void> => {
    const ticket = ++latest;
    const value = await read();
    if (value !== null && ticket === latest) {
      send(value);
    }
  };
  return {
    changed: () => {
      void readAndSend();
      if (timer !== null) {
        clearTimeout(timer);
      }
      timer = setTimeout(() => {
        timer = null;
        void readAndSend();
      }, rereadMs);
    },
    dispose: () => {
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
      latest += 1;
    },
  };
}
