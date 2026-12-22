import { link, lstat, mkdir, readdir, readFile, rename, rm, symlink, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { describe, expect, it, vi } from 'vitest';

import { makeTempDir, writeTree } from '../testing/fixture.ts';
import { removeFindings } from './guard.ts';
import { APP_REMOVAL_RULE_ID, listRuns, readManifest, realIo, runDir, storedPath, writeManifest } from './journal.ts';
import { purgeItems } from './purge.ts';
import { restoreItems, restorePreview, secondNameProblem } from './restore.ts';
import type { MoveOutcome } from './moves.ts';
import { exists, fixture, logLines, writeLegacyRun } from './test-fixture.ts';
import type { Fixture } from './test-fixture.ts';

/** Runs right before the next moveChecked calls, one hook per call: a program acting in that instant. */
/** Returns nothing to let the real move run, or an outcome that stands in for it. */
type MoveHook = (move: { from: string; to: string; staging: string }) => Promise<unknown>;
const beforeMove: MoveHook[] = [];

vi.mock('./moves.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('./moves.ts')>();
  return {
    ...real,
    moveChecked: async (...args: Parameters<typeof real.moveChecked>): ReturnType<typeof real.moveChecked> => {
      // A hook may also stand in for the move's outcome (a move that stopped halfway).
      const standIn = await beforeMove.shift()?.(args[1]) as MoveOutcome | undefined;
      return standIn ?? real.moveChecked(...args);
    },
  };
});

describe('restoreItems', () => {
  /** Quarantines the fixture's Safe item and returns the run's ID. */
  async function quarantined(f: Fixture): Promise<string> {
    const removed = await removeFindings({ ctx: f.ctx(), rules: [f.rule], report: f.report }, { findingIds: [f.report.findings[0]!.id], mode: 'quarantine' });
    return removed.runId!;
  }

  /** The entries of a run folder's items/, to show that nothing was added to the quarantine. */
  const storedNames = async (home: string, runId: string): Promise<string[]> => (await readdir(path.join(runDir(home, runId), 'items'))).sort();

  const blockers: [string, (target: string, home: string) => Promise<void>][] = [
    ['a folder', (target) => writeTree(target, { 'recreated.bin': 'new cache' })],
    ['a file', (target) => writeFile(target, 'a file now')],
    ['a link that points nowhere', (target, home) => symlink(path.join(home, 'nowhere'), target)],
  ];
  for (const [kind, block] of blockers) {
    it(`leaves ${kind} at the original place as it is and skips the item`, async () => {
      const f = await fixture();
      const runId = await quarantined(f);
      await block(f.target, f.home);
      const before = await lstat(f.target);
      const result = await restoreItems(f.home, runId);
      expect(result).toEqual({
        restored: [],
        skipped: [{ findingId: f.report.findings[0]!.id, reason: 'Something now stands at its original place (~/cache/tool); move it away, then restore again.' }],
      });
      const after = await lstat(f.target);
      expect([after.dev, after.ino, after.mtimeMs]).toEqual([before.dev, before.ino, before.mtimeMs]);
      expect((await readManifest(f.home, runId))!.items.map((i) => [i.origin, i.state])).toEqual([['removal', 'moved']]);
      expect(await storedNames(f.home, runId)).toEqual(['1']);
      const lines = await logLines(f.home);
      expect(lines.at(-1)).toMatchObject({ event: 'skip', runId, path: '~/cache/tool', reason: expect.stringMatching(/^Something now stands/) as unknown });
      expect(lines.filter((l) => l['event'] === 'error')).toEqual([]);
    });
  }

  it('restores the item once what stood at its place was moved away', async () => {
    const f = await fixture();
    const runId = await quarantined(f);
    await writeTree(f.home, { 'cache/tool/recreated.bin': 'new cache' });
    expect((await restoreItems(f.home, runId)).restored).toEqual([]);
    await rename(f.target, path.join(f.home, 'cache/tool-recreated'));
    expect((await restoreItems(f.home, runId)).restored).toEqual([f.report.findings[0]!.id]);
    expect(await readdir(f.target)).toEqual(expect.arrayContaining(['a.bin', 'sub']));
    expect(await exists(path.join(f.home, 'cache/tool-recreated/recreated.bin'))).toBe(true);
  });

  it('never moves an existing folder that a written run names as an original place', async () => {
    const f = await fixture();
    // Another program wrote a run whose record names ~/cache/tool, with a stored entry matching it.
    const run = await writeLegacyRun(f.home, f.target, 'moved');
    const before = await lstat(f.target);
    const result = await restoreItems(f.home, run.runId);
    expect(result.restored).toEqual([]);
    expect(result.skipped.map((s) => s.reason)).toEqual(['Something now stands at its original place (~/cache/tool); move it away, then restore again.']);
    expect((await lstat(f.target)).ino).toBe(before.ino);
    expect(await readdir(f.target)).toEqual(expect.arrayContaining(['a.bin', 'sub']));
    expect(await storedNames(f.home, run.runId)).toEqual(['1', '2']);
    expect((await readManifest(f.home, run.runId))!.items.map((i) => i.state)).toEqual(['moved', 'moved']);
  });

  it('restores a "replaced on restore" entry named by itself once its place is free', async () => {
    const f = await fixture();
    // The removal item was restored earlier and stands at ~/cache/tool.
    const run = await writeLegacyRun(f.home, f.target, 'restored');
    const blocked = await restoreItems(f.home, run.runId, { items: [2] });
    expect(blocked).toEqual({
      restored: [],
      skipped: [{ findingId: run.replaced.findingId, reason: 'Something now stands at its original place (~/cache/tool); move it away, then restore again.' }],
    });
    expect(await exists(path.join(f.target, 'a.bin'))).toBe(true);
    await rename(f.target, path.join(f.home, 'cache/tool-moved-away'));
    expect((await restoreItems(f.home, run.runId, { items: [2] })).restored).toEqual([run.replaced.findingId]);
    expect(await readdir(f.target)).toEqual(['replaced.bin']);
  });

  it('leaves every place as the first restore put it when a run is restored twice', async () => {
    const f = await fixture();
    const runId = await quarantined(f);
    expect((await restoreItems(f.home, runId)).restored).toHaveLength(1);
    const first = await lstat(f.target);
    expect(await restoreItems(f.home, runId)).toEqual({ restored: [], skipped: [] });
    expect((await lstat(f.target)).ino).toBe(first.ino);
  });

  it('passes over "replaced on restore" entries when a whole run is restored, however often', async () => {
    const f = await fixture();
    const restoredRun = await writeLegacyRun(f.home, f.target, 'restored');
    const before = await lstat(f.target);
    for (let i = 0; i < 2; i += 1) {
      expect(await restoreItems(f.home, restoredRun.runId)).toEqual({ restored: [], skipped: [] });
    }
    expect((await lstat(f.target)).ino).toBe(before.ino);
    expect((await readManifest(f.home, restoredRun.runId))!.items.map((i) => i.state)).toEqual(['restored', 'moved']);
  });

  it('takes only the removal item back when a run with a "replaced on restore" entry is restored as a whole', async () => {
    const f = await fixture();
    const place = path.join(f.home, 'cache', 'legacy');
    const run = await writeLegacyRun(f.home, place, 'moved');
    expect(await restoreItems(f.home, run.runId)).toEqual({ restored: [run.removal.findingId], skipped: [] });
    expect(await readdir(place)).toEqual(['removed.bin']);
    expect(await restoreItems(f.home, run.runId)).toEqual({ restored: [], skipped: [] });
    expect(await readdir(place)).toEqual(['removed.bin']);
    expect((await readManifest(f.home, run.runId))!.items.map((i) => i.state)).toEqual(['restored', 'moved']);
    expect(await storedNames(f.home, run.runId)).toEqual(['2']);
  });

  it('refuses to restore through a folder that became a link', async () => {
    const f = await fixture();
    const removed = await removeFindings({ ctx: f.ctx(), rules: [f.rule], report: f.report }, { findingIds: [f.report.findings[0]!.id], mode: 'quarantine' });
    const outside = await makeTempDir('mac-cleaner-outside-');
    await rename(path.join(f.home, 'cache'), path.join(f.home, 'cache-old'));
    await symlink(outside, path.join(f.home, 'cache'));
    const result = await restoreItems(f.home, removed.runId!);
    expect(result.skipped[0]!.reason).toMatch(/link/);
    expect(await readdir(outside)).toEqual([]);
  });

  it('does not trust a tampered manifest', async () => {
    const f = await fixture();
    const removed = await removeFindings({ ctx: f.ctx(), rules: [f.rule], report: f.report }, { findingIds: [f.report.findings[0]!.id], mode: 'quarantine' });
    const file = path.join(runDir(f.home, removed.runId!), 'manifest.json');
    const manifest = JSON.parse(await readFile(file, 'utf8')) as { items: { originalPath: string }[] };
    manifest.items[0]!.originalPath = path.join(f.home, 'Library/Keychains/login.keychain-db');
    await writeFile(file, JSON.stringify(manifest));
    expect(await readManifest(f.home, removed.runId!)).toBeNull();
    expect((await restoreItems(f.home, removed.runId!)).restored).toEqual([]);
    expect((await listRuns(f.home)).unrecorded).toEqual([removed.runId]);
  });

  it('does not trust an original path with ".." that a link would send elsewhere', async () => {
    const f = await fixture();
    const removed = await removeFindings({ ctx: f.ctx(), rules: [f.rule], report: f.report }, { findingIds: [f.report.findings[0]!.id], mode: 'quarantine' });
    const outside = await makeTempDir('mac-cleaner-outside-');
    await writeTree(outside, { 'deep/.keep': '' });
    await symlink(path.join(outside, 'deep'), path.join(f.home, 'cache', 'link'));
    const file = path.join(runDir(f.home, removed.runId!), 'manifest.json');
    const manifest = JSON.parse(await readFile(file, 'utf8')) as { items: { originalPath: string }[] };
    // Reads as ~/cache/tool by name; the kernel would put it at <outside>/tool.
    manifest.items[0]!.originalPath = `${f.home}/cache/link/../tool`;
    await writeFile(file, JSON.stringify(manifest));
    expect(await readManifest(f.home, removed.runId!)).toBeNull();
    expect((await restoreItems(f.home, removed.runId!)).restored).toEqual([]);
    expect(await readdir(outside)).toEqual(['deep']);
  });

  it('returns empty for a malformed run ID instead of throwing', async () => {
    const f = await fixture();
    await expect(restoreItems(f.home, '../x')).resolves.toEqual({ restored: [], skipped: [] });
  });

  it('says why a ticked item that is already gone is not restored', async () => {
    const f = await fixture();
    const removed = await removeFindings({ ctx: f.ctx(), rules: [f.rule], report: f.report }, { findingIds: [f.report.findings[0]!.id], mode: 'quarantine' });
    await purgeItems(f.home, removed.runId!, { reason: 'chosen', allowReview: false });
    const result = await restoreItems(f.home, removed.runId!, { items: [1] });
    expect(result.restored).toEqual([]);
    expect(result.skipped[0]!.reason).toMatch(/already deleted for good/);
    // Restoring a whole run stays quiet about what is long gone.
    expect((await restoreItems(f.home, removed.runId!)).skipped).toEqual([]);
  });

  it('logs a skip line, never an error line, for a stored entry that is gone or not the one moved', async () => {
    const f = await fixture();
    const runId = await quarantined(f);
    const stored = path.join(runDir(f.home, runId), 'items', '1');
    await rename(stored, `${stored}-elsewhere`);
    const gone = await restoreItems(f.home, runId);
    expect(gone.skipped).toEqual([{ findingId: f.report.findings[0]!.id, reason: 'It is no longer in quarantine' }]);
    await writeTree(stored, { 'other.bin': 'not what was moved' });
    const swapped = await restoreItems(f.home, runId);
    expect(swapped.skipped[0]!.reason).toBe('The quarantined item is not the one that was moved');
    const lines = await logLines(f.home);
    expect(lines.filter((l) => l['event'] === 'error')).toEqual([]);
    expect(lines.slice(-2).map((l) => l['event'])).toEqual(['skip', 'skip']);
  });

  it('creates missing folders on the way back one at a time, and leaves none behind when the move is refused', async () => {
    const home = await makeTempDir('mac-cleaner-home-');
    const original = path.join(home, 'a', 'b', 'tool');
    const legacy = await writeLegacyRun(home, original, 'moved');
    const restored = await restoreItems(home, legacy.runId);
    expect(restored.restored).toEqual([legacy.removal.findingId]);
    expect(await exists(path.join(original, 'removed.bin'))).toBe(true);

    // The stored entry is now a link that carries the recorded identity: the move refuses it
    // after the folders were made, and the folders go again.
    const other = await makeTempDir('mac-cleaner-home-');
    const run = await writeLegacyRun(other, path.join(other, 'a', 'b', 'tool'), 'moved');
    const stored = path.join(runDir(other, run.runId), 'items', '1');
    await rm(stored, { recursive: true });
    await symlink(path.join(other, 'nowhere'), stored);
    const linkStats = await lstat(stored);
    const file = path.join(runDir(other, run.runId), 'manifest.json');
    const manifest = JSON.parse(await readFile(file, 'utf8')) as { items: { n: number; device: number; inode: number }[] };
    Object.assign(manifest.items.find((i) => i.n === 1)!, { device: linkStats.dev, inode: linkStats.ino });
    await writeFile(file, JSON.stringify(manifest));
    const refused = await restoreItems(other, run.runId);
    expect(refused.skipped[0]!.reason).toBe('Refused to move a symbolic link');
    expect(await exists(path.join(other, 'a'))).toBe(false);
  });

  // The races while restore makes the missing folders (a folder it made replaced by another, one
  // someone else made in the meantime, a folder on the way that became a link) happen inside the
  // move's process: move-walk.test.ts covers them (checked-moves FR-006).

  it('logs every item it passes over as a skip line, and a run without a record as an abort line', async () => {
    const f = await fixture();
    const removed = await removeFindings({ ctx: f.ctx(), rules: [f.rule], report: f.report }, { findingIds: [f.report.findings[0]!.id], mode: 'quarantine' });
    const runId = removed.runId!;
    expect((await restoreItems(f.home, runId)).restored).toHaveLength(1);
    // Asked for again by number: already restored, so it is passed over and History says why.
    const again = await restoreItems(f.home, runId, { items: [1] });
    expect(again.skipped).toHaveLength(1);
    await restoreItems(f.home, '20990101-000000Z-nothin');
    const lines = await logLines(f.home);
    expect(lines.at(-2)).toMatchObject({ event: 'skip', runId, findingId: f.report.findings[0]!.id, path: '~/cache/tool', reason: expect.stringMatching(/already restored/) as unknown });
    expect(lines.at(-1)).toMatchObject({ event: 'abort', runId: '20990101-000000Z-nothin', reason: 'Nothing to restore: the run has no valid record' });
  });
});

describe('restoreItems and places macOS protects (restore-protected-places)', () => {
  interface OneItemRun {
    home: string;
    runId: string;
    stored: string;
    original: string;
  }

  /** Makes `folder` (relative to the home) before the run is written. */
  const withFolder = (folder: string) => async (h: string): Promise<void> => {
    await mkdir(path.join(h, folder), { recursive: true });
  };

  /** A run with one stored folder whose record names `originalRel` and `ruleId`, as a removal or a forger writes it. */
  async function oneItemRun(
    originalRel: string,
    ruleId: string,
    prepare: (home: string) => Promise<void> = () => Promise.resolve(),
  ): Promise<OneItemRun> {
    const home = await makeTempDir('mac-cleaner-home-');
    await prepare(home);
    const runId = '20261221-120000Z-protec';
    const stored = storedPath(home, runId, 1);
    await writeTree(stored, { 'data.bin': 'stored' });
    const stats = await lstat(stored);
    const original = path.join(home, originalRel);
    await writeManifest(home, {
      version: 1,
      runId,
      createdAt: '2026-12-21T12:00:00.000Z',
      purgeAfter: '2099-01-01T00:00:00.000Z',
      mode: 'quarantine',
      items: [{
        n: 1,
        findingId: `${ruleId}:x`,
        ruleId,
        ruleVersion: 1,
        list: 'review',
        title: 'x',
        originalPath: original,
        kind: 'folder',
        bytes: 4096,
        device: stats.dev,
        inode: stats.ino,
        state: 'moved',
        origin: 'removal',
      }],
    }, realIo);
    return { home, runId, stored, original };
  }

  it('skips the reviewer\'s forged deep path in another app\'s container: nothing created, the entry stays', async () => {
    const forged = 'Library/Containers/com.example.sandboxed/Data/Library/Preferences/com.example.sandboxed.plist';
    for (const ruleId of ['app-caches/unnamed', 'app-leftovers/containers']) {
      const { home, runId, stored } = await oneItemRun(forged, ruleId);
      const result = await restoreItems(home, runId);
      expect(result.restored).toEqual([]);
      expect(result.skipped[0]!.reason).toMatch(/^Its original place is in a folder macOS protects \(~\/Library\/Con/);
      expect(await exists(path.join(home, 'Library/Containers'))).toBe(false);
      expect(await exists(path.join(stored, 'data.bin'))).toBe(true);
      expect((await logLines(home)).at(-1)).toMatchObject({ event: 'skip', runId });
    }
  });

  it('skips a free place in Safari for a cache rule', async () => {
    const { home, runId } = await oneItemRun('Library/Safari/x', 'app-caches/unnamed', withFolder('Library/Safari'));
    expect((await restoreItems(home, runId)).skipped[0]!.reason).toMatch(/~\/Library\/Safari/);
    expect(await readdir(path.join(home, 'Library/Safari'))).toEqual([]);
  });

  it('never creates a folder inside or as a protected place', async () => {
    const { home, runId } = await oneItemRun('Library/Containers/com.example.app', 'app-leftovers/containers');
    const reason = (await restoreItems(home, runId)).skipped[0]!.reason;
    expect(reason).toMatch(/^The folder it belongs in is gone from a folder macOS protects \(~\/Library\/Containers\)/);
    expect(await exists(path.join(home, 'Library/Containers'))).toBe(false);
    const docs = await oneItemRun('Documents/proj/node_modules', 'project-artifacts/node-modules', withFolder('Documents'));
    const docsReason = (await restoreItems(docs.home, docs.runId)).skipped[0]!.reason;
    expect(docsReason).toMatch(/~\/Documents\); Mac Cleaner does not create folders there$/);
    expect(await readdir(path.join(docs.home, 'Documents'))).toEqual([]);
  });

  it('still restores a container leftover, Remove app\'s container, an iPhone backup, node_modules in ~/Documents and an installer in ~/Downloads', async () => {
    const cases: [string, string, string][] = [
      ['Library/Containers/com.example.gone', 'app-leftovers/containers', 'Library/Containers'],
      ['Library/Containers/com.example.removed', APP_REMOVAL_RULE_ID, 'Library/Containers'],
      ['Library/Application Support/MobileSync/Backup/00008030-0000', 'backups/ios-old', 'Library/Application Support/MobileSync/Backup'],
      ['Documents/proj/node_modules', 'project-artifacts/node-modules', 'Documents/proj'],
      ['Downloads/Setup.pkg', 'downloads/installers', 'Downloads'],
    ];
    for (const [rel, ruleId, folder] of cases) {
      const { home, runId, original } = await oneItemRun(rel, ruleId, withFolder(folder));
      // Into a protected place only once the user confirmed that item (FR-011).
      const { asking } = await restorePreview(home, runId);
      expect((await restoreItems(home, runId, { confirmed: asking })).restored, rel).toEqual([`${ruleId}:x`]);
      expect(await exists(path.join(original, 'data.bin'))).toBe(true);
    }
  });
});

describe('restoring into a protected place asks first (restore-protected-places FR-010, FR-011)', () => {
  /** A run of two folders: one from ~/Documents/proj (protected), one from ~/Library/Caches (not). */
  async function mixedRun(): Promise<{ home: string; runId: string }> {
    const home = await makeTempDir('mac-cleaner-home-');
    await mkdir(path.join(home, 'Documents/proj'), { recursive: true });
    await mkdir(path.join(home, 'Library/Caches'), { recursive: true });
    const runId = '20261221-130000Z-asking';
    const items = [];
    for (const [n, rel, ruleId] of [[1, 'Documents/proj/node_modules', 'project-artifacts/node-modules'], [2, 'Library/Caches/tool', 'app-caches/unnamed']] as const) {
      await writeTree(storedPath(home, runId, n), { 'data.bin': 'stored' });
      const stats = await lstat(storedPath(home, runId, n));
      items.push({
        n,
        findingId: `${ruleId}:${String(n)}`,
        ruleId,
        ruleVersion: 1,
        list: 'review' as const,
        title: `Item ${String(n)}`,
        originalPath: path.join(home, rel),
        kind: 'folder' as const,
        bytes: 4096,
        device: stats.dev,
        inode: stats.ino,
        state: 'moved' as const,
        origin: 'removal' as const,
      });
    }
    await writeManifest(home, { version: 1, runId, createdAt: '2026-12-21T13:00:00.000Z', purgeAfter: '2099-01-01T00:00:00.000Z', mode: 'quarantine', items }, realIo);
    return { home, runId };
  }

  it('lists only the protected item, with its ~ path, and moves nothing', async () => {
    const { home, runId } = await mixedRun();
    expect(await restorePreview(home, runId)).toEqual({
      asking: [{ n: 1, title: 'Item 1', path: '~/Documents/proj/node_modules', token: expect.stringMatching(/^[0-9a-f]{64}$/) as unknown }],
      others: [2],
    });
    expect(await restorePreview(home, runId, { items: [2] })).toEqual({ asking: [], others: [2] });
    expect(await exists(storedPath(home, runId, 1))).toBe(true);
  });

  it('skips the protected item without a confirmation, as the command line does, and restores the other', async () => {
    const { home, runId } = await mixedRun();
    const result = await restoreItems(home, runId);
    expect(result.restored).toEqual(['app-caches/unnamed:2']);
    expect(result.skipped).toEqual([{
      findingId: 'project-artifacts/node-modules:1',
      reason: 'It goes back into a folder macOS protects (~/Documents/proj/node_modules); restore it in the app, which asks you first',
    }]);
    expect(await exists(path.join(home, 'Documents/proj/node_modules'))).toBe(false);
  });

  it('never restores a protected item confirmed under another number', async () => {
    const { home, runId } = await mixedRun();
    const token = (await restorePreview(home, runId)).asking[0]!.token;
    const result = await restoreItems(home, runId, { confirmed: [{ n: 2, token }, { n: 7, token }] });
    expect(result.restored).toEqual(['app-caches/unnamed:2']);
    expect(await exists(path.join(home, 'Documents/proj/node_modules'))).toBe(false);
  });

  it('restores the protected item once it is confirmed', async () => {
    const { home, runId } = await mixedRun();
    const { asking } = await restorePreview(home, runId);
    const result = await restoreItems(home, runId, { confirmed: asking });
    expect(result.restored.sort()).toEqual(['app-caches/unnamed:2', 'project-artifacts/node-modules:1']);
    expect(await exists(path.join(home, 'Documents/proj/node_modules/data.bin'))).toBe(true);
  });

  it('never restores to a place the question did not show: a record rewritten since then is skipped (the review\'s MUST-1)', async () => {
    const { home, runId } = await mixedRun();
    const { asking } = await restorePreview(home, runId);
    expect(asking[0]!.path).toBe('~/Documents/proj/node_modules');
    // Another program rewrites the record while the question is open: same number, another place.
    const file = path.join(runDir(home, runId), 'manifest.json');
    const manifest = JSON.parse(await readFile(file, 'utf8')) as { items: { n: number; originalPath: string }[] };
    manifest.items.find((i) => i.n === 1)!.originalPath = path.join(home, 'Documents/proj/.envrc');
    await writeFile(file, JSON.stringify(manifest));
    const result = await restoreItems(home, runId, { confirmed: asking });
    expect(result.skipped).toEqual([{
      findingId: 'project-artifacts/node-modules:1',
      reason: 'It changed since you confirmed it (~/Documents/proj/.envrc); restore it again to see where it goes',
    }]);
    expect(await exists(path.join(home, 'Documents/proj/.envrc'))).toBe(false);
    expect(await exists(path.join(home, 'Documents/proj/node_modules'))).toBe(false);
  });

  it('never restores another stored object put in place after the question, record updated to match (re-review RR-2)', async () => {
    const { home, runId } = await mixedRun();
    const { asking } = await restorePreview(home, runId);
    // Another program swaps the stored entry and writes its identity into the record: same place.
    const stored = storedPath(home, runId, 1);
    await rename(stored, `${stored}-old`);
    await writeTree(stored, { 'planted.bin': 'theirs' });
    const swapped = await lstat(stored);
    const file = path.join(runDir(home, runId), 'manifest.json');
    const manifest = JSON.parse(await readFile(file, 'utf8')) as { items: { n: number; device: number; inode: number }[] };
    Object.assign(manifest.items.find((i) => i.n === 1)!, { device: swapped.dev, inode: swapped.ino });
    await writeFile(file, JSON.stringify(manifest));
    const result = await restoreItems(home, runId, { confirmed: asking });
    expect(result.skipped).toEqual([{
      findingId: 'project-artifacts/node-modules:1',
      reason: 'It changed since you confirmed it (~/Documents/proj/node_modules); restore it again to see where it goes',
    }]);
    expect(await exists(path.join(home, 'Documents/proj/node_modules'))).toBe(false);
  });

  it('does not list an item restore would refuse anyway', async () => {
    const { home, runId } = await mixedRun();
    await mkdir(path.join(home, 'Documents/proj/node_modules'));
    expect(await restorePreview(home, runId)).toEqual({ asking: [], others: [1, 2] });
  });
});

describe('a restore into a protected place and hard links (the review\'s SHOULD-1)', () => {
  it('refuses a file with a second name, and a folder holding one, with the reason', async () => {
    for (const kind of ['file', 'folder'] as const) {
      const home = await makeTempDir('mac-cleaner-home-');
      await mkdir(path.join(home, 'Documents/proj'), { recursive: true });
      const runId = '20261221-150000Z-linked';
      const stored = storedPath(home, runId, 1);
      if (kind === 'file') {
        await writeTree(path.dirname(stored), { 1: 'user data' });
      } else {
        await writeTree(stored, { 'deep/notes.txt': 'user data' });
      }
      // Another program's second name for the file while it sits in quarantine.
      await link(kind === 'file' ? stored : path.join(stored, 'deep/notes.txt'), path.join(home, 'theirs'));
      const stats = await lstat(stored);
      await writeManifest(home, {
        version: 1,
        runId,
        createdAt: '2026-12-21T15:00:00.000Z',
        purgeAfter: '2099-01-01T00:00:00.000Z',
        mode: 'quarantine',
        items: [{
          n: 1,
          findingId: 'project-artifacts/node-modules:1',
          ruleId: 'project-artifacts/node-modules',
          ruleVersion: 1,
          list: 'review',
          title: 'x',
          originalPath: path.join(home, 'Documents/proj/notes'),
          kind,
          bytes: 1,
          device: stats.dev,
          inode: stats.ino,
          state: 'moved',
          origin: 'removal',
        }],
      }, realIo);
      const { asking } = await restorePreview(home, runId);
      const result = await restoreItems(home, runId, { confirmed: asking });
      expect(result.restored, kind).toEqual([]);
      expect(result.skipped[0]!.reason, kind).toMatch(/^It has more than one name \(a hard link\)/);
      // Refused before anything moved, not taken back after landing.
      expect(result.skipped[0]!.reason, kind).not.toMatch(/went back to Quarantine$/);
      expect(await exists(path.join(home, 'Documents/proj/notes')), kind).toBe(false);
    }
  });
});

describe('a second name made after the check, and volumes inside (re-review RR-1)', () => {
  /** A run with one stored file whose record names ~/Documents/proj/notes; the question was shown. */
  async function linkedRun(): Promise<{ home: string; runId: string; stored: string; asking: Awaited<ReturnType<typeof restorePreview>>['asking'] }> {
    const home = await makeTempDir('mac-cleaner-home-');
    await mkdir(path.join(home, 'Documents/proj'), { recursive: true });
    const runId = '20261221-180000Z-landed';
    const stored = storedPath(home, runId, 1);
    await writeTree(path.dirname(stored), { 1: 'user data' });
    const stats = await lstat(stored);
    await writeManifest(home, {
      version: 1,
      runId,
      createdAt: '2026-12-21T18:00:00.000Z',
      purgeAfter: '2099-01-01T00:00:00.000Z',
      mode: 'quarantine',
      items: [{
        n: 1,
        findingId: 'project-artifacts/node-modules:1',
        ruleId: 'project-artifacts/node-modules',
        ruleVersion: 1,
        list: 'review',
        title: 'x',
        originalPath: path.join(home, 'Documents/proj/notes'),
        kind: 'file',
        bytes: 1,
        device: stats.dev,
        inode: stats.ino,
        state: 'moved',
        origin: 'removal',
      }],
    }, realIo);
    return { home, runId, stored, asking: (await restorePreview(home, runId)).asking };
  }

  it('moves an item back to Quarantine when a second name was made after the check, before the move', async () => {
    const { home, runId, stored, asking } = await linkedRun();
    // After the check, right before the move: another program's second name for the file.
    beforeMove.push(async ({ from }) => {
      await link(from, path.join(home, 'theirs'));
    });
    const result = await restoreItems(home, runId, { confirmed: asking });
    expect(result.restored).toEqual([]);
    expect(result.skipped[0]!.reason).toMatch(/^It has more than one name .*; it went back to Quarantine$/);
    expect(await exists(path.join(home, 'Documents/proj/notes'))).toBe(false);
    expect(await exists(stored)).toBe(true);
    expect((await readManifest(home, runId))!.items[0]!.state).toBe('moved');
  });

  it('moves it back to a fresh name in the run when the stored entry\'s name is taken (re-review 2 RR2-1)', async () => {
    const { home, runId, stored, asking } = await linkedRun();
    beforeMove.push(async ({ from }) => {
      await link(from, path.join(home, 'theirs'));
    });
    // The program holding the second name takes the stored entry's name before the move back.
    beforeMove.push(async () => {
      await writeFile(stored, 'in the way');
    });
    const result = await restoreItems(home, runId, { confirmed: asking });
    expect(result.skipped[0]!.reason).toMatch(/; it went back to Quarantine$/);
    expect(await exists(path.join(home, 'Documents/proj/notes'))).toBe(false);
    const record = (await readManifest(home, runId))!.items[0]!;
    expect(record.state).toBe('moved');
    expect(record.storedName).toMatch(/^\.MacCleaner-held-[0-9a-f]{16}$/);
    expect(await readFile(path.join(runDir(home, runId), 'items', record.storedName!), 'utf8')).toBe('user data');
    // A purge then deletes the held entry, never the file at `items/<n>`.
    const purged = await purgeItems(home, runId, { reason: 'chosen', allowReview: true });
    expect(purged.purged).toEqual(['project-artifacts/node-modules:1']);
    expect(await exists(path.join(runDir(home, runId), 'items', record.storedName!))).toBe(false);
    expect(await readFile(stored, 'utf8')).toBe('in the way');
    expect((await readManifest(home, runId))!.items[0]!.state).toBe('purged');
  });

  it('reads the held name for a record left unfinished and for a restore left unrecorded', async () => {
    const { home, runId, stored, asking } = await linkedRun();
    beforeMove.push(async ({ from }) => {
      await link(from, path.join(home, 'theirs'));
    });
    beforeMove.push(async () => {
      await writeFile(stored, 'in the way');
    });
    await restoreItems(home, runId, { confirmed: asking });
    await rm(path.join(home, 'theirs'));
    const manifest = (await readManifest(home, runId))!;
    const held = path.join(runDir(home, runId), 'items', manifest.items[0]!.storedName!);
    // A record left at failed counts as moved when the held entry is the recorded object.
    await writeManifest(home, { ...manifest, items: [{ ...manifest.items[0]!, state: 'failed' }] }, realIo);
    expect((await readManifest(home, runId))!.items[0]!.state).toBe('moved');
    // A restore that moved it back without its record: the purge sees it at its place, not gone.
    await writeManifest(home, manifest, realIo);
    await rename(held, path.join(home, 'Documents/proj/notes'));
    const purged = await purgeItems(home, runId, { reason: 'chosen', allowReview: true });
    expect(purged.skipped).toEqual([{ findingId: 'project-artifacts/node-modules:1', reason: 'It was restored already' }]);
    expect(await readFile(path.join(home, 'Documents/proj/notes'), 'utf8')).toBe('user data');
  });

  for (const blockerStays of [true, false]) {
    it(`finds the held entry when a full disk kept its name out of the record (blocker ${blockerStays ? 'stays' : 'removed'}, re-review 3 RR3-1)`, async () => {
      const { home, runId, stored, asking } = await linkedRun();
      beforeMove.push(async ({ from }) => {
        await link(from, path.join(home, 'theirs'));
      });
      beforeMove.push(async () => {
        await writeFile(stored, 'in the way');
      });
      const full = (): Promise<never> => Promise.reject(Object.assign(new Error('ENOSPC'), { code: 'ENOSPC' }));
      await restoreItems(home, runId, { confirmed: asking, io: { writeFileAtomic: full, appendLine: full } });
      expect((await readManifest(home, runId))!.items[0]!.storedName).toBeUndefined();
      const held = (await readdir(path.dirname(stored))).filter((name) => name.startsWith('.MacCleaner-held-'));
      expect(held).toHaveLength(1);
      if (!blockerStays) {
        await rm(stored);
      }
      // A restore while the second name is still there skips it, and records where it is.
      const skipped = await restoreItems(home, runId, { confirmed: (await restorePreview(home, runId)).asking });
      expect(skipped.skipped[0]!.reason).toMatch(/^It has more than one name/);
      expect((await readManifest(home, runId))!.items[0]!.storedName).toBe(held[0]);
      await rm(path.join(home, 'theirs'));
      // A later restore finds it there and puts it back.
      const again = await restoreItems(home, runId, { confirmed: (await restorePreview(home, runId)).asking });
      expect(again.restored).toEqual(['project-artifacts/node-modules:1']);
      expect(await readFile(path.join(home, 'Documents/proj/notes'), 'utf8')).toBe('user data');
      expect(await exists(stored)).toBe(blockerStays);
    });

    it(`records the held name even when the purge passes over the item (blocker ${blockerStays ? 'stays' : 'removed'})`, async () => {
      const { home, runId, stored, asking } = await linkedRun();
      beforeMove.push(async ({ from }) => {
        await link(from, path.join(home, 'theirs'));
      });
      beforeMove.push(async () => {
        await writeFile(stored, 'in the way');
      });
      const full = (): Promise<never> => Promise.reject(Object.assign(new Error('ENOSPC'), { code: 'ENOSPC' }));
      await restoreItems(home, runId, { confirmed: asking, io: { writeFileAtomic: full, appendLine: full } });
      if (!blockerStays) {
        await rm(stored);
      }
      // The automatic purge passes over a Needs review item, but the record learns where it is.
      const purged = await purgeItems(home, runId, { reason: 'retention', allowReview: false });
      expect(purged.purged).toEqual([]);
      expect((await readManifest(home, runId))!.items[0]!.storedName).toMatch(/^\.MacCleaner-held-[0-9a-f]{16}$/);
    });

    it(`leaves a right record unwritten (blocker ${blockerStays ? 'stays' : 'removed'})`, async () => {
      const { home, runId, stored } = await linkedRun();
      if (blockerStays) {
        // A held-form entry that is not the item changes nothing either.
        await writeFile(path.join(path.dirname(stored), '.MacCleaner-held-0123456789abcdef'), 'not the item');
      }
      const writes: string[] = [];
      const counting = { ...realIo, writeFileAtomic: async (file: string, data: string): Promise<void> => {
        writes.push(file);
        await realIo.writeFileAtomic(file, data);
      } };
      await purgeItems(home, runId, { reason: 'retention', allowReview: false, io: counting });
      expect(writes).toEqual([]);
      expect((await readManifest(home, runId))!.items[0]!.storedName).toBeUndefined();
    });

    it(`purges the held entry the record lost, and only that (blocker ${blockerStays ? 'stays' : 'removed'})`, async () => {
      const { home, runId, stored, asking } = await linkedRun();
      beforeMove.push(async ({ from }) => {
        await link(from, path.join(home, 'theirs'));
      });
      beforeMove.push(async () => {
        await writeFile(stored, 'in the way');
      });
      const full = (): Promise<never> => Promise.reject(Object.assign(new Error('ENOSPC'), { code: 'ENOSPC' }));
      await restoreItems(home, runId, { confirmed: asking, io: { writeFileAtomic: full, appendLine: full } });
      const held = (await readdir(path.dirname(stored))).filter((name) => name.startsWith('.MacCleaner-held-'));
      if (!blockerStays) {
        await rm(stored);
      }
      const purged = await purgeItems(home, runId, { reason: 'chosen', allowReview: true });
      expect(purged.purged).toEqual(['project-artifacts/node-modules:1']);
      expect(await exists(path.join(path.dirname(stored), held[0]!))).toBe(false);
      if (blockerStays) {
        expect(await readFile(stored, 'utf8')).toBe('in the way');
      }
    });
  }

  it('restores from the held name later', async () => {
    const { home, runId, stored, asking } = await linkedRun();
    beforeMove.push(async ({ from }) => {
      await link(from, path.join(home, 'theirs'));
    });
    beforeMove.push(async () => {
      await writeFile(stored, 'in the way');
    });
    await restoreItems(home, runId, { confirmed: asking });
    await rm(path.join(home, 'theirs'));
    const again = await restoreItems(home, runId, { confirmed: (await restorePreview(home, runId)).asking });
    expect(again.restored).toEqual(['project-artifacts/node-modules:1']);
  });

  it('keeps the item where the move back stopped, recorded as still in quarantine, and says where it is (re-review 2 RR2-2)', async () => {
    const { home, runId, asking } = await linkedRun();
    beforeMove.push(async ({ from }) => {
      await link(from, path.join(home, 'theirs'));
    });
    // The move back stops halfway: the item is at the staging name.
    beforeMove.push(async ({ from, staging }) => {
      const at = path.join(home, staging);
      await rename(from, at);
      return { status: 'stranded', where: at, other: false, reason: `The move stopped halfway (x): it should be at ~/${staging}; move it back in Finder` };
    });
    const result = await restoreItems(home, runId, { confirmed: asking });
    const reason = result.skipped[0]!.reason;
    expect(reason).toMatch(/it should be at ~\/\.MacCleaner-moving-/);
    expect(reason).not.toMatch(/It is at ~\/Documents/);
    expect((await readManifest(home, runId))!.items[0]!.state).toBe('moved');
    // Purge and restore still find it at the staging name.
    const purged = await purgeItems(home, runId, { reason: 'chosen', allowReview: true });
    expect(purged.purged).toEqual([]);
    expect(purged.skipped[0]!.reason).toMatch(/^A move that did not finish left it at ~\/\.MacCleaner-moving-/);
  });

  it('goes back through a fresh staging name when the fixed one is held', async () => {
    const { home, runId, asking } = await linkedRun();
    beforeMove.push(async ({ from }) => {
      await link(from, path.join(home, 'theirs'));
    });
    // The program holds the move back's fixed staging name in the shared folder (the home folder).
    beforeMove.push(async ({ staging }) => {
      await writeFile(path.join(home, staging), 'held');
    });
    const result = await restoreItems(home, runId, { confirmed: asking });
    expect(result.skipped[0]!.reason).toMatch(/; it went back to Quarantine$/);
    expect(await exists(path.join(home, 'Documents/proj/notes'))).toBe(false);
  });

  it('finds the item at a fresh staging name after a move back to a fresh name stopped halfway', async () => {
    const { home, runId, stored, asking } = await linkedRun();
    beforeMove.push(async ({ from }) => {
      await link(from, path.join(home, 'theirs'));
    });
    beforeMove.push(async () => {
      await writeFile(stored, 'in the way');
    });
    beforeMove.push(async ({ from, staging }) => {
      const at = path.join(home, staging);
      await rename(from, at);
      return { status: 'stranded', where: at, other: false, reason: `The move stopped halfway (x): it should be at ~/${staging}; move it back in Finder` };
    });
    await restoreItems(home, runId, { confirmed: asking });
    expect((await readManifest(home, runId))!.items[0]!.state).toBe('moved');
    await rm(stored);
    const purged = await purgeItems(home, runId, { reason: 'chosen', allowReview: true });
    expect(purged.purged).toEqual([]);
    const leftover = /^A move that did not finish left it at ~\/\.MacCleaner-moving-[^ ]+-1-[0-9a-f]{16};/;
    expect(purged.skipped[0]!.reason).toMatch(leftover);
  });

  it('trusts a stored name only in the form a move back gives it', async () => {
    const { home, runId } = await linkedRun();
    const file = path.join(runDir(home, runId), 'manifest.json');
    for (const storedName of ['../../../escape', '1', '.MacCleaner-held-zz', '.MacCleaner-held-0123456789abcdef/x']) {
      const manifest = JSON.parse(await readFile(file, 'utf8')) as { items: Record<string, unknown>[] };
      manifest.items[0]!['storedName'] = storedName;
      await writeFile(file, JSON.stringify(manifest));
      expect(await readManifest(home, runId), storedName).toBeNull();
    }
    const manifest = JSON.parse(await readFile(file, 'utf8')) as { items: Record<string, unknown>[] };
    manifest.items[0]!['storedName'] = '.MacCleaner-held-0123456789abcdef';
    await writeFile(file, JSON.stringify(manifest));
    expect((await readManifest(home, runId))!.items[0]!.storedName).toBe('.MacCleaner-held-0123456789abcdef');
  });

  it('says so plainly when it cannot be moved back at all', async () => {
    const { home, runId, stored, asking } = await linkedRun();
    beforeMove.push(async ({ from }) => {
      await link(from, path.join(home, 'theirs'));
    });
    // The stored entry's name is taken, and the run's items folder then becomes a link.
    beforeMove.push(async () => {
      await writeFile(stored, 'in the way');
    });
    beforeMove.push(async () => {
      const items = path.dirname(stored);
      await rename(items, `${items}-real`);
      await symlink(await makeTempDir('mac-cleaner-elsewhere-'), items);
    });
    const result = await restoreItems(home, runId, { confirmed: asking });
    expect(result.restored).toEqual([]);
    const plain = result.skipped[0]!.reason;
    expect(plain).toMatch(/^It has more than one name/);
    expect(plain).toMatch(/It is at ~\/Documents\/proj\/notes now: Mac Cleaner could not move it back to Quarantine/);
    expect(await exists(path.join(home, 'Documents/proj/notes'))).toBe(true);
    expect((await readManifest(home, runId))!.items[0]!.state).toBe('restored');
    expect((await logLines(home)).filter((l) => l['event'] === 'error')).toHaveLength(1);
  });

  it('restores an item with hard links anywhere outside the protected places (a pnpm project, say)', async () => {
    const home = await makeTempDir('mac-cleaner-home-');
    await mkdir(path.join(home, 'workspace/proj'), { recursive: true });
    const runId = '20261221-181000Z-plainl';
    const stored = storedPath(home, runId, 1);
    await writeTree(stored, { 'pkg/index.js': 'x' });
    await link(path.join(stored, 'pkg/index.js'), path.join(home, 'store-copy.js'));
    const stats = await lstat(stored);
    await writeManifest(home, {
      version: 1,
      runId,
      createdAt: '2026-12-21T18:10:00.000Z',
      purgeAfter: '2099-01-01T00:00:00.000Z',
      mode: 'quarantine',
      items: [{
        n: 1,
        findingId: 'project-artifacts/node-modules:1',
        ruleId: 'project-artifacts/node-modules',
        ruleVersion: 1,
        list: 'review',
        title: 'x',
        originalPath: path.join(home, 'workspace/proj/node_modules'),
        kind: 'folder',
        bytes: 1,
        device: stats.dev,
        inode: stats.ino,
        state: 'moved',
        origin: 'removal',
      }],
    }, realIo);
    expect((await restoreItems(home, runId)).restored).toEqual(['project-artifacts/node-modules:1']);
    expect(await exists(path.join(home, 'workspace/proj/node_modules/pkg/index.js'))).toBe(true);
  });

  it('refuses an item holding another volume', async () => {
    const home = await makeTempDir('mac-cleaner-home-');
    const root = path.join(home, 'stored');
    await writeTree(root, { 'mounted/x.bin': 'x', 'plain.bin': 'y' });
    expect(await secondNameProblem(root, path.join(home, 'Documents/proj/notes'), home)).toBeNull();
    const otherVolume = await secondNameProblem(root, path.join(home, 'Documents/proj/notes'), home, {
      deviceOf: (at, stats) => (at.endsWith('mounted') ? stats.dev + 1 : stats.dev),
    });
    expect(otherVolume).toBe('It holds another volume, which Mac Cleaner does not move into a folder macOS protects (~/Documents/proj/notes)');
  });
});
