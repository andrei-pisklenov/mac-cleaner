import type { Stats } from 'node:fs';
import { lstat, readdir, readFile, rename, symlink, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { describe, expect, it, vi } from 'vitest';

import { makeTempDir, writeTree } from '../testing/fixture.ts';
import { removeFindings } from './guard.ts';
import { listRuns, quarantineRoot, readManifest, realIo, storedPath } from './journal.ts';
import type { JournalIo } from './journal.ts';
import { setDeleteProcess } from './delete-protocol.ts';
import type { Deleter } from './delete-protocol.ts';
import { forkDeleteProcess } from './delete-fork.ts';
import type { CheckedMove, MoveOutcome } from './moves.ts';
import { purgeExpired, purgeItems } from './purge.ts';
import { restoreItems } from './restore.ts';
import type { RemovalResult } from './quarantine.ts';
import { ctxBeforeMove, exists, fixture, logLines } from './test-fixture.ts';
import type { Fixture } from './test-fixture.ts';

/**
 * Runs before the next moves, one hook per call of moveChecked: lets a test change the disk right
 * before the checked move, or stand in for its outcome. A hook that returns an outcome replaces
 * the real move (the walk itself is tested in move-walk.test.ts).
 */
const moveHooks: ((move: CheckedMove) => Promise<MoveOutcome | undefined>)[] = [];

vi.mock('./moves.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('./moves.ts')>();
  return {
    ...real,
    moveChecked: async (home: string, move: CheckedMove, mover?: Deleter): Promise<MoveOutcome> => {
      const hook = moveHooks.shift();
      return await hook?.(move) ?? await real.moveChecked(home, move, mover);
    },
  };
});

/**
 * Runs right before the next createDataFolder calls, one hook per call: lets a test swap a folder
 * between the quarantine root's check and the run folder's creation.
 */
const beforeCreateFolder: ((folder: string) => Promise<void>)[] = [];

vi.mock('./data-files.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('./data-files.ts')>();
  return {
    ...real,
    createDataFolder: async (folder: string): Promise<void> => {
      await beforeCreateFolder.shift()?.(folder);
      await real.createDataFolder(folder);
    },
  };
});

/** When set, the quarantine root reads as lying on another disk. */
const otherDisk = { on: false };

vi.mock('node:fs/promises', async (importOriginal) => {
  const real = await importOriginal<typeof import('node:fs/promises')>();
  return {
    ...real,
    lstat: async (p: string): Promise<Stats> => {
      const stats = await real.lstat(p);
      if (otherDisk.on && p.endsWith(path.join('MacCleaner', 'Quarantine'))) {
        const copy = Object.create(Object.getPrototypeOf(stats) as object) as Stats;
        return Object.assign(copy, stats, { dev: stats.dev + 1 });
      }
      return stats;
    },
  };
});

async function removeOne(f: Fixture, ctx = f.ctx()): Promise<RemovalResult> {
  return removeFindings({ ctx, rules: [f.rule], report: f.report }, { findingIds: [f.report.findings[0]!.id], mode: 'quarantine' });
}

/** The skip and error lines of the action log. */
async function outcomeLines(f: Fixture): Promise<string[]> {
  return (await logLines(f.home)).map((l) => String(l['event'])).filter((e) => e === 'skip' || e === 'error');
}

/** Device and inode of what stands at `p` now, or null. */
async function identity(p: string): Promise<[number, number] | null> {
  const stats = await lstat(p).catch(() => null);
  return stats === null ? null : [stats.dev, stats.ino];
}

describe('quarantineEntries: an item that never left its place is skipped', () => {
  it('skips an item that changed right before its move, and leaves what stands there', async () => {
    const f = await fixture();
    let replaced: [number, number] | null = null;
    const ctx = ctxBeforeMove(f, async () => {
      await rename(f.target, path.join(f.home, 'cache/tool-old'));
      await writeTree(f.home, { 'cache/tool/new.bin': 'made in the meantime' });
      replaced = await identity(f.target);
    });
    const result = await removeOne(f, ctx);
    expect(result.items).toEqual([expect.objectContaining({ status: 'skipped', reason: 'It changed since the scan; scan again' })]);
    expect(await identity(f.target)).toEqual(replaced);
    expect(await outcomeLines(f)).toEqual(['skip']);
    expect((await readManifest(f.home, result.runId!))!.items[0]).toMatchObject({ state: 'failed', reason: 'It changed since the scan; scan again' });
  });

  it('skips an item that became a link right before its move', async () => {
    const f = await fixture();
    const ctx = ctxBeforeMove(f, async () => {
      await rename(f.target, path.join(f.home, 'cache/tool-old'));
      await symlink(path.join(f.home, 'cache/tool-old'), f.target);
    });
    const result = await removeOne(f, ctx);
    expect(result.items[0]).toMatchObject({ status: 'skipped', reason: 'It changed since the scan; scan again' });
    expect((await lstat(f.target)).isSymbolicLink()).toBe(true);
    expect(await outcomeLines(f)).toEqual(['skip']);
  });

  it('skips an item that vanished right before its move', async () => {
    const f = await fixture();
    const result = await removeOne(f, ctxBeforeMove(f, () => rename(f.target, path.join(f.home, 'cache/tool-old'))));
    expect(result.items[0]).toMatchObject({ status: 'skipped', reason: expect.stringMatching(/ENOENT/) as unknown });
    expect(await outcomeLines(f)).toEqual(['skip']);
  });

  it('skips an item on another disk than the quarantine', async () => {
    const f = await fixture();
    const before = await identity(f.target);
    otherDisk.on = true;
    try {
      const result = await removeOne(f);
      expect(result.items[0]).toMatchObject({ status: 'skipped', reason: 'It is on another disk than the quarantine; it is never copied' });
    } finally {
      otherDisk.on = false;
    }
    expect(await identity(f.target)).toEqual(before);
    expect(await outcomeLines(f)).toEqual(['skip']);
  });

  it('skips an item whose move was refused (something stands at the destination)', async () => {
    const f = await fixture();
    const before = await identity(f.target);
    moveHooks.push(async (move) => {
      await writeFile(move.to, 'in the way');
      return undefined;
    });
    const result = await removeOne(f);
    expect(result.items[0]).toMatchObject({ status: 'skipped', reason: 'Refused to move: the destination exists' });
    expect(await identity(f.target)).toEqual(before);
    expect(await outcomeLines(f)).toEqual(['skip']);
  });

  it('skips an item the move put back', async () => {
    const f = await fixture();
    const before = await identity(f.target);
    moveHooks.push(() => Promise.resolve({ status: 'put-back', reason: 'Not moved: it was put back' }));
    const result = await removeOne(f);
    expect(result.items[0]).toMatchObject({ status: 'skipped', reason: 'Not moved: it was put back' });
    expect(await identity(f.target)).toEqual(before);
    expect(await outcomeLines(f)).toEqual(['skip']);
  });

  it('fails an item the move left halfway, with the place in the reason and an error line', async () => {
    const f = await fixture();
    moveHooks.push(() => Promise.resolve({ status: 'stranded', where: path.join(f.home, 'x'), other: false, reason: 'it should be at ~/x' }));
    const result = await removeOne(f);
    expect(result.items[0]).toMatchObject({ status: 'failed', reason: 'it should be at ~/x' });
    expect((await readManifest(f.home, result.runId!))!.items[0]).toMatchObject({ state: 'failed', reason: 'it should be at ~/x' });
    expect(await outcomeLines(f)).toEqual(['error']);
  });

  it('skips an item that was swapped right before its move, and leaves both where they are', async () => {
    const f = await fixture();
    const original = path.join(f.home, 'cache/tool-original');
    moveHooks.push(async () => {
      await rename(f.target, original);
      await writeTree(f.home, { 'cache/tool/impostor.txt': 'not the checked folder' });
      return undefined;
    });
    const result = await removeOne(f);
    expect(result.items).toEqual([expect.objectContaining({ status: 'skipped', reason: 'Refused to move: it is not the item that was checked' })]);
    expect(await readFile(path.join(f.target, 'impostor.txt'), 'utf8')).toBe('not the checked folder');
    expect(await exists(path.join(original, 'a.bin'))).toBe(true);
    expect((await readManifest(f.home, result.runId!))!.items[0]!.state).toBe('failed');
    expect(await outcomeLines(f)).toEqual(['skip']);
    expect(moveHooks).toEqual([]);
    expect(await exists(quarantineRoot(f.home))).toBe(true);
  });
});

describe('quarantineEntries: another object left in the run is never restored or deleted (checked-moves FR-008)', () => {
  const OTHER = 'Another object reached Quarantine in its place; Mac Cleaner never restores or deletes it: remove it in Finder';

  /** The move reports another object at the item's entry, which the test puts there. */
  function otherAtEntry(): void {
    moveHooks.push(async (move) => {
      await writeTree(move.to, { 'impostor.bin': 30_000 });
      return { status: 'stranded', where: move.to, other: true, reason: 'another object' };
    });
  }

  it('records it as not moved; neither restore nor purge touches it, also when named by number', async () => {
    const f = await fixture();
    otherAtEntry();
    const result = await removeOne(f);
    expect(result.items).toEqual([expect.objectContaining({ status: 'failed', reason: OTHER })]);
    expect(await outcomeLines(f)).toEqual(['error']);
    const runId = result.runId!;
    const stored = storedPath(f.home, runId, 1);
    const { manifests } = await listRuns(f.home);
    expect(manifests[0]!.items[0]).toMatchObject({ state: 'failed', reason: OTHER, originalPath: f.target });
    expect((await purgeExpired(f.home, manifests, new Date('2030-01-01T00:00:00Z'))).purged).toEqual([]);
    expect(await restoreItems(f.home, runId)).toEqual({ restored: [], skipped: [] });
    expect((await restoreItems(f.home, runId, { items: [1] })).restored).toEqual([]);
    expect((await purgeItems(f.home, runId, { items: [1], allowReview: true, reason: 'chosen' })).purged).toEqual([]);
    expect(await exists(path.join(stored, 'impostor.bin'))).toBe(true);
    // The item itself never left its place.
    expect(await exists(path.join(f.target, 'a.bin'))).toBe(true);
  });

  it('leaves it in Quarantine when the removal deletes for good', async () => {
    const f = await fixture();
    otherAtEntry();
    const result = await removeFindings({ ctx: f.ctx(), rules: [f.rule], report: f.report }, { findingIds: [f.report.findings[0]!.id], mode: 'permanent' });
    expect(result.items).toEqual([expect.objectContaining({ status: 'failed', reason: OTHER })]);
    expect(await exists(path.join(storedPath(f.home, result.runId!, 1), 'impostor.bin'))).toBe(true);
    expect((await readManifest(f.home, result.runId!))!.items[0]).toMatchObject({ state: 'failed' });
  });

  it('keeps it in the run folder, never purged, when its record cannot be written either', async () => {
    for (const mode of ['quarantine', 'permanent'] as const) {
      const f = await fixture();
      otherAtEntry();
      // The disk fills up after the run's first record: every later write of it fails.
      let writes = 0;
      const fullDisk: JournalIo = {
        ...realIo,
        writeFileAtomic: (file, data) => (writes++ === 0 ? realIo.writeFileAtomic(file, data) : Promise.reject(new Error('ENOSPC'))),
      };
      const result = await removeFindings(
        { ctx: f.ctx(), rules: [f.rule], report: f.report, io: fullDisk },
        { findingIds: [f.report.findings[0]!.id], mode },
      );
      expect(result.items).toEqual([expect.objectContaining({ status: 'failed', reason: OTHER })]);
      const runId = result.runId!;
      // The record on disk still describes the checked item, so the stored object reads as not moved.
      expect((await readManifest(f.home, runId))!.items[0]!.state).toBe('pending');
      const { manifests } = await listRuns(f.home);
      expect((await purgeExpired(f.home, manifests, new Date('2030-01-01T00:00:00Z'))).purged).toEqual([]);
      expect(await exists(path.join(storedPath(f.home, runId, 1), 'impostor.bin'))).toBe(true);
      expect((await logLines(f.home)).filter((l) => l['event'] === 'error')).toEqual([
        expect.objectContaining({ runId, findingId: f.report.findings[0]!.id, path: '~/cache/tool', reason: OTHER }),
      ]);
    }
  });
});

describe('a removal that deletes for good whose delete deleted nothing (restore-protected-places FR-008)', () => {
  it('reports the item as moved to Quarantine with the reason, and the undo command restores it', async () => {
    const f = await fixture();
    // Moves run as usual; the delete answers that it stopped before deleting anything.
    setDeleteProcess(() => {
      const real = forkDeleteProcess();
      let listener: (reply: unknown) => void = () => undefined;
      real.onMessage((reply) => {
        listener(reply);
      });
      return {
        ...real,
        send: (request) => {
          if ('op' in request) {
            real.send(request);
          } else {
            setTimeout(() => {
              listener({ id: request.id, ok: false, kind: 'changed', deleted: 0 });
            }, 1);
          }
        },
        onMessage: (l) => {
          listener = l;
        },
      };
    });
    let result: RemovalResult;
    try {
      result = await removeFindings({ ctx: f.ctx(), rules: [f.rule], report: f.report }, { findingIds: [f.report.findings[0]!.id], mode: 'permanent' });
    } finally {
      setDeleteProcess(null);
    }
    expect(result.items).toEqual([expect.objectContaining({ status: 'moved', reason: expect.stringMatching(/^Not deleted for good: .*; it is still in Quarantine$/) as unknown })]);
    expect((await readManifest(f.home, result.runId!))!.items[0]!.state).toBe('moved');
    expect((await restoreItems(f.home, result.runId!)).restored).toEqual([f.report.findings[0]!.id]);
    expect(await exists(path.join(f.target, 'a.bin'))).toBe(true);
  });
});

describe('the run folder is made only in the checked quarantine root', () => {
  it('makes nothing where a link points when the root is swapped for one after its check, and moves nothing', async () => {
    const f = await fixture();
    const outside = await makeTempDir('mac-cleaner-outside-');
    const root = quarantineRoot(f.home);
    // Between plainQuarantineRoot's check and the mkdir of the run folder.
    beforeCreateFolder.push(async () => {
      await rename(root, `${root}-real`);
      await symlink(outside, root);
    });
    const result = await removeOne(f);
    expect(beforeCreateFolder).toEqual([]);
    expect(result.runId).toBeNull();
    expect(result.aborted).toMatch(/nothing was removed/);
    expect(await readdir(outside)).toEqual([]);
    expect(await exists(path.join(f.target, 'a.bin'))).toBe(true);
  });

  it('makes nothing where a link points when the run folder is swapped for one before its items folder is made', async () => {
    const f = await fixture();
    const outside = await makeTempDir('mac-cleaner-outside-');
    beforeCreateFolder.push(() => Promise.resolve());
    beforeCreateFolder.push(async (folder) => {
      const run = path.dirname(folder);
      await rename(run, `${run}-real`);
      await symlink(outside, run);
    });
    const result = await removeOne(f);
    expect(result.runId).toBeNull();
    expect(await readdir(outside)).toEqual([]);
    expect(await exists(path.join(f.target, 'a.bin'))).toBe(true);
  });
});
