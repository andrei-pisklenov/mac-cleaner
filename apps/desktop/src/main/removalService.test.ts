import { mkdir, readdir, readFile, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it, vi } from 'vitest';

import { actionLogFile } from '@mac-cleaner/core';
import type { Rule } from '@mac-cleaner/core';
import { makeTempDir, writeTree } from '@mac-cleaner/core/testing';

import { OWN_BUNDLE_ID } from './removalService.ts';
import type { RemovalService } from './removalService.ts';
import { testRemoval, testScanner } from './testServices.ts';

describe('RemovalService refusals', () => {
  async function service(scanned: boolean): Promise<RemovalService> {
    const home = await makeTempDir('mac-cleaner-refusals-');
    const scanner = testScanner(home, { uid: -1, rules: [], appFolders: [] });
    if (scanned) {
      expect((await scanner.run(() => undefined)).status).toBe('done');
    }
    return testRemoval(home, { scanner });
  }

  it('refuses a malformed request at once, without waiting in the queue', async () => {
    const removal = await service(false);
    const result = removal.remove({ findingIds: ['a'], mode: 'trash', confirmation: null });
    expect(removal.busy).toBe(false);
    expect((await result).aborted).toBe('The request was not valid');
  });

  it('refuses before the first scan', async () => {
    expect((await (await service(false)).remove({ findingIds: ['a'], mode: 'trash' })).aborted).toBe('Scan first');
  });

  it('runs a tool command only on its own, and deletes for good only with the tick', async () => {
    const removal = await service(true);
    expect((await removal.remove({ findingIds: ['a', 'b'], mode: 'permanent', irreversible: true, runCommands: ['a'] })).aborted)
      .toBe('A tool command runs only on its own');
    expect((await removal.remove({ findingIds: ['a'], mode: 'permanent' })).aborted)
      .toBe('Deleting for good needs the "cannot be undone" confirmation');
    expect((await removal.remove({ findingIds: ['a'], mode: 'trash', runCommands: ['a'] })).aborted)
      .toBe('Deleting for good needs the "cannot be undone" confirmation');
  });

  it('refuses malformed app removals, restores and purges', async () => {
    const removal = await service(false);
    expect((await removal.removeApp({ appId: 'x', parts: 'all', typed: 'delete', acknowledged: true })).aborted)
      .toBe('The request was not valid');
    expect(await removal.restore('../escape', undefined)).toEqual({ restored: 0, skipped: ['The request was not valid'] });
    expect(await removal.purge([{ runId: '20261129-102116Z-8o2io1', items: [1] }], 'yes'))
      .toEqual({ purged: 0, skipped: ['Needs the typed confirmation "delete"'] });
  });

  it('logs every refusal as an abort line, so History says why nothing happened', async () => {
    const removal = await service(false);
    await removal.remove({ findingIds: ['a'], mode: 'trash', confirmation: null });
    await removal.remove({ findingIds: ['a'], mode: 'trash' });
    await removal.removeApp({ appId: '/Users/someone/x', parts: 'all', typed: 'delete', acknowledged: true });
    await removal.restore('../escape', undefined);
    await removal.purge([{ runId: '20261129-102116Z-8o2io1', items: [1] }], 'yes');
    // Newest first; only the fixed reason, nothing from the window's request.
    expect((await removal.history()).map((e) => [e.event, e.reason, e.findingId, e.runId, e.source])).toEqual([
      ['abort', 'Needs the typed confirmation "delete"', null, null, null],
      ['abort', 'The request was not valid', null, null, null],
      ['abort', 'The request was not valid', null, null, null],
      ['abort', 'Scan first', null, null, null],
      ['abort', 'The request was not valid', null, null, null],
    ]);
  });
});

describe('RemovalService requests that mix the lists', () => {
  /** A scan of a fake home with one Safe and one Needs review item, made by two stub rules. */
  async function scannedService(): Promise<{ removal: RemovalService; home: string }> {
    const home = await makeTempDir('mac-cleaner-mixed-');
    await writeTree(home, { 'safe/a/file': 1000, 'review/b/file': 1000 });
    const rule = (list: 'safe' | 'review'): Rule => ({
      id: `test/${list}`,
      version: 1,
      list,
      title: `Test ${list}`,
      why: 'w',
      after: 'a',
      action: { kind: 'quarantine' },
      sources: [],
      evidence: 'e',
      roots: () => [path.join(home, list)],
      find: () => Promise.resolve({
        status: 'found',
        candidates: [{ key: `${list}/x`, path: path.join(home, list, list === 'safe' ? 'a' : 'b'), facts: [], blockedBy: [] }],
      }),
    });
    const scanner = testScanner(home, { rules: [rule('safe'), rule('review')], appFolders: [] });
    expect((await scanner.run(() => undefined)).status).toBe('done');
    const removal = testRemoval(home, { scanner });
    return { removal, home };
  }

  it('refuses Safe and Needs review items in one request, so every request is one run that Undo restores whole', async () => {
    const { removal, home } = await scannedService();
    const ids = ['test/safe:safe/x', 'test/review:review/x'];
    const result = await removal.remove({ findingIds: ids, mode: 'quarantine', confirmation: { typed: 'delete', acknowledged: ids } });
    expect(result).toEqual({ runId: null, aborted: 'Needs review items are removed in a run of their own', items: [] });
    // Nothing moved, and History says why.
    expect(await readdir(path.join(home, 'safe'))).toEqual(['a']);
    expect(await readdir(path.join(home, 'review'))).toEqual(['b']);
    expect((await removal.history())[0]).toMatchObject({ event: 'abort', reason: 'Needs review items are removed in a run of their own' });
  });
});

describe('RemovalService app removal requests', () => {
  it('refuses a malformed request at once, without waiting in the queue', async () => {
    const home = await makeTempDir('mac-cleaner-app-request-');
    const removal = testRemoval(home);
    const result = removal.removeApp({ appId: 'x'.repeat(1001), parts: [], typed: 'delete', acknowledged: true });
    expect(removal.busy).toBe(false);
    expect((await result).aborted).toBe('The request was not valid');
  });
});

describe('RemovalService busy state (the app waits for it before it quits)', () => {
  it('is busy while a purge waits or runs, and idle afterwards', async () => {
    // A fresh fake home without a quarantine: the purge finds nothing and only reports it.
    const home = await makeTempDir('mac-cleaner-busy-');
    const service = testRemoval(home);
    expect(service.busy).toBe(false);
    const first = service.purge([{ runId: 'nope-1', items: [1] }], 'delete');
    const second = service.purge([{ runId: 'nope-2', items: [1] }], 'delete');
    expect(service.busy).toBe(true);
    await service.whenIdle();
    expect(service.busy).toBe(false);
    expect((await first).purged).toBe(0);
    expect((await second).purged).toBe(0);
  });
});

describe('RemovalService on the real home in a smoke run (read only)', () => {
  it('refuses every request that moves, deletes or restores, before anything is written', async () => {
    const home = await makeTempDir('mac-cleaner-read-only-');
    const service = testRemoval(home, { readOnly: true });
    const refusal = 'Removal is off in a smoke run on the real home folder';
    const runId = '20261129-102116Z-8o2io1';
    expect((await service.remove({ findingIds: ['safe:x'], mode: 'quarantine' })).aborted).toBe(refusal);
    expect(await service.removeApp({ appId: 'x', parts: [], typed: 'delete', acknowledged: true }))
      .toMatchObject({ aborted: refusal, app: 'kept' });
    expect(await service.restore(runId, undefined)).toEqual({ restored: 0, skipped: [refusal] });
    expect(await service.purge([{ runId, items: [1] }], 'delete')).toEqual({ purged: 0, skipped: [refusal] });
    expect(await service.purgeExpired()).toBe(0);
    expect(service.busy).toBe(false);
    expect(await readdir(home)).toEqual([]);
  });
});

describe('RemovalService history', () => {
  it('replaces the home folder with ~ only as a whole path, never in a sibling folder', async () => {
    const home = await makeTempDir('mac-cleaner-history-');
    const service = testRemoval(home);
    const log = actionLogFile(home);
    await mkdir(path.dirname(log), { recursive: true });
    await writeFile(log, `${JSON.stringify({ at: 'now', event: 'skip', path: `${home}/a`, reason: `next to ${home}-other/b` })}\n`);
    const [entry] = await service.history();
    expect(entry?.path).toBe('~/a');
    expect(entry?.reason).toBe(`next to ${home}-other/b`);
  });
});

describe('OWN_BUNDLE_ID', () => {
  it('is the appId the app is built with, so the app never offers to remove itself', async () => {
    const config = await readFile(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'electron-builder.yml'), 'utf8');
    expect(/^appId:\s*(\S+)\s*$/m.exec(config)?.[1]).toBe(OWN_BUNDLE_ID);
  });
});

describe('RemovalService and restores into places macOS protects (restore-protected-places FR-010 to FR-013)', () => {
  /** A run with one folder from ~/Documents/proj (protected) and one from ~/Library/Caches. */
  async function mixedRun(): Promise<{ home: string; runId: string; service: RemovalService }> {
    const home = await makeTempDir('mac-cleaner-asking-');
    await mkdir(path.join(home, 'Documents/proj'), { recursive: true });
    await mkdir(path.join(home, 'Library/Caches'), { recursive: true });
    const runId = '20261221-140000Z-asking';
    const run = path.join(home, 'Library/Application Support/MacCleaner/Quarantine', runId);
    const items = [];
    for (const [n, rel, ruleId] of [[1, 'Documents/proj/node_modules', 'project-artifacts/node-modules'], [2, 'Library/Caches/tool', 'app-caches/unnamed']] as const) {
      await writeTree(path.join(run, 'items', String(n)), { 'data.bin': 'stored' });
      const stats = await stat(path.join(run, 'items', String(n)));
      items.push({
        n,
        findingId: `${ruleId}:${String(n)}`,
        ruleId,
        ruleVersion: 1,
        list: 'review',
        title: `Item ${String(n)}`,
        originalPath: path.join(home, rel),
        kind: 'folder',
        bytes: 4096,
        device: stats.dev,
        inode: stats.ino,
        state: 'moved',
        origin: 'removal',
      });
    }
    await writeFile(path.join(run, 'manifest.json'), JSON.stringify({
      version: 1,
      runId,
      createdAt: '2026-12-21T14:00:00.000Z',
      purgeAfter: '2099-01-01T00:00:00.000Z',
      mode: 'quarantine',
      items,
    }));
    return { home, runId, service: testRemoval(home) };
  }

  it('previews only the protected item, with its ~ path', async () => {
    const { runId, service } = await mixedRun();
    // The window gets no token: main keeps what the question shows.
    expect(await service.restorePreview(runId, undefined)).toEqual({ asking: [{ n: 1, title: 'Item 1', path: '~/Documents/proj/node_modules' }], others: [2] });
    expect(await service.restorePreview('../escape', undefined)).toEqual({ asking: [], others: [] });
    expect(await service.restorePreview(runId, ['1'])).toEqual({ asking: [], others: [] });
    // A string would match item numbers by text further down; only a list of whole numbers counts.
    expect(await service.restorePreview(runId, '1')).toEqual({ asking: [], others: [] });
  });

  it('never restores to a place the question did not show, even with the same number (the review\'s MUST-1)', async () => {
    const { home, runId, service } = await mixedRun();
    expect((await service.restorePreview(runId, [1])).asking[0]!.path).toBe('~/Documents/proj/node_modules');
    const file = path.join(home, 'Library/Application Support/MacCleaner/Quarantine', runId, 'manifest.json');
    const manifest = JSON.parse(await readFile(file, 'utf8')) as { items: { n: number; originalPath: string }[] };
    manifest.items.find((i) => i.n === 1)!.originalPath = path.join(home, 'Documents/proj/.envrc');
    await writeFile(file, JSON.stringify(manifest));
    const result = await service.restore(runId, [1], [1]);
    expect(result).toEqual({ restored: 0, skipped: ['It changed since you confirmed it (~/Documents/proj/.envrc); restore it again to see where it goes'] });
    expect(await readdir(path.join(home, 'Documents/proj'))).toEqual([]);
  });

  it('takes a yes only for an item the question showed', async () => {
    const { home, runId, service } = await mixedRun();
    // A second protected item, in ~/Documents/other.
    const run = path.join(home, 'Library/Application Support/MacCleaner/Quarantine', runId);
    await writeTree(path.join(run, 'items/3'), { 'data.bin': 'stored' });
    await mkdir(path.join(home, 'Documents/other'), { recursive: true });
    const stats = await stat(path.join(run, 'items/3'));
    const file = path.join(run, 'manifest.json');
    const manifest = JSON.parse(await readFile(file, 'utf8')) as { items: Record<string, unknown>[] };
    manifest.items.push({ ...manifest.items[0], n: 3, findingId: 'project-artifacts/node-modules:3', originalPath: path.join(home, 'Documents/other/node_modules'), device: stats.dev, inode: stats.ino });
    await writeFile(file, JSON.stringify(manifest));
    // The question showed item 1 only; a yes for item 3 carries nothing.
    await service.restorePreview(runId, [1]);
    const result = await service.restore(runId, [1, 3], [1, 3]);
    expect(result.restored).toBe(1);
    expect(result.skipped).toEqual(['It goes back into a folder macOS protects (~/Documents/other/node_modules); restore it in the app, which asks you first']);
  });

  it('takes a yes only once, and only within ten minutes of the question', async () => {
    const { runId, service } = await mixedRun();
    await service.restorePreview(runId, [1]);
    // Used once: a second restore needs the question again.
    expect((await service.restore(runId, [2], [1])).restored).toBe(1);
    expect((await service.restore(runId, [1], [1])).skipped[0]).toMatch(/^It goes back into a folder macOS protects/);
    vi.useFakeTimers({ now: Date.now() });
    try {
      await service.restorePreview(runId, [1]);
      vi.setSystemTime(Date.now() + 11 * 60 * 1000);
      expect((await service.restore(runId, [1], [1])).skipped[0]).toMatch(/^It goes back into a folder macOS protects/);
    } finally {
      vi.useRealTimers();
    }
  });

  it('restores the protected item only with its confirmation, and refuses a malformed one', async () => {
    const { home, runId, service } = await mixedRun();
    expect(await service.restore(runId, undefined, ['1'])).toEqual({ restored: 0, skipped: ['The request was not valid'] });
    const first = await service.restore(runId, undefined, undefined);
    expect(first.restored).toBe(1);
    expect(first.skipped).toEqual(['It goes back into a folder macOS protects (~/Documents/proj/node_modules); restore it in the app, which asks you first']);
    // A yes counts only for what this window was shown: first without a question, then after it.
    expect((await service.restore(runId, [1], [1])).skipped[0]).toMatch(/^It goes back into a folder macOS protects/);
    await service.restorePreview(runId, [1]);
    expect(await service.restore(runId, [1], [1])).toEqual({ restored: 1, skipped: [] });
    expect((await readdir(path.join(home, 'Documents/proj/node_modules')))).toEqual(['data.bin']);
  });
});
