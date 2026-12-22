import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { DiskSpace } from '../shared/api.ts';
import { changeNotifier } from './changeNotifier.ts';

describe('changeNotifier', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  const space = (freeBytes: number): DiskSpace => ({ freeBytes, totalBytes: 1000 });

  it('sends right away and once more after the delay', async () => {
    let free = 100;
    const sent: number[] = [];
    const notifier = changeNotifier(() => Promise.resolve(space(free)), (d) => sent.push(d.freeBytes), 2000);
    notifier.changed();
    await vi.advanceTimersByTimeAsync(0);
    expect(sent).toEqual([100]);
    // APFS gave the blocks back a moment later.
    free = 400;
    await vi.advanceTimersByTimeAsync(2000);
    expect(sent).toEqual([100, 400]);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(sent).toEqual([100, 400]);
  });

  it('ends a burst of changes with one late read', async () => {
    const read = vi.fn(() => Promise.resolve(space(1)));
    const notifier = changeNotifier(read, () => undefined, 2000);
    notifier.changed();
    await vi.advanceTimersByTimeAsync(1500);
    notifier.changed();
    await vi.advanceTimersByTimeAsync(1500);
    notifier.changed();
    await vi.advanceTimersByTimeAsync(5000);
    // Three reads right away, one late read for the whole burst.
    expect(read).toHaveBeenCalledTimes(4);
  });

  it('never sends an older read after a newer one', async () => {
    const resolvers: ((d: DiskSpace) => void)[] = [];
    const sent: number[] = [];
    const notifier = changeNotifier(
      () => new Promise<DiskSpace>((resolve) => { resolvers.push(resolve); }),
      (d) => sent.push(d.freeBytes),
      2000,
    );
    notifier.changed();
    notifier.changed();
    resolvers[1]?.(space(200));
    await vi.advanceTimersByTimeAsync(0);
    resolvers[0]?.(space(100));
    await vi.advanceTimersByTimeAsync(0);
    expect(sent).toEqual([200]);
  });

  it('sends nothing when the disk cannot be read', async () => {
    const send = vi.fn();
    const notifier = changeNotifier(() => Promise.resolve(null), send, 2000);
    notifier.changed();
    await vi.advanceTimersByTimeAsync(3000);
    expect(send).not.toHaveBeenCalled();
  });

  it('stops the late read and drops reads in flight when disposed', async () => {
    let resolveFirst: ((d: DiskSpace) => void) | undefined;
    const read = vi.fn(() => new Promise<DiskSpace>((resolve) => {
      resolveFirst = resolve;
    }));
    const send = vi.fn();
    const notifier = changeNotifier(read, send, 2000);
    notifier.changed();
    notifier.dispose();
    resolveFirst?.(space(5));
    await vi.advanceTimersByTimeAsync(3000);
    expect(read).toHaveBeenCalledTimes(1);
    expect(send).not.toHaveBeenCalled();
  });
});
