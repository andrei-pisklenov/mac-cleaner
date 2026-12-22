// The deleting process of a purge never follows a link, also one swapped in while it runs
// (specs/20261220-225901-purge-never-follows-links/). Everything here lives in the temporary
// folder: the fake homes, their quarantine and the "outside" folders a swapped link points to.
import { chmodSync, existsSync, lstatSync, mkdirSync, readdirSync, renameSync, rmdirSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs';
import { chmod, lstat, mkdir, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { Worker } from 'node:worker_threads';

import { afterEach, describe, expect, it, vi } from 'vitest';

import { makeTempDir, writeTree } from '../testing/fixture.ts';
import { FOLDER_CHANGED, limitText, openDeleter, parseReply } from './delete-protocol.ts';
import type { DeleteProcess } from './delete-protocol.ts';
import { deleteEntryHere } from './delete-walk.ts';
import type { DeleteRequest } from './delete-walk.ts';
import { quarantineRoot } from './journal.ts';
import { purgeEntry } from './moves.ts';

/** Runs right after purgeEntry resolved this path's real path: lets a test swap a folder in that instant. */
const afterRealPath = new Map<string, () => void>();

vi.mock('../realpath.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../realpath.ts')>();
  return {
    ...real,
    realPathOrNull: async (input: string): Promise<string | null> => {
      const result = await real.realPathOrNull(input);
      const hook = afterRealPath.get(input);
      afterRealPath.delete(input);
      hook?.();
      return result;
    },
  };
});

/** A stored entry's place in a fake home's quarantine: `<quarantine>/test-run/items/1`. */
async function storedEntry(): Promise<{ home: string; items: string; entry: string }> {
  const home = await makeTempDir('mac-cleaner-home-');
  const items = path.join(quarantineRoot(home), 'test-run', 'items');
  await mkdir(items, { recursive: true });
  return { home, items, entry: path.join(items, '1') };
}

/** An outside folder with `count` files, which no delete may touch. */
async function outsideFolder(count: number): Promise<string> {
  const outside = await makeTempDir('mac-cleaner-outside-');
  for (let i = 0; i < count; i++) {
    await writeFile(path.join(outside, `keep-${String(i)}.txt`), 'keep me');
  }
  return outside;
}

/** The request purgeEntry would send for `entry` in `home`'s quarantine. */
async function requestFor(home: string, entry: string): Promise<DeleteRequest> {
  const anchor = await lstat(home);
  const stored = await lstat(entry);
  const components = path.relative(home, entry).split(path.sep);
  return {
    id: 1,
    home,
    homeDevice: anchor.dev,
    homeInode: anchor.ino,
    steps: components.slice(0, -1),
    name: components.at(-1) ?? '',
    device: stored.dev,
    inode: stored.ino,
  };
}

describe('the deleting process under a swap race', () => {
  // Each run: a stored entry of 300 folders and an outside folder of 200 files. While purgeEntry
  // deletes through the forked process, this test renames every folder not deleted yet out of the
  // entry and puts a link to the outside folder in its place. macOS's rm -rf and Node's rm lose
  // the outside files in this race (research.md); the walk must lose none.
  for (const delayMs of [40, 120, 250]) {
    it(`loses no outside file when folders turn into links ${String(delayMs)} ms after the start`, async () => {
      const { home, entry } = await storedEntry();
      const outside = await outsideFolder(200);
      const hold = await makeTempDir('mac-cleaner-hold-');
      const folders = 300;
      for (let i = 0; i < folders; i++) {
        const folder = path.join(entry, `s${String(i)}`);
        mkdirSync(folder, { recursive: true });
        for (let j = 0; j < 20; j++) {
          writeFileSync(path.join(folder, `f${String(j)}`), 'x');
        }
      }
      const purge = purgeEntry(home, entry).then(() => 'gone', (error: unknown) => (error as Error).message);
      await new Promise((resolve) => setTimeout(resolve, delayMs));
      let swapped = 0;
      for (let i = 0; i < folders; i++) {
        const folder = path.join(entry, `s${String(i)}`);
        try {
          renameSync(folder, path.join(hold, `s${String(i)}`));
          symlinkSync(outside, folder);
          swapped += 1;
        } catch {
          // Already deleted, or the entry itself is gone.
        }
      }
      const outcome = await purge;
      // The one hard check: not a single outside file is gone.
      expect(readdirSync(outside)).toHaveLength(200);
      // The walk saw the links as links and removed them, stopped at a folder that changed, or met
      // a folder in the instant between the rename and the link (ENOENT) and left the rest.
      expect(outcome === 'gone' || outcome === FOLDER_CHANGED || /^Could not delete .+ \(ENOENT\)/.test(outcome)).toBe(true);
      // The race really ran: some folders were swapped while the entry still existed.
      expect(swapped).toBeGreaterThan(0);
    }, 60_000);
  }
});

describe('the walk under a concurrent swapper', () => {
  // The walk runs in this test process (Vitest's forks pool allows process.chdir); a worker thread
  // flips the entry's folders the whole time: each is moved away and replaced by a link to the
  // outside folder, then put back. The outside folder holds files named like the entry's folders,
  // so a walk that stood in it unchecked would delete them. Two settings, each aimed at one check:
  // - entering: empty folders and a hook that waits a millisecond between the walk's look at a
  //   folder and its chdir, so a flip lands in that instant and the chdir follows the link;
  // - way up: folders with files, so the walk spends time inside, parked in the outside folder,
  //   so '..' of a folder moved while the walk is inside is the outside folder.
  // Removing either check makes its setting lose outside files.
  const startFolder = process.cwd();
  afterEach(() => {
    process.chdir(startFolder);
  });

  const FLIPPER = `
    const { workerData, parentPort } = require('node:worker_threads');
    const fs = require('node:fs');
    const path = require('node:path');
    const { entry, outside, park, count, stop } = workerData;
    const flag = new Int32Array(stop);
    let flips = 0;
    parentPort.postMessage('ready');
    while (Atomics.load(flag, 0) === 0) {
      for (let i = 0; i < count; i++) {
        const name = path.join(entry, 's' + i);
        const parked = path.join(park, 'm' + i);
        try {
          if (fs.lstatSync(name).isSymbolicLink()) {
            fs.unlinkSync(name);
            fs.renameSync(parked, name);
          } else {
            fs.renameSync(name, parked);
            fs.symlinkSync(outside, name);
          }
          flips += 1;
        } catch {}
      }
    }
    parentPort.postMessage(flips);
  `;

  const settings = [
    { aim: 'entering', files: 0, waitMs: 1, parkOutside: false },
    { aim: 'way up', files: 30, waitMs: 0, parkOutside: true },
  ];
  for (const { aim, files, waitMs, parkOutside } of settings) {
    for (const run of [1, 2]) {
      it(`loses no outside file while every folder keeps flipping (${aim}, run ${String(run)})`, async () => {
        const { home, entry } = await storedEntry();
        const outside = await makeTempDir('mac-cleaner-outside-');
        const park = parkOutside ? outside : await makeTempDir('mac-cleaner-hold-');
        const count = 60;
        for (let i = 0; i < count; i++) {
          mkdirSync(path.join(entry, `s${String(i)}`), { recursive: true });
          for (let j = 0; j < files; j++) {
            writeFileSync(path.join(entry, `s${String(i)}`, `f${String(j)}`), 'x');
          }
          writeFileSync(path.join(outside, `s${String(i)}`), 'keep me');
        }
        const request = await requestFor(home, entry);
        const stop = new SharedArrayBuffer(4);
        const worker = new Worker(FLIPPER, { eval: true, workerData: { entry, outside, park, count, stop } });
        const flips = new Promise<number>((resolve) => {
          worker.on('message', (message: unknown) => {
            if (typeof message === 'number') {
              resolve(message);
            }
          });
        });
        await new Promise<void>((resolve) => {
          worker.once('message', () => {
            resolve();
          });
        });
        const reply = deleteEntryHere(request, {
          beforeEnter: () => {
            const until = performance.now() + waitMs;
            while (performance.now() < until) {
              // Wait between the look at the folder and the chdir.
            }
          },
        });
        Atomics.store(new Int32Array(stop), 0, 1);
        expect(await flips).toBeGreaterThan(0);
        await worker.terminate();
        expect(readdirSync(outside).filter((name) => name.startsWith('s'))).toHaveLength(count);
        // Done, stopped at a folder that changed, or parts left (a folder met mid-flip): all safe.
        expect(reply.id).toBe(1);
      }, 30_000);
    }
  }
});

describe('the way down to the stored entry', () => {
  const startFolder = process.cwd();
  afterEach(() => {
    process.chdir(startFolder);
  });

  it('deletes nothing outside when the run folder turns into a link between the real-path check and the delete', async () => {
    // The finding of the final review (M1): purgeEntry checked containment on the real path, then
    // looked up the identities by path again; a run folder swapped for a link in between sent the
    // delete to <victim>/items/1. The walk now goes down from the home folder name by name.
    const { home, entry } = await storedEntry();
    await writeTree(entry, { 'mine.bin': 'x' });
    const victim = await makeTempDir('mac-cleaner-victim-');
    await writeTree(victim, { 'items/1/precious.txt': 'keep me', 'items/1/deep/more.txt': 'keep me' });
    const run = path.dirname(path.dirname(entry));
    afterRealPath.set(entry, () => {
      renameSync(run, `${run}-moved`);
      symlinkSync(victim, run);
    });
    const error = await purgeEntry(home, entry).then(() => null, (e: unknown) => e as Error);
    expect(error?.message).toBe(FOLDER_CHANGED);
    expect(readdirSync(path.join(victim, 'items', '1')).sort()).toEqual(['deep', 'precious.txt']);
    expect(existsSync(path.join(victim, 'items', '1', 'deep', 'more.txt'))).toBe(true);
    expect(existsSync(path.join(`${run}-moved`, 'items', '1', 'mine.bin'))).toBe(true);
  });

  it('stops when any folder on the way down is swapped for a link or another folder', async () => {
    const victim = await makeTempDir('mac-cleaner-victim-');
    await writeTree(victim, { 'items/1/precious.txt': 'keep me' });
    for (const swap of ['link', 'folder'] as const) {
      const { home, entry } = await storedEntry();
      await writeTree(entry, { 'mine.bin': 'x' });
      const request = await requestFor(home, entry);
      // Each folder on the way, from the first below home to `items`.
      for (let index = 0; index < request.steps.length; index++) {
        const at = path.join(home, ...request.steps.slice(0, index + 1));
        const reply = deleteEntryHere(request, {
          beforeStep: (i) => {
            if (i === index) {
              renameSync(at, `${at}-moved`);
              if (swap === 'link') {
                symlinkSync(victim, at);
              } else {
                mkdirSync(at);
              }
            }
          },
        });
        // A link is refused as a link; another (empty) folder leaves the way down without the
        // next name, or the entry's identity does not match: either way nothing is deleted.
        if (swap === 'link') {
          expect(reply).toEqual({ id: 1, ok: false, kind: 'changed', deleted: 0 });
        } else {
          expect(reply.ok).toBe(false);
        }
        // Put the way back for the next folder.
        process.chdir(startFolder);
        if (swap === 'link') {
          unlinkSync(at);
        } else {
          rmdirSync(at);
        }
        renameSync(`${at}-moved`, at);
      }
      expect(existsSync(path.join(entry, 'mine.bin'))).toBe(true);
    }
    expect(existsSync(path.join(victim, 'items', '1', 'precious.txt'))).toBe(true);
  });

  it('stops when a folder on the way down turns into a link between its look and the chdir', async () => {
    // The final review's re-check (R1): the purge took the identity of the victim's items/1 through
    // the link (as M1 did), and the run folder is swapped after the walk looked at it. Only the
    // check after each step down stands between this and deleting the victim's items/1.
    const { home, entry } = await storedEntry();
    await writeTree(entry, { 'mine.bin': 'x' });
    const victim = await makeTempDir('mac-cleaner-victim-');
    await writeTree(victim, { 'items/1/precious.txt': 'keep me' });
    const run = path.dirname(path.dirname(entry));
    const request = await requestFor(home, entry);
    const victimEntry = await lstat(path.join(victim, 'items', '1'));
    const runIndex = request.steps.length - 2;
    const reply = deleteEntryHere({ ...request, device: victimEntry.dev, inode: victimEntry.ino }, {
      afterLook: (index) => {
        if (index === runIndex) {
          renameSync(run, `${run}-moved`);
          symlinkSync(victim, run);
        }
      },
    });
    expect(reply).toEqual({ id: 1, ok: false, kind: 'changed', deleted: 0 });
    expect(existsSync(path.join(victim, 'items', '1', 'precious.txt'))).toBe(true);
    expect(existsSync(path.join(`${run}-moved`, 'items', '1', 'mine.bin'))).toBe(true);
  });

  // A test seam reports another device where a real volume would be mounted (S1), one check each.
  it('never steps down into a folder on another volume', async () => {
    const { home, entry } = await storedEntry();
    await writeTree(entry, { 'mine.bin': 'x' });
    const request = await requestFor(home, entry);
    const run = request.steps.at(-2) ?? '';
    const reply = deleteEntryHere(request, {
      deviceOf: (where, name, stats) => (where === 'step' && name === run ? stats.dev + 1 : stats.dev),
    });
    expect(reply).toEqual({ id: 1, ok: false, kind: 'changed', deleted: 0 });
    expect(existsSync(path.join(entry, 'mine.bin'))).toBe(true);
  });

  it('never deletes a stored entry on another volume than its folder', async () => {
    const { home, entry } = await storedEntry();
    await writeTree(entry, { 'mine.bin': 'x' });
    const reply = deleteEntryHere(await requestFor(home, entry), {
      deviceOf: (where, _name, stats) => (where === 'entry' ? stats.dev + 1 : stats.dev),
    });
    expect(reply).toEqual({ id: 1, ok: false, kind: 'changed', deleted: 0 });
    expect(existsSync(path.join(entry, 'mine.bin'))).toBe(true);
  });

  it('never enters a folder inside the entry on another volume, and says so', async () => {
    const { home, entry } = await storedEntry();
    await writeTree(entry, { 'mine.bin': 'x', 'mounted/theirs.bin': 'keep me' });
    const reply = deleteEntryHere(await requestFor(home, entry), {
      deviceOf: (where, name, stats) => (where === 'inside' && name === 'mounted' ? stats.dev + 1 : stats.dev),
    });
    expect(reply).toEqual({ id: 1, ok: false, kind: 'problems', path: 'mounted', code: 'EXDEV', more: 1, deleted: 1 });
    expect(existsSync(path.join(entry, 'mounted', 'theirs.bin'))).toBe(true);
    expect(existsSync(path.join(entry, 'mine.bin'))).toBe(false);
  });

  it('stops when a chdir that failed left the walk somewhere else', async () => {
    // chdir(2) does not move when it fails; the walk checks it anyway (N3). The seam moves into the
    // outside folder, which holds files named like every child of the entry, then throws. With
    // three folders, the first one entered always has siblings after it, which a walk going on in
    // the outside folder would delete there.
    const { home, entry } = await storedEntry();
    await writeTree(entry, { 'a/x': 'x', 'd/x': 'x', 'g/x': 'x', 'f0': 'x', 'f1': 'x', 'f2': 'x' });
    const outside = await makeTempDir('mac-cleaner-outside-');
    await writeTree(outside, { a: 'keep me', d: 'keep me', g: 'keep me', f0: 'keep me', f1: 'keep me', f2: 'keep me' });
    const reply = deleteEntryHere(await requestFor(home, entry), {
      chdir: (name) => {
        if (name === '1') {
          process.chdir(name);
          return;
        }
        process.chdir(outside);
        throw Object.assign(new Error('EACCES: permission denied'), { code: 'EACCES' });
      },
    });
    expect(reply).toEqual({ id: 1, ok: false, kind: 'changed', deleted: 0 });
    expect(readdirSync(outside).sort()).toEqual(['a', 'd', 'f0', 'f1', 'f2', 'g']);
  });

  it('deletes a deep tree level by level with its own stack', async () => {
    // 300 levels keep the test fast (macOS slows down sharply on very deep trees); 5,000 levels,
    // beyond the old recursive walk's stack, were checked by hand (research.md).
    const { home, entry } = await storedEntry();
    mkdirSync(entry);
    process.chdir(entry);
    for (let i = 0; i < 300; i++) {
      mkdirSync('d');
      writeFileSync(`f${String(i)}`, 'x');
      process.chdir('d');
    }
    writeFileSync('bottom.txt', 'x');
    process.chdir(startFolder);
    expect(deleteEntryHere(await requestFor(home, entry))).toEqual({ id: 1, ok: true });
    expect(existsSync(entry)).toBe(false);
  });
});

describe('deleteEntryHere', () => {
  const startFolder = process.cwd();
  afterEach(() => {
    // The walk changes the test process's folder (Vitest runs each test file in its own process).
    process.chdir(startFolder);
  });

  it('stops without touching the outside folder when a folder becomes a link right before it is entered', async () => {
    const { home, entry } = await storedEntry();
    const outside = await outsideFolder(3);
    await writeTree(entry, { 'a/one.bin': 'x', 'b/two.bin': 'y' });
    const request = await requestFor(home, entry);
    const reply = deleteEntryHere(request, {
      beforeEnter: (relativePath) => {
        if (relativePath === 'a') {
          renameSync(path.join(entry, 'a'), path.join(outside, '..', `${path.basename(outside)}-a`));
          symlinkSync(outside, path.join(entry, 'a'));
        }
      },
    });
    expect(reply).toEqual({ id: 1, ok: false, kind: 'changed', deleted: 0 });
    expect(readdirSync(outside).sort()).toEqual(['keep-0.txt', 'keep-1.txt', 'keep-2.txt']);
    expect(lstatSync(path.join(entry, 'a')).isSymbolicLink()).toBe(true);
  });

  it('stops when a folder is replaced by another folder of the same name', async () => {
    const { home, entry } = await storedEntry();
    await writeTree(entry, { 'a/one.bin': 'x' });
    const elsewhere = await makeTempDir('mac-cleaner-hold-');
    const reply = deleteEntryHere(await requestFor(home, entry), {
      beforeEnter: (relativePath) => {
        if (relativePath === 'a') {
          renameSync(path.join(entry, 'a'), path.join(elsewhere, 'a'));
          mkdirSync(path.join(entry, 'a'));
          writeFileSync(path.join(entry, 'a', 'theirs.txt'), 'theirs');
        }
      },
    });
    expect(reply).toEqual({ id: 1, ok: false, kind: 'changed', deleted: 0 });
    expect(existsSync(path.join(entry, 'a', 'theirs.txt'))).toBe(true);
  });

  it('stops on the way up when the folder it works in was moved elsewhere', async () => {
    const { home, entry } = await storedEntry();
    await writeTree(entry, { 'a/b/one.bin': 'x', 'c/two.bin': 'y' });
    const elsewhere = await makeTempDir('mac-cleaner-hold-');
    await writeFile(path.join(elsewhere, 'keep.txt'), 'keep me');
    const reply = deleteEntryHere(await requestFor(home, entry), {
      beforeEnter: (relativePath) => {
        if (relativePath === path.join('a', 'b')) {
          // The walk stands in a; a moves next to keep.txt, so its '..' is now `elsewhere`.
          renameSync(path.join(entry, 'a'), path.join(elsewhere, 'a'));
        }
      },
    });
    expect(reply).toEqual({ id: 1, ok: false, kind: 'changed', deleted: 2 });
    expect(readdirSync(elsewhere).sort()).toEqual(['a', 'keep.txt']);
    expect(existsSync(path.join(entry, 'c', 'two.bin'))).toBe(true);
  });

  it('deletes nothing when the entry or its folder is not the object the purge looked at', async () => {
    const { home, entry } = await storedEntry();
    await writeTree(entry, { 'a.bin': 'x' });
    const request = await requestFor(home, entry);
    expect(deleteEntryHere({ ...request, inode: request.inode + 1 })).toEqual({ id: 1, ok: false, kind: 'changed', deleted: 0 });
    expect(deleteEntryHere({ ...request, homeInode: request.homeInode + 1 })).toEqual({ id: 1, ok: false, kind: 'changed', deleted: 0 });
    expect(deleteEntryHere({ ...request, steps: [...request.steps.slice(0, -1), '..', 'items'] })).toEqual({ id: 1, ok: false, kind: 'changed', deleted: 0 });
    expect(deleteEntryHere({ ...request, name: '..' })).toEqual({ id: 1, ok: false, kind: 'changed', deleted: 0 });
    expect(deleteEntryHere({ ...request, name: '1/a.bin' })).toEqual({ id: 1, ok: false, kind: 'changed', deleted: 0 });
    expect(existsSync(path.join(entry, 'a.bin'))).toBe(true);
  });

  it('deletes a folder tree completely, removing links inside as links', async () => {
    const { home, entry } = await storedEntry();
    const outside = await outsideFolder(2);
    await writeTree(entry, { 'deep/a/b/c/file.bin': 'x', 'top.bin': 'y' });
    symlinkSync(outside, path.join(entry, 'deep', 'link'));
    symlinkSync(path.join(outside, 'keep-0.txt'), path.join(entry, 'file-link'));
    expect(deleteEntryHere(await requestFor(home, entry))).toEqual({ id: 1, ok: true });
    expect(existsSync(entry)).toBe(false);
    expect(readdirSync(outside)).toHaveLength(2);
  });
});

describe('purgeEntry through the forked process', () => {
  it('removes a link inside the entry as a link and keeps what it points to', async () => {
    const { home, entry } = await storedEntry();
    const outside = await outsideFolder(5);
    await writeTree(entry, { 'cache.bin': 'x' });
    await symlink(outside, path.join(entry, 'link'));
    await purgeEntry(home, entry);
    expect(existsSync(entry)).toBe(false);
    expect(await readdir(outside)).toHaveLength(5);
  });

  it('deletes a stored entry that is a single file', async () => {
    const { home, items } = await storedEntry();
    const file = path.join(items, '1');
    await writeFile(file, 'a file');
    await purgeEntry(home, file);
    expect(existsSync(file)).toBe(false);
  });

  it('leaves what it cannot delete and names the first part, with how many more', async () => {
    const { home, entry } = await storedEntry();
    await writeTree(entry, { 'gone.bin': 'x', 'locked/a.bin': 'x', 'locked/b.bin': 'x', 'sealed/c.bin': 'x' });
    await chmod(path.join(entry, 'locked'), 0o500);
    chmodSync(path.join(entry, 'sealed'), 0o000);
    try {
      const error = await purgeEntry(home, entry).then(() => null, (e: unknown) => e as Error);
      expect(error?.message).toMatch(/^Could not delete (locked\/[ab]\.bin|sealed) \((EACCES|EPERM)\) and \d+ more$/);
      expect(existsSync(path.join(entry, 'gone.bin'))).toBe(false);
    } finally {
      await chmod(path.join(entry, 'locked'), 0o700);
      await chmod(path.join(entry, 'sealed'), 0o700);
    }
    // With the permissions back, a second purge deletes the rest.
    await purgeEntry(home, entry);
    expect(existsSync(entry)).toBe(false);
  });

  it('deletes about as fast as Node\'s recursive rm of the same tree', async () => {
    // SC-004 measured by hand: 20,000 files in 1,000 folders took 4.9 s, as long as /bin/rm -rf
    // (research.md). Here two equal trees of 5,000 files, timed against each other, so a busy
    // machine slows both.
    const { home, entry } = await storedEntry();
    const other = path.join(await makeTempDir('mac-cleaner-hold-'), 'tree');
    for (const root of [entry, other]) {
      for (let i = 0; i < 250; i++) {
        const folder = path.join(root, `d${String(i)}`);
        mkdirSync(folder, { recursive: true });
        for (let j = 0; j < 20; j++) {
          writeFileSync(path.join(folder, `f${String(j)}`), 'x');
        }
      }
    }
    let started = performance.now();
    await rm(other, { recursive: true });
    const nodeMs = performance.now() - started;
    started = performance.now();
    await purgeEntry(home, entry);
    const walkMs = performance.now() - started;
    expect(existsSync(entry)).toBe(false);
    // Generous on purpose: a timing check inside `yarn check` must not fail on a busy machine.
    expect(walkMs).toBeLessThan(3 * nodeMs + 3_000);
  }, 60_000);
});

describe('openDeleter', () => {
  const request = { home: '/nowhere', homeDevice: 1, homeInode: 2, steps: ['items'], name: '1', device: 3, inode: 4 };

  interface Fake {
    spawn: () => DeleteProcess;
    killed: () => boolean;
    exit: (detail: string) => void;
    /** How many requests reached the process. */
    sent: () => number;
  }

  /**
   * A process that says it is ready (unless `ready` is false), then never answers or answers with
   * `answer`, and records whether it was killed.
   */
  function fakeProcess(answer?: (id: number) => unknown, ready = true): Fake {
    let killed = false;
    let sent = 0;
    let onMessage: (reply: unknown) => void = () => undefined;
    let onExit: (detail: string) => void = () => undefined;
    return {
      spawn: () => ({
        send: (r) => {
          sent += 1;
          if (answer !== undefined) {
            setTimeout(() => {
              onMessage(answer(r.id));
            }, 1);
          }
        },
        onMessage: (listener) => {
          onMessage = listener;
          if (ready) {
            setTimeout(() => {
              listener({ ready: true });
            }, 0);
          }
        },
        onExit: (listener) => {
          onExit = listener;
        },
        kill: () => {
          killed = true;
        },
      }),
      killed: () => killed,
      sent: () => sent,
      exit: (detail) => {
        onExit(detail);
      },
    };
  }

  it('stops a delete at its time limit and kills the process', async () => {
    const fake = fakeProcess();
    const deleter = openDeleter(fake.spawn, { timeoutMs: 50 });
    expect(await deleter.deleteEntry(request)).toEqual({ ok: false, reason: 'Deleting took longer than 50 ms' });
    expect(fake.killed()).toBe(true);
    expect(limitText(10 * 60 * 1000)).toBe('10 minutes');
  });

  it('says so when the process ends before it answers', async () => {
    const fake = fakeProcess();
    const deleter = openDeleter(fake.spawn, { timeoutMs: 5_000 });
    const outcome = deleter.deleteEntry(request);
    // The request starts after the ones before it, on a later tick.
    await new Promise((resolve) => setTimeout(resolve, 5));
    fake.exit('SIGKILL');
    expect(await outcome).toEqual({ ok: false, reason: 'The deleting process stopped before it finished (SIGKILL)' });
    deleter.close();
  });

  it('says a delete deleted nothing only when the walk said so or the process could not start (restore-protected-places FR-006, FR-007)', async () => {
    const zero = fakeProcess((id) => ({ id, ok: false, kind: 'changed', deleted: 0 }));
    const zeroOutcome = await openDeleter(zero.spawn).deleteEntry(request);
    expect(zeroOutcome).toEqual({ ok: false, reason: FOLDER_CHANGED, nothingDeleted: true });
    const some = fakeProcess((id) => ({ id, ok: false, kind: 'problems', path: 'a', code: 'EACCES', more: 0, deleted: 2 }));
    expect(await openDeleter(some.spawn).deleteEntry(request)).toEqual({ ok: false, reason: 'Could not delete a (EACCES)' });
    const none = (): DeleteProcess => {
      throw new Error('no such file');
    };
    expect(await openDeleter(none).deleteEntry(request)).toEqual({ ok: false, reason: 'The deleting process could not start (no such file)', nothingDeleted: true });
    // A process that never said it was ready never got the request: nothing was deleted, whether
    // it ends (a worker file that does not load) or the time limit stops it.
    const neverReady = fakeProcess(undefined, false);
    const notReady = openDeleter(neverReady.spawn, { timeoutMs: 5_000 }).deleteEntry(request);
    await new Promise((resolve) => setTimeout(resolve, 5));
    neverReady.exit('exit code 1');
    expect(await notReady).toEqual({ ok: false, reason: 'The deleting process ended before it was ready (exit code 1)', nothingDeleted: true });
    expect(neverReady.sent()).toBe(0);
    const slow = fakeProcess(undefined, false);
    expect(await openDeleter(slow.spawn, { timeoutMs: 20 }).deleteEntry(request))
      .toEqual({ ok: false, reason: 'Deleting took longer than 20 ms', nothingDeleted: true });
    // Once it was ready, the time limit and a process that ended leave it unknown.
    const silent = fakeProcess();
    expect(await openDeleter(silent.spawn, { timeoutMs: 20 }).deleteEntry(request)).toEqual({ ok: false, reason: 'Deleting took longer than 20 ms' });
    const ending = fakeProcess();
    const deleter = openDeleter(ending.spawn, { timeoutMs: 5_000 });
    const outcome = deleter.deleteEntry(request);
    await new Promise((resolve) => setTimeout(resolve, 5));
    ending.exit('SIGKILL');
    expect(await outcome).toEqual({ ok: false, reason: 'The deleting process stopped before it finished (SIGKILL)' });
  });

  it('trusts only a reply that parses, for the request it waits for', async () => {
    const wrong = fakeProcess(() => ({ id: 99, ok: true }));
    expect(await openDeleter(wrong.spawn).deleteEntry(request)).toEqual({ ok: false, reason: 'The deleting process sent an answer that is not valid' });
    expect(wrong.killed()).toBe(true);
    const garbled = fakeProcess((id) => ({ id, ok: false, kind: 'problems', path: 'a', code: 'EACCES', more: -1 }));
    expect(await openDeleter(garbled.spawn).deleteEntry(request)).toEqual({ ok: false, reason: 'The deleting process sent an answer that is not valid' });
    expect(garbled.killed()).toBe(true);
    expect(parseReply({ id: 4, ok: false, kind: 'changed', deleted: 0 }, 4)).toEqual({ id: 4, ok: false, kind: 'changed', deleted: 0 });
    // Whether anything was deleted decides whether the item stays restorable: a reply without a
    // valid count is not trusted (restore-protected-places FR-006).
    expect(parseReply({ id: 4, ok: false, kind: 'changed' }, 4)).toBeNull();
    expect(parseReply({ id: 4, ok: false, kind: 'changed', deleted: -1 }, 4)).toBeNull();
    expect(parseReply({ id: 4, ok: false, kind: 'problems', path: 'a', code: 'EACCES', more: 0, deleted: 0.5 }, 4)).toBeNull();
    expect(parseReply({ id: 4, ok: false, kind: 'other' }, 4)).toBeNull();
  });
});
