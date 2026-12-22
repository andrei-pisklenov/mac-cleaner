/**
 * Runs async tasks with at most `limit` of them at the same time, in the order they came.
 *
 * The waiting list is read from a moving head, never with `shift()`: a walk of the home folder
 * queues tens of thousands of calls at once, and shifting a long array copies all of it each time
 * (89,000 lstat calls took 2.5 s instead of 0.45 s).
 */
export function createLimiter(limit: number): <T>(task: () => Promise<T>) => Promise<T> {
  if (!Number.isInteger(limit) || limit < 1) {
    throw new RangeError(`Invalid concurrency limit: ${limit}`);
  }
  let active = 0;
  let waiting: ((() => void) | undefined)[] = [];
  let head = 0;
  const release = (): void => {
    active -= 1;
    if (head < waiting.length) {
      const next = waiting[head];
      waiting[head] = undefined;
      head += 1;
      if (head >= 1024 && head * 2 >= waiting.length) {
        waiting = waiting.slice(head);
        head = 0;
      }
      active += 1;
      next?.();
    }
  };
  return async <T>(task: () => Promise<T>): Promise<T> => {
    if (active >= limit) {
      await new Promise<void>((resolve) => {
        waiting.push(resolve);
      });
    } else {
      active += 1;
    }
    try {
      return await task();
    } finally {
      release();
    }
  };
}
