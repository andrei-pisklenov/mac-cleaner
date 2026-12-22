import { mkdirSync, renameSync, symlinkSync, writeFileSync } from 'node:fs';
import { lstat, mkdir, readdir, readFile, symlink, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { dataFileHooks } from './data-files.ts';
import { removeFindings } from './guard.ts';
import { actionLogFile, listRuns, quarantineRoot, readManifest, realIo, runDir, storedPath } from './journal.ts';
import { purgeExpired } from './purge.ts';
import { exists, fixture } from './test-fixture.ts';
import type { Fixture } from './test-fixture.ts';

describe('damaged manifests', () => {
  type Edit = (manifest: Record<string, unknown> & { items: Record<string, unknown>[] }) => unknown;

  async function damaged(edit: Edit): Promise<{ f: Fixture; runId: string }> {
    const f = await fixture();
    const removed = await removeFindings({ ctx: f.ctx(), rules: [f.rule], report: f.report }, { findingIds: [f.report.findings[0]!.id], mode: 'quarantine' });
    const file = path.join(runDir(f.home, removed.runId!), 'manifest.json');
    const manifest = JSON.parse(await readFile(file, 'utf8')) as Record<string, unknown> & { items: Record<string, unknown>[] };
    await writeFile(file, JSON.stringify(edit(manifest)));
    return { f, runId: removed.runId! };
  }

  it.each([
    ['null', () => null],
    ['a null item', (m: { items: unknown[] }) => ({ ...m, items: [null] })],
    ['an invalid purge date', (m: object) => ({ ...m, purgeAfter: 'soon' })],
    ['an unknown list', (m: { items: object[] }) => ({ ...m, items: [{ ...m.items[0], list: 'whatever' }] })],
    ['an unknown state', (m: { items: object[] }) => ({ ...m, items: [{ ...m.items[0], state: 'gone' }] })],
    ['a missing inode', (m: { items: object[] }) => ({ ...m, items: [{ ...m.items[0], inode: 'x' }] })],
    ['a ".." in an original path', (m: { items: Record<string, unknown>[] }) => (
      { ...m, items: [{ ...m.items[0], originalPath: String(m.items[0]!['originalPath']).replace('/cache/', '/cache/x/../') }] })],
    ['a trailing slash in an original path', (m: { items: Record<string, unknown>[] }) => (
      { ...m, items: [{ ...m.items[0], originalPath: `${String(m.items[0]!['originalPath'])}/` }] })],
  ])('treats a manifest with %s as unrecorded and never purges it', async (_name, edit) => {
    const { f, runId } = await damaged(edit);
    expect(await readManifest(f.home, runId)).toBeNull();
    const runs = await listRuns(f.home);
    expect(runs.unrecorded).toEqual([runId]);
    expect((await purgeExpired(f.home, runs.manifests, new Date('2030-01-01T00:00:00Z'))).purged).toEqual([]);
    expect(await exists(storedPath(f.home, runId, 1))).toBe(true);
  });
});

describe('a link in the journal\'s folders (specs/20261221-122204-data-files-no-links/)', () => {
  const PRECIOUS = 'PRECIOUS DATA';

  async function protectedFile(home: string): Promise<string> {
    const file = path.join(home, 'protected.db');
    await writeFile(file, PRECIOUS);
    return file;
  }

  async function removeOne(f: Fixture): Promise<Awaited<ReturnType<typeof removeFindings>>> {
    return removeFindings({ ctx: f.ctx(), rules: [f.rule], report: f.report }, { findingIds: [f.report.findings[0]!.id], mode: 'quarantine' });
  }

  it('moves nothing when the action log is a link, and never appends to its target', async () => {
    const f = await fixture();
    const target = await protectedFile(f.home);
    await mkdir(path.dirname(actionLogFile(f.home)), { recursive: true });
    await symlink(target, actionLogFile(f.home));
    const result = await removeOne(f);
    expect(result.aborted).toContain('Could not write the quarantine journal or the action log, so nothing was removed');
    expect(result.aborted).toContain('~/Library/Logs/MacCleaner/actions.jsonl is a link');
    expect(await readFile(target, 'utf8')).toBe(PRECIOUS);
    expect(await exists(f.target)).toBe(true);
  });

  it('moves nothing when the quarantine folder is a link, and creates nothing where it points', async () => {
    const f = await fixture();
    const outside = path.join(f.home, 'outside');
    // A run-like folder where the link points: listed through the link it would show as unrecorded.
    await mkdir(path.join(outside, '20261201-120000Z-elsewhere'), { recursive: true });
    await mkdir(path.dirname(quarantineRoot(f.home)), { recursive: true });
    await symlink(outside, quarantineRoot(f.home));
    const result = await removeOne(f);
    expect(result.aborted).toContain('nothing was removed');
    expect(await readdir(outside)).toEqual(['20261201-120000Z-elsewhere']);
    expect(await exists(f.target)).toBe(true);
    expect(await listRuns(f.home)).toEqual({ manifests: [], unrecorded: [] });
  });

  it('creates nothing where a linked MacCleaner folder points, and moves nothing', async () => {
    const f = await fixture();
    const outside = path.join(f.home, 'outside');
    await mkdir(outside);
    await mkdir(path.join(f.home, 'Library/Application Support'), { recursive: true });
    await symlink(outside, path.join(f.home, 'Library/Application Support/MacCleaner'));
    const result = await removeOne(f);
    expect(result.aborted).toContain('nothing was removed');
    expect(await readdir(outside)).toEqual([]);
    expect(await exists(f.target)).toBe(true);
  });

  describe('when the quarantine folder is swapped for a link after it was checked', () => {
    afterEach(() => {
      delete dataFileHooks.afterLook;
    });

    it('makes the run folder in its own quarantine folder, never where the link points', async () => {
      const f = await fixture();
      const outside = path.join(f.home, 'outside');
      await mkdir(outside);
      const root = quarantineRoot(f.home);
      let looks = 0;
      dataFileHooks.afterLook = (folder) => {
        // The second look at the quarantine folder is the walk that makes the run folder.
        if (folder === root && ++looks === 2) {
          renameSync(root, `${root}-moved`);
          symlinkSync(outside, root);
        }
      };
      const result = await removeOne(f);
      expect(result.aborted).toContain('nothing was removed');
      expect(await readdir(outside)).toEqual([]);
      expect(await readdir(`${root}-moved`)).toHaveLength(1);
      expect(await exists(f.target)).toBe(true);
    });

    it('makes the items folder in its own run folder, and takes nothing back through the link', async () => {
      const f = await fixture();
      const outside = path.join(f.home, 'outside');
      await mkdir(outside);
      const root = quarantineRoot(f.home);
      let swapped = false;
      dataFileHooks.afterLook = (folder) => {
        // The new run folder, looked at on the way to its items folder: its twin, with a manifest,
        // is planted where the link will point, then the quarantine folder is swapped.
        if (!swapped && path.dirname(folder) === root) {
          swapped = true;
          mkdirSync(path.join(outside, path.basename(folder), 'items'), { recursive: true });
          writeFileSync(path.join(outside, path.basename(folder), 'manifest.json'), PRECIOUS);
          renameSync(root, `${root}-moved`);
          symlinkSync(outside, root);
        }
      };
      const noJournal = { ...realIo, writeFileAtomic: () => Promise.reject(new Error('ENOSPC: no space left on device')) };
      const result = await removeFindings(
        { ctx: f.ctx(), rules: [f.rule], report: f.report, io: noJournal },
        { findingIds: [f.report.findings[0]!.id], mode: 'quarantine' },
      );
      expect(result.aborted).toContain('nothing was removed');
      const [runId] = await readdir(outside);
      expect(await readFile(path.join(outside, runId!, 'manifest.json'), 'utf8')).toBe(PRECIOUS);
      expect(await readdir(path.join(outside, runId!))).toEqual(['items', 'manifest.json']);
      expect(await exists(path.join(`${root}-moved`, runId!, 'items'))).toBe(true);
    });
  });

  it('never writes a manifest through a link at its name', async () => {
    const f = await fixture();
    const target = await protectedFile(f.home);
    const runId = '20261201-120000Z-linked';
    const manifest = path.join(runDir(f.home, runId), 'manifest.json');
    await mkdir(path.join(runDir(f.home, runId), 'items'), { recursive: true });
    await symlink(target, manifest);
    await expect(realIo.writeFileAtomic(manifest, '{"manifest":1}')).rejects.toThrow('is a link');
    expect(await readFile(target, 'utf8')).toBe(PRECIOUS);
    expect((await lstat(manifest)).isSymbolicLink()).toBe(true);
  });

  it('reads a run whose manifest is a link as unrecorded, even when the link points to a valid manifest', async () => {
    const f = await fixture();
    const removed = await removeOne(f);
    const valid = JSON.parse(await readFile(path.join(runDir(f.home, removed.runId!), 'manifest.json'), 'utf8')) as Record<string, unknown>;
    const runId = '20261201-120000Z-linked';
    const elsewhere = path.join(f.home, 'forged.json');
    await writeFile(elsewhere, JSON.stringify({ ...valid, runId }));
    await mkdir(path.join(runDir(f.home, runId), 'items'), { recursive: true });
    await symlink(elsewhere, path.join(runDir(f.home, runId), 'manifest.json'));
    expect(await readManifest(f.home, runId)).toBeNull();
    expect((await listRuns(f.home)).unrecorded).toEqual([runId]);
  });

  it('reads a run folder that is a link as unrecorded', async () => {
    const f = await fixture();
    const removed = await removeOne(f);
    const runId = '20261201-120000Z-linked';
    await symlink(runDir(f.home, removed.runId!), runDir(f.home, runId));
    expect(await readManifest(f.home, runId)).toBeNull();
    expect(await readManifest(f.home, removed.runId!)).not.toBeNull();
  });
});
