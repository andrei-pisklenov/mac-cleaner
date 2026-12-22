import { chmod, mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { listTrash, sizeTrash } from '@mac-cleaner/core';
import type { TrashListing } from '@mac-cleaner/core';
import { makeTempDir } from '@mac-cleaner/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { heldSpaceReader, trashMeter } from './heldSpace.ts';

let home: string;

beforeEach(async () => {
  home = await makeTempDir('mac-cleaner-held-');
});

afterEach(async () => {
  // A locked Trash is opened again (makeTempDir deletes the folders after the last test).
  await chmod(path.join(home, '.Trash'), 0o755).catch(() => undefined);
});

async function trashFile(name: string, bytes: number): Promise<void> {
  await mkdir(path.join(home, '.Trash'), { recursive: true });
  await writeFile(path.join(home, '.Trash', name), Buffer.alloc(bytes, 1));
}

describe('trashMeter', () => {
  it('gives 0 items for a missing or empty Trash, and null when it cannot be read', async () => {
    const meter = trashMeter(home);
    expect(await meter.read()).toEqual({ items: 0, bytes: 0, partial: false });
    await mkdir(path.join(home, '.Trash'));
    await writeFile(path.join(home, '.Trash', '.DS_Store'), 'x');
    expect(await meter.read()).toEqual({ items: 0, bytes: 0, partial: false });
    await trashFile('a.bin', 10);
    await chmod(path.join(home, '.Trash'), 0o000);
    expect(await meter.read()).toBeNull();
  });

  it('measures the Trash, and measures it again only when it changed', async () => {
    await trashFile('a.bin', 50_000);
    const size = vi.fn(sizeTrash);
    const meter = trashMeter(home, { list: listTrash, size });
    const first = await meter.read();
    expect(first?.items).toBe(1);
    expect(first?.bytes).toBeGreaterThanOrEqual(50_000);
    expect(await meter.read()).toEqual(first);
    expect(size).toHaveBeenCalledTimes(1);
    await trashFile('b.bin', 50_000);
    const second = await meter.read();
    expect(second?.items).toBe(2);
    expect(second?.bytes).toBeGreaterThan(first?.bytes ?? 0);
    expect(size).toHaveBeenCalledTimes(2);
  });

  it('lets reads during a measurement of the same Trash wait for it', async () => {
    await trashFile('a.bin', 10);
    let finish: (value: { bytes: number; unreadable: number }) => void = () => undefined;
    const size = vi.fn(() => new Promise<{ bytes: number; unreadable: number }>((resolve) => {
      finish = resolve;
    }));
    const meter = trashMeter(home, { list: listTrash, size });
    const reads = [meter.read(), meter.read(), meter.read()];
    await vi.waitFor(() => {
      expect(size).toHaveBeenCalledTimes(1);
    });
    finish({ bytes: 4096, unreadable: 1 });
    expect(await Promise.all(reads)).toEqual(Array(3).fill({ items: 1, bytes: 4096, partial: true }));
    expect(size).toHaveBeenCalledTimes(1);
  });

  it('cancels a measurement when the Trash changed, and keeps no stale result', async () => {
    let signature = 'one';
    const list = (): Promise<TrashListing> => Promise.resolve({ status: 'listed', folder: '/nowhere', names: [signature], signature });
    const signals: AbortSignal[] = [];
    const finishes: ((bytes: number) => void)[] = [];
    const size = vi.fn((_listing: unknown, signal?: AbortSignal) => {
      signals.push(signal!);
      return new Promise<{ bytes: number; unreadable: number }>((resolve) => {
        finishes.push((bytes) => {
          resolve({ bytes, unreadable: 0 });
        });
      });
    });
    const meter = trashMeter(home, { list, size });
    const old = meter.read();
    await vi.waitFor(() => {
      expect(size).toHaveBeenCalledTimes(1);
    });
    signature = 'two';
    const fresh = meter.read();
    await vi.waitFor(() => {
      expect(size).toHaveBeenCalledTimes(2);
    });
    expect(signals[0]?.aborted).toBe(true);
    finishes[0]?.(111);
    finishes[1]?.(222);
    expect((await old)?.bytes).toBe(111);
    expect((await fresh)?.bytes).toBe(222);
    // The cached value is the fresh one: reading again measures nothing.
    expect((await meter.read())?.bytes).toBe(222);
    expect(size).toHaveBeenCalledTimes(2);
  });

  it('stops measuring when disposed', async () => {
    await trashFile('a.bin', 10);
    const meter = trashMeter(home);
    meter.dispose();
    expect(await meter.read()).toBeNull();
  });
});

describe('heldSpaceReader', () => {
  const never = (): Promise<never> => new Promise<never>(() => undefined);

  it('puts the Trash and quarantine together when the Trash is quick', async () => {
    const trash = { items: 2, bytes: 300, partial: false };
    const onLate = vi.fn();
    const read = heldSpaceReader(() => Promise.resolve(trash), () => Promise.resolve(700), onLate, 50);
    expect(await read()).toEqual({ trash, quarantineBytes: 700 });
    expect(onLate).not.toHaveBeenCalled();
  });

  it('never holds back the quarantine number while a Trash walk runs', async () => {
    let quarantine = 100;
    const read = heldSpaceReader(never, () => Promise.resolve(quarantine), () => undefined, 20);
    expect(await read()).toEqual({ trash: null, quarantineBytes: 100 });
    quarantine = 900;
    expect(await read()).toEqual({ trash: null, quarantineBytes: 900 });
  });

  it('asks for a new reading when a late Trash measurement ends, and keeps the last value meanwhile', async () => {
    const first = { items: 1, bytes: 10, partial: false };
    const second = { items: 2, bytes: 20, partial: false };
    let finish: (value: typeof second) => void = () => undefined;
    const trash = vi.fn()
      .mockResolvedValueOnce(first)
      .mockReturnValueOnce(new Promise((resolve) => {
        finish = resolve;
      }))
      .mockResolvedValue(second);
    const onLate = vi.fn();
    const read = heldSpaceReader(trash as () => Promise<typeof first>, () => Promise.resolve(5), onLate, 20);
    expect((await read())?.trash).toEqual(first);
    expect((await read())?.trash).toEqual(first);
    expect(onLate).not.toHaveBeenCalled();
    finish(second);
    await vi.waitFor(() => {
      expect(onLate).toHaveBeenCalledTimes(1);
    });
    expect((await read())?.trash).toEqual(second);
  });

  it('keeps the last Trash value when a measurement fails, and gives null when quarantine cannot be read', async () => {
    const trash = { items: 1, bytes: 10, partial: false };
    const measure = vi.fn().mockResolvedValueOnce(trash).mockRejectedValue(new Error('aborted'));
    const read = heldSpaceReader(measure as () => Promise<typeof trash>, () => Promise.resolve(1), () => undefined, 20);
    await read();
    expect(await read()).toEqual({ trash, quarantineBytes: 1 });
    const broken = heldSpaceReader(() => Promise.resolve(null), () => Promise.reject(new Error('no manifests')), () => undefined, 20);
    expect(await broken()).toBeNull();
  });
});
