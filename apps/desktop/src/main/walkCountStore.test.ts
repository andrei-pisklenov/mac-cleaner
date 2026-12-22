import { mkdir, readFile, symlink, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { APP_USER_DATA_FOLDER } from '@mac-cleaner/core';
import { makeTempDir } from '@mac-cleaner/core/testing';
import { describe, expect, it } from 'vitest';

import { sanitizeWalkCount, WalkCountStore } from './walkCountStore.ts';

/** The settings folder of a fresh fake home, created. */
async function dataFolder(): Promise<string> {
  const folder = path.join(await makeTempDir(), APP_USER_DATA_FOLDER);
  await mkdir(folder, { recursive: true });
  return folder;
}

describe('WalkCountStore', () => {
  it('keeps counts only, and reads them back', async () => {
    const folder = path.join(await makeTempDir(), APP_USER_DATA_FOLDER);
    const store = new WalkCountStore(folder);
    expect(await store.load()).toBeNull();
    const count = { entries: 19_000_000, inodes: 28_900_000, ms: 296_000, measuredAt: '2026-12-04T18:00:00.000Z' };
    await store.save(count);
    expect(await store.load()).toEqual(count);
    const raw = JSON.parse(await readFile(path.join(folder, 'large-folders.json'), 'utf8')) as Record<string, unknown>;
    expect(Object.keys(raw).sort()).toEqual(['entries', 'inodes', 'measuredAt', 'ms', 'version']);
  });

  it('reads a file kept before the walk\'s duration was, without a speed', async () => {
    const folder = await dataFolder();
    const old = { version: 1, entries: 10, inodes: 20, measuredAt: '2026-12-04T18:00:00.000Z' };
    await writeFile(path.join(folder, 'large-folders.json'), JSON.stringify(old), 'utf8');
    const loaded = await new WalkCountStore(folder).load();
    expect(loaded).toEqual({ entries: 10, inodes: 20, ms: null, measuredAt: old.measuredAt });
  });

  it('treats a broken file as no count', async () => {
    const folder = await dataFolder();
    await writeFile(path.join(folder, 'large-folders.json'), '{ not json', 'utf8');
    expect(await new WalkCountStore(folder).load()).toBeNull();
  });
});

describe('WalkCountStore and a planted link', () => {
  const count = { entries: 10, inodes: 20, ms: 30, measuredAt: '2026-12-04T18:00:00.000Z' };

  it('never writes through a link at large-folders.json (the file it used to write in place)', async () => {
    const folder = await dataFolder();
    const protectedFile = path.join(path.dirname(folder), 'protected.db');
    await writeFile(protectedFile, 'PRECIOUS');
    await symlink(protectedFile, path.join(folder, 'large-folders.json'));
    await expect(new WalkCountStore(folder).save(count)).rejects.toThrow('is a link');
    expect(await readFile(protectedFile, 'utf8')).toBe('PRECIOUS');
  });

  it('never reads through a link at large-folders.json', async () => {
    const folder = await dataFolder();
    const elsewhere = path.join(path.dirname(folder), 'other.json');
    await writeFile(elsewhere, JSON.stringify({ version: 1, ...count }));
    await symlink(elsewhere, path.join(folder, 'large-folders.json'));
    expect(await new WalkCountStore(folder).load()).toBeNull();
  });
});

describe('sanitizeWalkCount', () => {
  it('accepts only a known version with a positive count and a date', () => {
    const good = { version: 1, entries: 10, inodes: 20, ms: 30, measuredAt: '2026-12-04T18:00:00.000Z' };
    expect(sanitizeWalkCount(good)).toEqual({ entries: 10, inodes: 20, ms: 30, measuredAt: good.measuredAt });
    expect(sanitizeWalkCount({ ...good, inodes: -1 })).toMatchObject({ entries: 10, inodes: null });
    expect(sanitizeWalkCount({ ...good, ms: 0 })).toMatchObject({ entries: 10, ms: null });
    expect(sanitizeWalkCount({ ...good, version: 2 })).toBeNull();
    expect(sanitizeWalkCount({ ...good, entries: 0 })).toBeNull();
    expect(sanitizeWalkCount({ ...good, entries: 1.5 })).toBeNull();
    expect(sanitizeWalkCount({ ...good, measuredAt: 'yesterday' })).toBeNull();
    expect(sanitizeWalkCount(null)).toBeNull();
  });
});
