// eslint-disable-next-line no-restricted-imports -- moves a folder of the test's own temporary fake home
import { rename, symlink } from 'node:fs/promises';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { localScanRunner } from '@mac-cleaner/core';
import type { Finding, ScanReport, ScanRunner } from '@mac-cleaner/core';
import { makeTempDir, writeTree } from '@mac-cleaner/core/testing';

import type { LargeFoldersProgress, LargeFolderView } from '../shared/api.ts';
import { LargeFoldersService } from './largeFoldersService.ts';
import type { WalkCount } from './walkCountStore.ts';

function finding(id: string, list: Finding['list'], realPath: string, bytes: number): Finding {
  return {
    id,
    ruleId: id.split(':')[0] ?? id,
    ruleVersion: 1,
    list,
    title: id,
    path: realPath,
    bytes,
    partial: false,
    facts: [],
    blockedBy: [],
    warnings: [],
    action: { kind: 'quarantine' },
    why: '',
    after: '',
    sources: [],
    evidence: '',
  };
}

interface TestScanner { busy: boolean; latestReport: ScanReport | null; runner: Pick<ScanRunner, 'measureTree'> }

interface Setup {
  home: string;
  service: LargeFoldersService;
  scanner: TestScanner;
}

async function setup(): Promise<Setup> {
  const home = await makeTempDir();
  await writeTree(home, {
    'Projects/app/node_modules/pkg/index.js': 400_000,
    'Projects/app/src/a/b/c/deep.js': 100_000,
    'Library/Caches/com.example/cache.bin': 300_000,
    'Library/Mail/V10/x.emlx': 900_000,
    'notes.txt': 5_000,
  });
  const scanner: TestScanner = {
    busy: false,
    latestReport: null,
    runner: localScanRunner({ rules: [], isolated: true }),
  };
  return { home, scanner, service: new LargeFoldersService({ home, scanner, depth: 2 }) };
}

async function open(service: LargeFoldersService, id: string | null, fresh = false): Promise<LargeFolderView> {
  const result = await service.open(id, fresh, () => undefined);
  if (result.status !== 'done') {
    throw new Error(`Not done: ${JSON.stringify(result)}`);
  }
  return result.view;
}

describe('LargeFoldersService', () => {
  it('says what the walk waits for, and names the folders it skipped until they are measured again', async () => {
    const { home, scanner, service } = await setup();
    const local = scanner.runner;
    const stuck = path.join(home, 'Library', 'Caches');
    let answers = false;
    scanner.runner = {
      measureTree: async (root, options, hooks) => {
        if (!answers) {
          hooks?.onWaiting?.(stuck);
          hooks?.onWaiting?.(null);
        }
        return { tree: (await local.measureTree(root, options, hooks)).tree, skipped: answers ? [] : [stuck] };
      },
    };
    const waited: (string | null)[] = [];
    const first = await service.open(null, true, (p) => waited.push(p.waitingFor));
    expect(waited).toContain('~/Library/Caches');
    expect(waited.at(-1)).toBeNull();
    const view = first.status === 'done' ? first.view : null;
    expect(view?.skipped).toEqual(['~/Library/Caches']);
    const library = view?.children.find((c) => c.name === 'Library');
    const projects = view?.children.find((c) => c.name === 'Projects');
    expect((await open(service, projects?.id ?? '')).skipped).toEqual([]);
    expect((await open(service, library?.id ?? '')).skipped).toEqual(['~/Library/Caches']);
    answers = true;
    expect((await open(service, library?.id ?? '', true)).skipped).toEqual([]);
    expect((await open(service, null)).skipped).toEqual([]);
  });

  it('shows the home folder\'s folders by size with ~ paths and no absolute path', async () => {
    const { home, service } = await setup();
    const view = await open(service, null);
    expect(view.folder.name).toBe('Home');
    expect(view.trail).toEqual([]);
    expect(view.children.map((c) => c.name)).toEqual(['Projects', 'Library']);
    expect(view.children[0]?.displayPath).toBe('~/Projects');
    expect(view.looseFiles.items).toBe(1);
    expect(view.scanned).toBe(false);
    expect(JSON.stringify(view)).not.toContain(home);
  });

  it('opens a subfolder from the cache and a deeper one with a new walk, with a path bar back home', async () => {
    const { service } = await setup();
    const home = await open(service, null);
    const projects = await open(service, home.children[0]?.id ?? '');
    const app = projects.children[0];
    expect(app?.name).toBe('app');
    const appView = await open(service, app?.id ?? '');
    expect(appView.children.map((c) => c.name).sort()).toEqual(['node_modules', 'src']);
    expect(appView.trail.map((t) => t.name)).toEqual(['Home', 'Projects']);
    const src = appView.children.find((c) => c.name === 'src');
    const srcView = await open(service, src?.id ?? '');
    expect(srcView.children.map((c) => c.name)).toEqual(['a']);
    // Back to home through the path bar: answered from the first walk.
    const back = await open(service, srcView.trail[0]?.id ?? '');
    expect(back.folder.name).toBe('Home');
  });

  it('marks protected folders and never lists them', async () => {
    const { service } = await setup();
    const home = await open(service, null);
    const library = await open(service, home.children.find((c) => c.name === 'Library')?.id ?? '');
    const mail = library.children.find((c) => c.name === 'Mail');
    expect(mail).toMatchObject({ access: 'closed', bytes: 0 });
    const result = await service.open(mail?.id ?? '', false, () => undefined);
    expect(result.status).toBe('failed');
  });

  it('links a folder to the finding for it and counts what rules cover inside', async () => {
    const { home, service, scanner } = await setup();
    scanner.latestReport = {
      version: 1,
      startedAt: '',
      finishedAt: '',
      notChecked: [],
      nothingFound: [],
      errors: [],
      findings: [
        finding('nm:app', 'review', path.join(home, 'Projects/app/node_modules'), 400_000),
        finding('cache:x', 'safe', path.join(home, 'Library/Caches/com.example'), 300_000),
      ],
    };
    const view = await open(service, null);
    expect(view.scanned).toBe(true);
    const projects = view.children.find((c) => c.name === 'Projects');
    expect(projects?.finding).toBeNull();
    expect(projects?.covered.items).toBe(1);
    const app = await open(service, (await open(service, projects?.id ?? '')).children[0]?.id ?? '');
    expect(app.children.find((c) => c.name === 'node_modules')?.finding).toEqual({ id: 'nm:app', list: 'review', title: 'nm:app' });
  });

  it('refuses unknown IDs and does not measure during a scan', async () => {
    const { service, scanner } = await setup();
    expect((await service.open('f999', false, () => undefined)).status).toBe('failed');
    expect((await service.open(42, false, () => undefined)).status).toBe('failed');
    scanner.busy = true;
    expect((await service.open(null, false, () => undefined)).status).toBe('busy');
  });

  it('refuses a folder that was replaced by a link since it was measured', async () => {
    const { home, service } = await setup();
    const view = await open(service, null);
    const projects = view.children.find((c) => c.name === 'Projects');
    await rename(path.join(home, 'Projects'), path.join(home, 'Projects-moved'));
    await symlink(path.join(home, 'Projects-moved'), path.join(home, 'Projects'));
    const result = await service.open(projects?.id ?? '', true, () => undefined);
    expect(result.status).toBe('failed');
    expect(service.pathOf(projects?.id)).toBe(path.join(home, 'Projects'));
  });

  it('shows the new size of a folder measured again when going back up', async () => {
    const { home, service } = await setup();
    const first = await open(service, null);
    const projects = first.children.find((c) => c.name === 'Projects');
    await writeTree(home, { 'Projects/more.bin': 2_000_000 });
    const again = await open(service, projects?.id ?? '', true);
    expect(again.folder.bytes).toBeGreaterThan((projects?.bytes ?? 0) + 1_900_000);
    const back = await open(service, null);
    expect(back.children[0]).toMatchObject({ name: 'Projects', bytes: again.folder.bytes });
    expect(back.folder.bytes).toBe(first.folder.bytes + again.folder.bytes - (projects?.bytes ?? 0));
  });

  it('leaves the folders above as measured when a deeper folder is opened (not measured again)', async () => {
    const { home, service } = await setup();
    const first = await open(service, null);
    await writeTree(home, { 'Projects/app/src/new.bin': 3_000_000 });
    const projects = await open(service, first.children.find((c) => c.name === 'Projects')?.id ?? '');
    const app = await open(service, projects.children[0]?.id ?? '');
    expect(app.folder.bytes).toBeGreaterThan(3_000_000);
    const back = await open(service, null);
    expect(back.folder.bytes).toBe(first.folder.bytes);
  });
});

describe('LargeFoldersService time left', () => {
  /** A clock that moves 20 seconds on every reading, so even a tiny walk is past the first seconds. */
  function slowClock(): () => number {
    let ms = 0;
    return () => (ms += 20_000);
  }

  interface MemoryStore {
    saved: WalkCount | null;
    load: () => Promise<WalkCount | null>;
    save: (count: WalkCount) => Promise<void>;
  }

  function memoryStore(initial: WalkCount | null = null): MemoryStore {
    const store: MemoryStore = {
      saved: initial,
      load: () => Promise.resolve(store.saved),
      save: (count: WalkCount) => {
        store.saved = count;
        return Promise.resolve();
      },
    };
    return store;
  }

  async function lastProgress(
    service: LargeFoldersService,
    id: string | null,
    fresh: boolean,
  ): Promise<LargeFoldersProgress> {
    const seen: LargeFoldersProgress[] = [];
    const result = await service.open(id, fresh, (p) => {
      seen.push(p);
    });
    expect(result.status).toBe('done');
    const last = seen.at(-1);
    if (last === undefined) {
      throw new Error('No progress');
    }
    return last;
  }

  function timedService(home: string, scanner: Setup['scanner'], store: MemoryStore, inodes: number): LargeFoldersService {
    return new LargeFoldersService({
      home,
      scanner,
      depth: 2,
      walkCounts: store,
      readInodes: () => Promise.resolve(inodes),
      clock: slowClock(),
    });
  }

  interface HomeSetup { home: string; service: LargeFoldersService; store: MemoryStore }

  async function homeSetup(store = memoryStore()): Promise<HomeSetup> {
    const { home, scanner } = await setup();
    return { home, service: timedService(home, scanner, store, 5000), store };
  }

  it('has no estimate on the first walk, then keeps the count of the home folder (counts only)', async () => {
    const { service, store } = await homeSetup();
    const first = await lastProgress(service, null, false);
    expect(first).toMatchObject({ fraction: null, timeLeft: null });
    expect(first.elapsedMs).toBeGreaterThan(0);
    expect(store.saved).toMatchObject({ entries: first.files + first.folders, inodes: 5000 });
    expect(store.saved?.ms).toBeGreaterThan(0);
  });

  it('leans on the kept walk\'s speed after a restart', async () => {
    const { home, scanner } = await setup();
    const timeLeftAfter = async (ms: number | null): Promise<LargeFoldersProgress['timeLeft']> => {
      // A walk of twice the entries this home has, so the walk is halfway when it ends.
      const store = memoryStore({ entries: 40, inodes: 5000, ms, measuredAt: new Date().toISOString() });
      return (await lastProgress(timedService(home, scanner, store, 5000), null, false)).timeLeft;
    };
    // This walk's own speed on the slow clock (20 s a reading) says half a minute or more; a kept
    // walk that found 40 entries in 4 ms says a few seconds.
    expect(await timeLeftAfter(null)).toBeGreaterThanOrEqual(30);
    expect(await timeLeftAfter(4)).toBe(5);
  });

  it('estimates Measure again from the walk in memory, of the home folder and of a subfolder', async () => {
    // A store that keeps nothing: only the walk in memory can give the count.
    const forgetful: MemoryStore = { saved: null, load: () => Promise.resolve(null), save: () => Promise.resolve() };
    const { service } = await homeSetup(forgetful);
    const home = await open(service, null);
    const again = await lastProgress(service, null, true);
    expect(again).toMatchObject({ fraction: 0.99, timeLeft: 'almost' });
    const projects = await lastProgress(service, home.children.find((c) => c.name === 'Projects')?.id ?? '', true);
    expect(projects).toMatchObject({ fraction: 0.99, timeLeft: 'almost' });
  });

  it('sends the share done before the walk starts when the count is known, so the bar fills from the start', async () => {
    const { service } = await homeSetup();
    await open(service, null);
    const seen: LargeFoldersProgress[] = [];
    await service.open(null, true, (p) => {
      seen.push(p);
    });
    expect(seen[0]).toMatchObject({ files: 0, folders: 0, elapsedMs: 0, fraction: 0, timeLeft: null });
  });

  it('estimates the first walk after a restart from the kept count, scaled by the change of used inodes', async () => {
    const { home, service, store } = await homeSetup();
    await lastProgress(service, null, false);
    const saved = store.saved;
    expect(saved).not.toBeNull();
    const { scanner } = await setup();
    // The disk has twice the inodes it had: the walk is expected to find twice as many entries.
    const restarted = timedService(home, scanner, store, 10_000);
    const progress = await lastProgress(restarted, null, false);
    expect(progress.fraction).toBeCloseTo(0.5, 2);
    expect(typeof progress.timeLeft).toBe('number');
  });

  it('estimates opening a deeper folder from the counts of the walk above it', async () => {
    const { service } = await homeSetup();
    const home = await open(service, null);
    const projects = await open(service, home.children.find((c) => c.name === 'Projects')?.id ?? '');
    const app = projects.children.find((c) => c.name === 'app');
    // Below the two levels of the first walk: a new walk, with the counts already known.
    const progress = await lastProgress(service, app?.id ?? '', false);
    expect(progress.fraction).toBe(0.99);
  });

  it('keeps no count from a walk of a subfolder', async () => {
    const { service, store } = await homeSetup();
    const home = await open(service, null);
    const before = store.saved;
    await lastProgress(service, home.children.find((c) => c.name === 'Projects')?.id ?? '', true);
    expect(store.saved).toBe(before);
  });
});
