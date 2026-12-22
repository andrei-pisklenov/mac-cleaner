import { randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import {
  availableBytesReader,
  diskSpaceReader,
  IMPORTANT_USAGE_TIMEOUT_MS,
  parseAvailableBytes,
  readDiskSpace,
  runProgram,
} from './diskSpace.ts';
import type { ProgramRunner } from './diskSpace.ts';

describe('readDiskSpace', () => {
  it('reads free and total bytes of the volume', async () => {
    const disk = await readDiskSpace(tmpdir());
    expect(disk).not.toBeNull();
    expect(disk?.totalBytes).toBeGreaterThan(0);
    expect(disk?.freeBytes).toBeGreaterThanOrEqual(0);
    expect(disk?.freeBytes).toBeLessThanOrEqual(disk?.totalBytes ?? 0);
  });

  it('gives null for a folder that does not exist', async () => {
    expect(await readDiskSpace(path.join(tmpdir(), `mac-cleaner-missing-${randomUUID()}`))).toBeNull();
  });
});

describe('parseAvailableBytes', () => {
  it('reads a whole number of bytes', () => {
    expect(parseAvailableBytes('398688997140\n')).toBe(398_688_997_140);
  });

  it('gives null for empty, negative, fractional or other output', () => {
    for (const output of ['', '\n', '0', '-5', '1.5', '12 GB', 'error', '99999999999999999999']) {
      expect(parseAvailableBytes(output)).toBeNull();
    }
  });
});

describe('runProgram', () => {
  it('gives the program only the environment it is passed', async () => {
    const env = { PATH: '/usr/bin:/bin', HOME: tmpdir(), LANG: 'en_US.UTF-8' };
    const output = await runProgram('/usr/bin/env', [], 5000, env);
    expect(output.trim().split('\n').sort()).toEqual([`HOME=${tmpdir()}`, 'LANG=en_US.UTF-8', 'PATH=/usr/bin:/bin']);
  });
});

describe('availableBytesReader', () => {
  it('runs only /usr/bin/osascript, with the folder as an argument, a timeout and a minimal environment', async () => {
    const calls: { file: string; args: readonly string[]; timeoutMs: number; env: Record<string, string> }[] = [];
    const run: ProgramRunner = (file, args, timeoutMs, env) => {
      calls.push({ file, args, timeoutMs, env: { ...env } });
      return Promise.resolve('500\n');
    };
    expect(await availableBytesReader('/Users/someone', run)()).toBe(500);
    expect(calls).toHaveLength(1);
    expect(calls[0]?.file).toBe('/usr/bin/osascript');
    expect(calls[0]?.args.slice(0, 2)).toEqual(['-l', 'JavaScript']);
    expect(calls[0]?.args.at(-1)).toBe('/Users/someone');
    expect(calls[0]?.args.join(' ')).toContain('NSURLVolumeAvailableCapacityForImportantUsageKey');
    expect(calls[0]?.timeoutMs).toBe(IMPORTANT_USAGE_TIMEOUT_MS);
    expect(calls[0]?.env).toEqual({ PATH: '/usr/bin:/bin', HOME: '/Users/someone', LANG: 'en_US.UTF-8' });
  });

  it('gives null when osascript fails or times out', async () => {
    const read = availableBytesReader('/x', () => Promise.reject(new Error('timed out')));
    expect(await read()).toBeNull();
  });

  it('shares one run between overlapping reads and reads again after maxAgeMs', async () => {
    let clock = 0;
    let runs = 0;
    const run: ProgramRunner = () => {
      runs += 1;
      return Promise.resolve(String(runs * 100));
    };
    const read = availableBytesReader('/x', run, 500, () => clock);
    expect(await Promise.all([read(), read()])).toEqual([100, 100]);
    clock = 499;
    expect(await read()).toBe(100);
    clock = 500;
    expect(await read()).toBe(200);
    expect(runs).toBe(2);
  });
});

describe('diskSpaceReader', () => {
  it('adds the available space when it is above the free space', async () => {
    const disk = await readDiskSpace(tmpdir());
    const free = disk?.freeBytes ?? 0;
    const read = diskSpaceReader(tmpdir(), () => Promise.resolve(free + 5e9));
    const result = await read();
    // statfs is read again, so the free space may have moved a little since.
    expect(result?.availableBytes).toBe(free + 5e9);
  });

  it('leaves the key out on a fake home, when the read fails and when it is not above the free space', async () => {
    const keys = async (available: (() => Promise<number | null>) | null): Promise<string> => (
      Object.keys((await diskSpaceReader(tmpdir(), available)()) ?? {}).sort().join(',')
    );
    expect(await keys(null)).toBe('freeBytes,totalBytes');
    expect(await keys(() => Promise.resolve(null))).toBe('freeBytes,totalBytes');
    expect(await keys(() => Promise.reject(new Error('no')))).toBe('freeBytes,totalBytes');
    expect(await keys(() => Promise.resolve(1))).toBe('freeBytes,totalBytes');
    expect(await keys(() => Promise.resolve(Number.MAX_SAFE_INTEGER))).toBe('freeBytes,totalBytes');
  });

  it('adds the local snapshots, their count and the oldest one, only with the available space', async () => {
    const free = (await readDiskSpace(tmpdir()))?.freeBytes ?? 0;
    const dates = [new Date('2026-12-18T10:19:52Z'), new Date('2026-12-05T21:35:39Z')];
    const available = (): Promise<number> => Promise.resolve(free + 5e9);
    const withAvailable = await diskSpaceReader(tmpdir(), available, () => Promise.resolve(dates))();
    expect(withAvailable?.localSnapshots).toEqual({ count: 2, oldest: '2026-12-05T21:35:39.000Z' });
    // Without an available figure there is no purgeable line, so the snapshots are left out too.
    const without = await diskSpaceReader(tmpdir(), () => Promise.resolve(null), () => Promise.resolve(dates))();
    expect(Object.keys(without ?? {}).sort().join(',')).toBe('freeBytes,totalBytes');
  });

  it('leaves the snapshots out when there are none, the list fails or takes too long', async () => {
    const free = (await readDiskSpace(tmpdir()))?.freeBytes ?? 0;
    const keys = async (dates: () => Promise<Date[] | null>): Promise<string> => (
      Object.keys((await diskSpaceReader(tmpdir(), () => Promise.resolve(free + 5e9), dates, 50)()) ?? {})
        .sort().join(',')
    );
    expect(await keys(() => Promise.resolve([]))).toBe('availableBytes,freeBytes,totalBytes');
    expect(await keys(() => Promise.resolve(null))).toBe('availableBytes,freeBytes,totalBytes');
    expect(await keys(() => Promise.reject(new Error('no')))).toBe('availableBytes,freeBytes,totalBytes');
    const started = Date.now();
    expect(await keys(() => new Promise(() => { /* never settles */ }))).toBe('availableBytes,freeBytes,totalBytes');
    expect(Date.now() - started).toBeLessThan(1000);
  });
});
