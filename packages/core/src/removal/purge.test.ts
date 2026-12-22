import { renameSync, symlinkSync } from 'node:fs';
import { chmod, lstat, readFile, rename, rm, symlink, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { makeTempDir, writeTree } from '../testing/fixture.ts';
import { forkDeleteProcess } from './delete-fork.ts';
import { FOLDER_CHANGED, setDeleteProcess } from './delete-protocol.ts';
import { removeFindings } from './guard.ts';
import { actionLogFile, listRuns, readManifest, realIo, runDir, storedPath, writeManifest } from './journal.ts';
import { setLogSource } from './log.ts';
import { purgeEntry } from './moves.ts';
import { purgeExpired, purgeExpiredRuns, purgeItems, repairVanished } from './purge.ts';
import { restoreItems } from './restore.ts';
import { exists, fixture, logEvents } from './test-fixture.ts';

describe('purge', () => {
  it('removes links inside a quarantined folder as links, never their targets', async () => {
    const f = await fixture();
    const outside = await makeTempDir('mac-cleaner-outside-');
    await writeTree(outside, { 'precious.txt': 'keep me' });
    const removed = await removeFindings({ ctx: f.ctx(), rules: [f.rule], report: f.report }, { findingIds: [f.report.findings[0]!.id], mode: 'quarantine' });
    await symlink(outside, path.join(storedPath(f.home, removed.runId!, 1), 'link'));
    const result = await purgeItems(f.home, removed.runId!, { reason: 'chosen', allowReview: false });
    expect(result.purged).toHaveLength(1);
    expect(await readFile(path.join(outside, 'precious.txt'), 'utf8')).toBe('keep me');
  });

  it('purges Review items only when the user confirmed it, also after the retention ends', async () => {
    const f = await fixture('review');
    const id = f.report.findings[0]!.id;
    const removed = await removeFindings(
      { ctx: f.ctx(), rules: [f.rule], report: f.report, retentionDays: 30 },
      { findingIds: [id], mode: 'quarantine', confirmation: { typed: 'delete', acknowledged: [id] } },
    );
    const later = new Date('2027-02-01T00:00:00Z');
    const expired = await purgeExpired(f.home, (await listRuns(f.home)).manifests, later);
    expect(expired.purged).toEqual([]);
    expect(await exists(storedPath(f.home, removed.runId!, 1))).toBe(true);
    expect((await purgeItems(f.home, removed.runId!, { reason: 'chosen', allowReview: true })).purged).toEqual([id]);
    // Why it was purged is kept in the manifest and in the log line.
    expect((await readManifest(f.home, removed.runId!))?.items[0]?.purgedBy).toBe('chosen');
    const purgeLine = (await readFile(actionLogFile(f.home), 'utf8')).trim().split('\n').map((l) => JSON.parse(l) as Record<string, unknown>)
      .find((e) => e['event'] === 'purge');
    expect(purgeLine?.['purgedBy']).toBe('chosen');
  });

  it('purgeExpiredRuns repairs vanished items first, then purges each expired run', async () => {
    const gone = await fixture();
    const vanished = await removeFindings({ ctx: gone.ctx(), rules: [gone.rule], report: gone.report }, { findingIds: [gone.report.findings[0]!.id], mode: 'quarantine' });
    // A purge left it partly deleted, and the rest went outside the app.
    const partly = (await readManifest(gone.home, vanished.runId!))!;
    partly.items[0]!.state = 'purge-incomplete';
    await writeManifest(gone.home, partly, realIo);
    await rm(storedPath(gone.home, vanished.runId!, 1), { recursive: true, force: true });
    const repaired = await purgeExpiredRuns(gone.home, new Date('2026-12-01T00:00:00Z'));
    expect(repaired.map((r) => [r.manifest.runId, r.result.purged])).toEqual([[vanished.runId, []]]);
    expect((await readManifest(gone.home, vanished.runId!))?.items[0]?.reason).toMatch(/already gone/);

    const f = await fixture();
    const removed = await removeFindings({ ctx: f.ctx(), rules: [f.rule], report: f.report, retentionDays: 30 }, { findingIds: [f.report.findings[0]!.id], mode: 'quarantine' });
    expect((await purgeExpiredRuns(f.home, new Date('2026-12-01T00:00:00Z')))[0]?.result.purged).toEqual([]);
    const late = await purgeExpiredRuns(f.home, new Date('2027-01-01T00:00:00Z'));
    expect(late.map((r) => [r.manifest.runId, r.result.purged])).toEqual([[removed.runId, [f.report.findings[0]!.id]]]);
    expect(await exists(storedPath(f.home, removed.runId!, 1))).toBe(false);
  });

  it('purges Safe items after the retention ends, not before', async () => {
    const f = await fixture();
    const removed = await removeFindings({ ctx: f.ctx(), rules: [f.rule], report: f.report, retentionDays: 30 }, { findingIds: [f.report.findings[0]!.id], mode: 'quarantine' });
    const runs = (await listRuns(f.home)).manifests;
    expect((await purgeExpired(f.home, runs, new Date('2026-12-01T00:00:00Z'))).purged).toEqual([]);
    expect((await purgeExpired(f.home, runs, new Date('2027-01-01T00:00:00Z'))).purged).toHaveLength(1);
    expect(await exists(storedPath(f.home, removed.runId!, 1))).toBe(false);
    expect((await readManifest(f.home, removed.runId!))?.items[0]?.purgedBy).toBe('retention');
  });

  it('marks an item "purge incomplete" when parts cannot be removed, and never restores it', async () => {
    const f = await fixture();
    const removed = await removeFindings({ ctx: f.ctx(), rules: [f.rule], report: f.report }, { findingIds: [f.report.findings[0]!.id], mode: 'quarantine' });
    const locked = path.join(storedPath(f.home, removed.runId!, 1), 'sub');
    await chmod(locked, 0o500);
    try {
      const result = await purgeItems(f.home, removed.runId!, { reason: 'chosen', allowReview: false });
      expect(result.purged).toEqual([]);
      expect((await readManifest(f.home, removed.runId!))!.items[0]!.state).toBe('purge-incomplete');
      expect((await restoreItems(f.home, removed.runId!)).skipped[0]!.reason).toMatch(/Partly purged/);
    } finally {
      await chmod(locked, 0o700);
    }
  });

  it('runs concurrent purges of one run one after the other, so a double click cannot mark a gone item partly purged', async () => {
    const f = await fixture();
    const id = f.report.findings[0]!.id;
    const removed = await removeFindings({ ctx: f.ctx(), rules: [f.rule], report: f.report }, { findingIds: [id], mode: 'quarantine' });
    const results = await Promise.all([1, 2, 3].map(() => purgeItems(f.home, removed.runId!, { reason: 'chosen', allowReview: false })));
    expect(results.map((r) => r.purged)).toEqual([[id], [], []]);
    expect(results.flatMap((r) => r.skipped)).toEqual([]);
    expect((await readManifest(f.home, removed.runId!))!.items[0]!.state).toBe('purged');
    // The second purge waited, found nothing left to do, and logged nothing.
    expect(await logEvents(f.home)).toEqual(['request', 'quarantine', 'request', 'purge']);
  });

  it('records an item whose stored entry is already gone as purged, without an error', async () => {
    const f = await fixture();
    const removed = await removeFindings({ ctx: f.ctx(), rules: [f.rule], report: f.report }, { findingIds: [f.report.findings[0]!.id], mode: 'quarantine' });
    await purgeEntry(f.home, storedPath(f.home, removed.runId!, 1));
    const result = await purgeItems(f.home, removed.runId!, { reason: 'chosen', allowReview: false });
    expect(result).toEqual({ purged: [f.report.findings[0]!.id], skipped: [] });
    const item = (await readManifest(f.home, removed.runId!))!.items[0]!;
    expect(item.state).toBe('purged');
    expect(item.reason).toMatch(/already gone/);
  });

  it('records an item restored without its record (a full disk) as restored, never as purged or freed', async () => {
    const f = await fixture();
    const id = f.report.findings[0]!.id;
    const removed = await removeFindings({ ctx: f.ctx(), rules: [f.rule], report: f.report }, { findingIds: [id], mode: 'quarantine' });
    const fullDisk = { ...realIo, writeFileAtomic: () => Promise.reject(new Error('ENOSPC: no space left on device')) };
    expect((await restoreItems(f.home, removed.runId!, { io: fullDisk })).restored).toEqual([id]);
    expect((await readManifest(f.home, removed.runId!))!.items[0]!.state).toBe('moved');
    const before = await logEvents(f.home);

    const result = await purgeExpired(f.home, (await listRuns(f.home)).manifests, new Date('2030-01-01'));
    expect(result).toEqual({ purged: [], skipped: [{ findingId: id, reason: 'It was restored already' }] });
    expect(await logEvents(f.home)).toEqual(before);
    expect((await readManifest(f.home, removed.runId!))!.items[0]).toMatchObject({ state: 'restored' });
    expect(await exists(path.join(f.target, 'a.bin'))).toBe(true);
  });

  const notTheRecordedObject: [string, (target: string, stored: string) => Promise<void>][] = [
    ['a folder the tool recreated', (target) => writeTree(target, { 'new.bin': 'recreated' })],
    ['a link to where the stored entry was', (target, stored) => symlink(stored, target)],
  ];
  for (const [kind, put] of notTheRecordedObject) {
    it(`purges an item whose stored entry is gone while ${kind} stands at its original place`, async () => {
      const f = await fixture();
      const id = f.report.findings[0]!.id;
      const removed = await removeFindings({ ctx: f.ctx(), rules: [f.rule], report: f.report }, { findingIds: [id], mode: 'quarantine' });
      const stored = storedPath(f.home, removed.runId!, 1);
      await rm(stored, { recursive: true });
      await put(f.target, stored);
      const before = await lstat(f.target);

      const result = await purgeExpired(f.home, (await listRuns(f.home)).manifests, new Date('2030-01-01'));
      expect(result).toEqual({ purged: [id], skipped: [] });
      expect((await readManifest(f.home, removed.runId!))!.items[0]).toMatchObject({ state: 'purged', reason: 'It was already gone from quarantine' });
      // Whatever stands at the original place is not touched.
      const after = await lstat(f.target);
      expect([after.dev, after.ino, after.isSymbolicLink()]).toEqual([before.dev, before.ino, before.isSymbolicLink()]);
    });
  }

  describe('a delete that deleted nothing keeps the item restorable (restore-protected-places FR-006)', () => {
    it('when no part of the stored entry could be deleted', async () => {
      const f = await fixture();
      const id = f.report.findings[0]!.id;
      const removed = await removeFindings({ ctx: f.ctx(), rules: [f.rule], report: f.report }, { findingIds: [id], mode: 'quarantine' });
      const stored = storedPath(f.home, removed.runId!, 1);
      await chmod(path.join(stored, 'sub'), 0o500);
      await chmod(stored, 0o500);
      let result;
      try {
        result = await purgeItems(f.home, removed.runId!, { reason: 'chosen', allowReview: false });
      } finally {
        await chmod(stored, 0o700);
        await chmod(path.join(stored, 'sub'), 0o700);
      }
      expect(result.purged).toEqual([]);
      const notDeleted = expect.stringMatching(/^Not deleted for good: Could not delete .*; it is still in/) as unknown;
      expect(result.skipped).toEqual([expect.objectContaining({ findingId: id, kept: true, reason: notDeleted })]);
      expect((await readManifest(f.home, removed.runId!))!.items[0]).toMatchObject({ state: 'moved' });
      expect(await logEvents(f.home)).toContain('error');
      const restored = await restoreItems(f.home, removed.runId!);
      expect(restored.restored).toEqual([id]);
      expect(await exists(path.join(f.target, 'a.bin'))).toBe(true);
      expect((await readManifest(f.home, removed.runId!))!.items[0]!.reason).toBeUndefined();
    });

    it('when the deleting process could not start', async () => {
      const f = await fixture();
      const id = f.report.findings[0]!.id;
      const removed = await removeFindings({ ctx: f.ctx(), rules: [f.rule], report: f.report }, { findingIds: [id], mode: 'quarantine' });
      setDeleteProcess(() => {
        throw new Error('deleteWorker.js is missing');
      });
      let result;
      try {
        result = await purgeItems(f.home, removed.runId!, { reason: 'chosen', allowReview: false });
      } finally {
        setDeleteProcess(null);
      }
      const notStarted = expect.stringMatching(/could not start \(deleteWorker\.js is missing\)/) as unknown;
      expect(result.skipped[0]).toMatchObject({ kept: true, reason: notStarted });
      expect((await restoreItems(f.home, removed.runId!)).restored).toEqual([id]);
    });

    it('but not when the delete deleted something before it stopped', async () => {
      const f = await fixture();
      const id = f.report.findings[0]!.id;
      const removed = await removeFindings({ ctx: f.ctx(), rules: [f.rule], report: f.report }, { findingIds: [id], mode: 'quarantine' });
      setDeleteProcess(() => {
        let listener: (reply: unknown) => void = () => undefined;
        return {
          send: (request) => {
            setTimeout(() => {
              listener({ id: request.id, ok: false, kind: 'changed', deleted: 1 });
            }, 1);
          },
          onMessage: (l) => {
            listener = l;
            setTimeout(() => {
              l({ ready: true });
            }, 0);
          },
          onExit: () => undefined,
          kill: () => undefined,
        };
      });
      try {
        await purgeItems(f.home, removed.runId!, { reason: 'chosen', allowReview: false });
      } finally {
        setDeleteProcess(null);
      }
      expect((await readManifest(f.home, removed.runId!))!.items[0]).toMatchObject({ state: 'purge-incomplete', reason: FOLDER_CHANGED });
    });
  });

  it('neither purges nor restores an item a move that did not finish left at its staging name, and says where it is (checked-moves FR-003)', async () => {
    const f = await fixture();
    const id = f.report.findings[0]!.id;
    const removed = await removeFindings({ ctx: f.ctx(), rules: [f.rule], report: f.report }, { findingIds: [id], mode: 'quarantine' });
    const runId = removed.runId!;
    // The app stopped between the two steps of a restore: the item stands at the staging name in
    // the folder both ends share (here the home folder).
    const staged = path.join(f.home, `.MacCleaner-restoring-${runId}-1`);
    renameSync(storedPath(f.home, runId, 1), staged);
    const purged = await purgeItems(f.home, runId, { reason: 'chosen', allowReview: false });
    const where = `A move that did not finish left it at ~/.MacCleaner-restoring-${runId}-1; move it back to ~/cache/tool in Finder`;
    expect(purged).toEqual({ purged: [], skipped: [{ findingId: id, reason: where }] });
    expect((await readManifest(f.home, runId))!.items[0]!.state).toBe('moved');
    expect((await restoreItems(f.home, runId)).skipped).toEqual([{ findingId: id, reason: where }]);
    expect(await exists(path.join(staged, 'a.bin'))).toBe(true);
  });

  it('tries a partly purged item again only when asked, and reports progress per item', async () => {
    const f = await fixture();
    const removed = await removeFindings({ ctx: f.ctx(), rules: [f.rule], report: f.report }, { findingIds: [f.report.findings[0]!.id], mode: 'quarantine' });
    const locked = path.join(storedPath(f.home, removed.runId!, 1), 'sub');
    await chmod(locked, 0o500);
    try {
      await purgeItems(f.home, removed.runId!, { reason: 'chosen', allowReview: false });
    } finally {
      await chmod(locked, 0o700);
    }
    expect((await readManifest(f.home, removed.runId!))!.items[0]!.state).toBe('purge-incomplete');
    // The automatic purge does not retry it.
    expect((await purgeItems(f.home, removed.runId!, { reason: 'chosen', allowReview: false })).purged).toEqual([]);
    const progress: unknown[] = [];
    const retried = await purgeItems(f.home, removed.runId!, {
      reason: 'chosen',
      allowReview: true,
      retryIncomplete: true,
      onProgress: (p) => { progress.push(p); },
    });
    expect(retried.purged).toEqual([f.report.findings[0]!.id]);
    expect(progress).toEqual([{ done: 0, total: 1, title: f.report.findings[0]!.title }]);
    expect(await exists(storedPath(f.home, removed.runId!, 1))).toBe(false);
    expect((await readManifest(f.home, removed.runId!))!.items[0]!.reason).toBeUndefined();
  });

  it('deletes nothing outside when the stored entry turns into a link right before the delete starts', async () => {
    const f = await fixture();
    const id = f.report.findings[0]!.id;
    const removed = await removeFindings({ ctx: f.ctx(), rules: [f.rule], report: f.report }, { findingIds: [id], mode: 'quarantine' });
    const stored = storedPath(f.home, removed.runId!, 1);
    const outside = await makeTempDir('mac-cleaner-outside-');
    await writeTree(outside, { 'precious.txt': 'keep me' });
    // After purgeEntry's checks, in the instant before the deleting process starts on it, another
    // program puts a link to an outside folder where the stored entry was.
    setDeleteProcess(() => {
      const real = forkDeleteProcess();
      return {
        ...real,
        send: (request) => {
          renameSync(stored, `${stored}-moved`);
          symlinkSync(outside, stored);
          real.send(request);
        },
      };
    });
    try {
      const result = await purgeItems(f.home, removed.runId!, { reason: 'chosen', allowReview: false });
      // The walk stopped before deleting anything: the item stays restorable (restore-protected-places FR-006).
      expect(result).toEqual({ purged: [], skipped: [{ findingId: id, reason: `Not deleted for good: ${FOLDER_CHANGED}; it is still in Quarantine`, kept: true }] });
    } finally {
      setDeleteProcess(null);
    }
    expect(await readFile(path.join(outside, 'precious.txt'), 'utf8')).toBe('keep me');
    expect((await readManifest(f.home, removed.runId!))!.items[0]).toMatchObject({ state: 'moved', reason: `Not deleted for good: ${FOLDER_CHANGED}; it is still in Quarantine` });
  });

  it('records why when the stored entry is gone but the delete did not finish as asked', async () => {
    const f = await fixture();
    const id = f.report.findings[0]!.id;
    const removed = await removeFindings({ ctx: f.ctx(), rules: [f.rule], report: f.report }, { findingIds: [id], mode: 'quarantine' });
    const stored = storedPath(f.home, removed.runId!, 1);
    // A deleting process that reports a folder changed while the entry vanished (renamed away
    // during the delete): the item is gone, so it is purged, but History keeps the reason.
    setDeleteProcess(() => {
      let listener: (reply: unknown) => void = () => undefined;
      return {
        send: (request) => {
          renameSync(stored, `${stored}-elsewhere`);
          setTimeout(() => {
            listener({ id: request.id, ok: false, kind: 'changed', deleted: 3 });
          }, 1);
        },
        onMessage: (l) => {
          listener = l;
          setTimeout(() => {
            l({ ready: true });
          }, 0);
        },
        onExit: () => undefined,
        kill: () => undefined,
      };
    });
    try {
      expect((await purgeItems(f.home, removed.runId!, { reason: 'chosen', allowReview: false })).purged).toEqual([id]);
    } finally {
      setDeleteProcess(null);
    }
    expect((await readManifest(f.home, removed.runId!))!.items[0]).toMatchObject({ state: 'purged', reason: FOLDER_CHANGED });
    const purgeLine = (await readFile(actionLogFile(f.home), 'utf8')).trim().split('\n').map((l) => JSON.parse(l) as Record<string, unknown>)
      .find((l) => l['event'] === 'purge');
    expect(purgeLine).toMatchObject({ reason: FOLDER_CHANGED });
  });

  it('returns empty for a malformed run ID instead of throwing', async () => {
    const f = await fixture();
    await expect(purgeItems(f.home, '../x', { reason: 'chosen', allowReview: true })).resolves.toEqual({ purged: [], skipped: [] });
  });

  it('keeps an item restorable when the purge refuses before deleting (a stored link, restore-protected-places FR-015)', async () => {
    const f = await fixture();
    const id = f.report.findings[0]!.id;
    const removed = await removeFindings({ ctx: f.ctx(), rules: [f.rule], report: f.report }, { findingIds: [id], mode: 'quarantine' });
    const stored = storedPath(f.home, removed.runId!, 1);
    renameSync(stored, `${stored}-real`);
    symlinkSync(`${stored}-real`, stored);
    const result = await purgeItems(f.home, removed.runId!, { reason: 'chosen', allowReview: false });
    // The real path is outside the run now, so the first refusal says so; nothing is deleted.
    const refused = expect.stringMatching(/^Not deleted for good: Refused to purge.*; it is still in Q/) as unknown;
    expect(result).toEqual({ purged: [], skipped: [{ findingId: id, reason: refused, kept: true }] });
    expect((await readManifest(f.home, removed.runId!))!.items[0]!.state).toBe('moved');
    expect(await exists(path.join(`${stored}-real`, 'a.bin'))).toBe(true);
  });

  it('refuses to purge anything outside the quarantine', async () => {
    const f = await fixture();
    await removeFindings({ ctx: f.ctx(), rules: [f.rule], report: f.report }, { findingIds: [f.report.findings[0]!.id], mode: 'quarantine' });
    await expect(purgeEntry(f.home, path.join(f.home, 'cache/keep.txt'))).rejects.toThrow(/not inside the quarantine/);
    expect(await exists(path.join(f.home, 'cache/keep.txt'))).toBe(true);
  });
});

describe('purge records', () => {
  async function logLines(home: string): Promise<Record<string, unknown>[]> {
    return (await readFile(actionLogFile(home), 'utf8')).trim().split('\n').map((line) => JSON.parse(line) as Record<string, unknown>);
  }

  it('logs a request line with the reason, the free space before and after, and where it came from', async () => {
    const f = await fixture();
    const removed = await removeFindings({ ctx: f.ctx(), rules: [f.rule], report: f.report }, { findingIds: [f.report.findings[0]!.id], mode: 'quarantine' });
    setLogSource('cli');
    try {
      await purgeItems(f.home, removed.runId!, { reason: 'chosen', allowReview: false });
    } finally {
      setLogSource(null);
    }
    const lines = await logLines(f.home);
    const request = lines.findLast((e) => e['event'] === 'request');
    const purge = lines.find((e) => e['event'] === 'purge');
    expect(request).toMatchObject({ reason: 'purge: chosen', count: 1, source: 'cli' });
    expect(purge).toMatchObject({ purgedBy: 'chosen', source: 'cli' });
    expect(typeof purge?.['freeBefore']).toBe('number');
    expect(typeof purge?.['freeAfter']).toBe('number');
    // Lines written before a source is set carry none.
    expect(lines.find((e) => e['event'] === 'quarantine')?.['source']).toBeUndefined();
  });

  it('passes over Review items in the automatic purge without writing a purge request for them', async () => {
    const f = await fixture('review');
    const id = f.report.findings[0]!.id;
    await removeFindings(
      { ctx: f.ctx(), rules: [f.rule], report: f.report, retentionDays: 30 },
      { findingIds: [id], mode: 'quarantine', confirmation: { typed: 'delete', acknowledged: [id] } },
    );
    const before = await logLines(f.home);
    const expired = await purgeExpired(f.home, (await listRuns(f.home)).manifests, new Date('2027-02-01T00:00:00Z'));
    expect(expired.purged).toEqual([]);
    expect(expired.skipped.map((s) => s.findingId)).toEqual([id]);
    expect(expired.skipped[0]!.reason).toMatch(/only when you confirm/);
    expect(await logLines(f.home)).toEqual(before);
  });

  it('counts only the items it purges in the request line and the progress', async () => {
    const f = await fixture();
    const id = f.report.findings[0]!.id;
    const removed = await removeFindings({ ctx: f.ctx(), rules: [f.rule], report: f.report }, { findingIds: [id], mode: 'quarantine' });
    const runId = removed.runId!;
    // A run holding a Safe item and a Needs review item, as a restore that moved something aside leaves it.
    const manifest = (await readManifest(f.home, runId))!;
    manifest.items.push({ ...manifest.items[0]!, n: 2, findingId: 'test/review:other', list: 'review' });
    await writeManifest(f.home, manifest, realIo);
    await writeFile(storedPath(f.home, runId, 2), 'made after the removal');
    const progress: unknown[] = [];
    const result = await purgeItems(f.home, runId, {
      reason: 'retention',
      allowReview: false,
      onProgress: (p) => {
        progress.push(p);
      },
    });
    expect(result.purged).toEqual([id]);
    expect(result.skipped.map((s) => s.findingId)).toEqual(['test/review:other']);
    expect(progress).toEqual([{ done: 0, total: 1, title: f.report.findings[0]!.title }]);
    expect((await logLines(f.home)).findLast((e) => e['event'] === 'request')).toMatchObject({ reason: 'purge: retention', count: 1 });
    expect(await exists(storedPath(f.home, runId, 2))).toBe(true);
  });

  it('never marks a partly purged item purged while its entry is at a held name the record lost (RR3-1)', async () => {
    const f = await fixture();
    const removed = await removeFindings({ ctx: f.ctx(), rules: [f.rule], report: f.report }, { findingIds: [f.report.findings[0]!.id], mode: 'quarantine' });
    const runId = removed.runId!;
    const manifest = (await readManifest(f.home, runId))!;
    manifest.items[0]!.state = 'purge-incomplete';
    await writeManifest(f.home, manifest, realIo);
    const held = path.join(runDir(f.home, runId), 'items', '.MacCleaner-held-0123456789abcdef');
    await rename(storedPath(f.home, runId, 1), held);
    expect(await repairVanished(f.home)).toEqual([]);
    const record = (await readManifest(f.home, runId))!.items[0]!;
    expect(record.state).toBe('purge-incomplete');
    expect(record.storedName).toBe('.MacCleaner-held-0123456789abcdef');
    expect(await exists(held)).toBe(true);
  });

  it('marks a partly purged item purged only when its quarantine entry is gone, and deletes nothing', async () => {
    const f = await fixture();
    const removed = await removeFindings({ ctx: f.ctx(), rules: [f.rule], report: f.report }, { findingIds: [f.report.findings[0]!.id], mode: 'quarantine' });
    const runId = removed.runId!;
    const manifest = (await readManifest(f.home, runId))!;
    manifest.items[0]!.state = 'purge-incomplete';
    await writeManifest(f.home, manifest, realIo);
    // Still there: left alone.
    expect(await repairVanished(f.home)).toEqual([]);
    expect((await readManifest(f.home, runId))!.items[0]!.state).toBe('purge-incomplete');
    expect(await exists(storedPath(f.home, runId, 1))).toBe(true);
    // Gone (deleted outside the app, or by an interrupted purge): recorded as purged.
    await rm(storedPath(f.home, runId, 1), { recursive: true, force: true });
    expect(await repairVanished(f.home)).toEqual([manifest.items[0]!.findingId]);
    const after = (await readManifest(f.home, runId))!.items[0]!;
    expect(after.state).toBe('purged');
    expect(after.reason).toMatch(/already gone/);
    expect((await logLines(f.home)).at(-1)).toMatchObject({ event: 'purge', runId });
  });
});
