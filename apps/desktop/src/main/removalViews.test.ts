import { mkdirSync, symlinkSync } from 'node:fs';
import path from 'node:path';

import { makeTempDir } from '@mac-cleaner/core/testing';
import { beforeEach, describe, expect, it } from 'vitest';

import type { Manifest, ManifestItem } from '@mac-cleaner/core';

import { forgetResolvedMarks, toRunView } from './removalViews.ts';

const home = '/Users/test';

function item(n: number, originalPath: string): ManifestItem {
  return {
    n,
    findingId: `rule:${String(n)}`,
    ruleId: 'rule',
    ruleVersion: 1,
    list: 'review',
    title: `item ${String(n)}`,
    originalPath,
    kind: 'folder',
    bytes: 1000,
    device: 1,
    inode: n,
    state: 'moved',
    origin: 'removal',
  };
}

describe('toRunView', () => {
  it('marks an item whose original place macOS privacy protection guards, from its recorded path', () => {
    const manifest: Manifest = {
      version: 1,
      runId: '20261221-120000Z-test',
      createdAt: '2026-12-21T12:00:00.000Z',
      purgeAfter: '2027-01-20T12:00:00.000Z',
      mode: 'quarantine',
      items: [
        item(1, `${home}/Library/Containers/com.example.gone`),
        item(2, `${home}/Library/Application Support/MobileSync/Backup/00008030-ABC`),
        item(3, `${home}/Library/Caches/com.example.gone`),
      ],
    };
    const view = toRunView(home, manifest);
    expect(view.items.map((i) => [i.displayPath, i.privacyProtected])).toEqual([
      ['~/Library/Containers/com.example.gone', true],
      ['~/Library/Application Support/MobileSync/Backup/00008030-ABC', true],
      ['~/Library/Caches/com.example.gone', false],
    ]);
  });
});

describe('toRunView on a real fake home: the mark follows the disk, not the spelling', () => {
  function run(items: ManifestItem[]): Manifest {
    return { version: 1, runId: '20261221-120000Z-disk', createdAt: '2026-12-21T12:00:00.000Z', purgeAfter: '2027-01-20T12:00:00.000Z', mode: 'quarantine', items };
  }

  it('marks a record respelled with a letter APFS folds (ſ for s) and one through a linked folder', async () => {
    const realHome = await makeTempDir('mc-mark-');
    mkdirSync(path.join(realHome, 'Library/Containers/com.example.app/Data'), { recursive: true });
    mkdirSync(path.join(realHome, 'Library/Caches'), { recursive: true });
    symlinkSync(path.join(realHome, 'Library/Containers/com.example.app'), path.join(realHome, 'Library/Caches/innocent'));
    const view = toRunView(realHome, run([
      item(1, `${realHome}/Library/Container\u017f/com.example.app/Data/item`),
      item(2, `${realHome}/Library/Caches/innocent/Data/item`),
      item(3, `${realHome}/Library/Caches/plain`),
    ]));
    expect(view.items.map((i) => i.privacyProtected)).toEqual([true, true, false]);
  });
});

describe('toRunView resolves the disk sparingly (R1)', () => {
  beforeEach(() => {
    forgetResolvedMarks();
  });

  const run = (items: ManifestItem[]): Manifest => ({
    version: 1,
    runId: '20261221-120000Z-many',
    createdAt: '2026-12-21T12:00:00.000Z',
    purgeAfter: '2027-01-20T12:00:00.000Z',
    mode: 'quarantine',
    items,
  });

  it('looks each folder up once per read, however many items it held', () => {
    const lookups: string[] = [];
    // Each item's own folder is gone (pkgN), the ten project folders above them exist.
    const resolve = (folder: string): string => {
      lookups.push(folder);
      if (path.basename(folder).startsWith('pkg')) {
        throw new Error('ENOENT');
      }
      return folder;
    };
    const items = Array.from({ length: 1000 }, (_, i) => item(i + 1, `${home}/projects/p${String(i % 10)}/pkg${String(i)}/node_modules`));
    toRunView(home, run(items), resolve);
    expect(lookups).toHaveLength(1000 + 10);
  });

  it('resolves a run once: the next reads of the page look nothing up', () => {
    const lookups: string[] = [];
    const resolve = (folder: string): string => {
      lookups.push(folder);
      return folder;
    };
    const items = Array.from({ length: 100 }, (_, i) => item(i + 1, `${home}/projects/p${String(i)}/node_modules`));
    toRunView(home, run(items), resolve);
    const first = lookups.length;
    toRunView(home, run(items), resolve);
    toRunView(home, run(items), resolve);
    expect(first).toBe(100);
    expect(lookups).toHaveLength(first);
  });

  it('resolves a record edited to another spelling again, so it still gets its mark', async () => {
    const realHome = await makeTempDir('mc-mark-cache-');
    mkdirSync(path.join(realHome, 'Library/Containers/com.example.app'), { recursive: true });
    const plain = item(1, `${realHome}/Library/Caches/plain/item`);
    expect(toRunView(realHome, run([plain])).items[0]?.privacyProtected).toBe(false);
    const respelled = item(1, `${realHome}/Library/Container\u017f/com.example.app/item`);
    expect(toRunView(realHome, run([respelled])).items[0]?.privacyProtected).toBe(true);
  });

  it('resolves only items still held: the page marks no other', () => {
    const lookups: string[] = [];
    const resolve = (folder: string): string => {
      lookups.push(folder);
      return folder;
    };
    const restored = { ...item(1, `${home}/Library/Caches/innocent/item`), state: 'restored' as const };
    const purged = { ...item(2, `${home}/Library/Caches/other/item`), state: 'purged' as const };
    toRunView(home, run([restored, purged]), resolve);
    expect(lookups).toEqual([]);
  });
});
