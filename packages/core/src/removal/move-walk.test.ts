// The checked move never follows a folder swapped for a link, at either end, and moves only the
// object it checked (specs/20261221-121628-checked-moves/). Everything lives in the temporary
// folder: the fake homes, their quarantine and the "protected" folders a swapped link points to.
import { chmodSync, lstatSync, mkdirSync, readdirSync, renameSync, rmdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { lstat, mkdir } from 'node:fs/promises';
import type { Stats } from 'node:fs';
import path from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { makeTempDir, writeTree } from '../testing/fixture.ts';
import { openDeleter, parseMoveReply } from './delete-protocol.ts';
import type { DeleteProcess } from './delete-protocol.ts';
import { quarantineRoot } from './journal.ts';
import { moveEntryHere } from './move-walk.ts';
import type { MoveHooks, MoveRequest } from './move-walk.ts';

const STAGING = '.MacCleaner-moving-run-1';

interface Home {
  home: string;
  /** The item: `~/Library/Caches/com.x/item` (a folder with one file, or a file). */
  item: string;
  /** The run's items folder. */
  items: string;
  /** A folder standing in for one macOS protects, with three files. */
  guarded: string;
  /** A plain folder in the home folder, to move things to. */
  aside: string;
}

async function fakeHome(kind: 'folder' | 'file' = 'folder'): Promise<Home> {
  const home = await makeTempDir('mac-cleaner-home-');
  const item = path.join(home, 'Library/Caches/com.x/item');
  await writeTree(home, kind === 'folder' ? { 'Library/Caches/com.x/item/a.bin': 'cache' } : { 'Library/Caches/com.x/item': 'cache' });
  const items = path.join(quarantineRoot(home), 'run', 'items');
  await mkdir(items, { recursive: true });
  const guarded = path.join(home, 'Protected/Messages');
  await writeTree(guarded, { 'one.db': 'secret', 'two.db': 'secret', 'three.db': 'secret' });
  const aside = path.join(home, 'aside');
  await mkdir(aside);
  return { home, item, items, guarded, aside };
}

/** The request moveChecked would send for a move from `from` to `to`. */
async function requestFor(
  home: string,
  from: string,
  to: string,
  options: { create?: number; checked?: Stats } = {},
): Promise<MoveRequest> {
  const anchor = await lstat(home);
  const item = options.checked ?? await lstat(from);
  const split = (p: string): { steps: string[]; name: string } => {
    const parts = path.relative(home, p).split(path.sep);
    return { steps: parts.slice(0, -1), name: parts.at(-1) ?? '' };
  };
  const a = split(from);
  const b = split(to);
  let shared = 0;
  while (shared < a.steps.length && shared < b.steps.length && a.steps[shared] === b.steps[shared]) {
    shared += 1;
  }
  return {
    id: 1,
    op: 'move',
    home,
    homeDevice: anchor.dev,
    homeInode: anchor.ino,
    from: a,
    to: { ...b, create: options.create ?? 0 },
    shared,
    staging: STAGING,
    device: item.dev,
    inode: item.ino,
  };
}

/** Swaps the folder at `p` for a link to `target`, keeping the real folder at `p-real`. */
function swapForLink(p: string, target: string): void {
  renameSync(p, `${p}-real`);
  symlinkSync(target, p);
}

const ino = (p: string): number => lstatSync(p).ino;
const names = (p: string): string[] => readdirSync(p).sort();
const exists = (p: string): boolean => {
  try {
    lstatSync(p);
    return true;
  } catch {
    return false;
  }
};
/** Every staging name left anywhere in the home folder's Library and the home folder itself. */
const leftovers = (h: Home): string[] => [...readdirSync(h.home), ...readdirSync(path.join(h.home, 'Library'))].filter((n) => n.startsWith('.MacCleaner'));

describe('moveEntryHere', () => {
  const startFolder = process.cwd();
  afterEach(() => {
    // The walk changes the test process's folder (Vitest runs each test file in its own process).
    process.chdir(startFolder);
  });

  it('moves the item into the run in two steps and leaves nothing at the staging name', async () => {
    const h = await fakeHome();
    const before = ino(h.item);
    const points: string[] = [];
    const reply = moveEntryHere(await requestFor(h.home, h.item, path.join(h.items, '1')), { at: (p) => points.push(p) });
    expect(reply).toEqual({ id: 1, op: 'move', kind: 'moved' });
    expect(ino(path.join(h.items, '1'))).toBe(before);
    expect(exists(h.item)).toBe(false);
    expect(leftovers(h)).toEqual([]);
    expect(points).toContain('step1.done');
    expect(points).toContain('step2.done');
  });

  it('moves it back out of the run, creating the missing folders on the way', async () => {
    const h = await fakeHome();
    const stored = path.join(h.items, '1');
    renameSync(h.item, stored);
    const original = path.join(h.home, 'Library/Caches/new/deeper/item');
    const reply = moveEntryHere(await requestFor(h.home, stored, original, { create: 2 }));
    expect(reply).toEqual({ id: 1, op: 'move', kind: 'moved' });
    expect(names(original)).toEqual(['a.bin']);
  });

  describe('a folder above the item swapped for a link', () => {
    for (const [index, folder] of ['Library', 'Library/Caches', 'Library/Caches/com.x'].entries()) {
      for (const point of ['look', 'enter'] as const) {
        it(`never moves what the link points to (${folder}, ${point})`, async () => {
          const h = await fakeHome();
          // The protected folder holds an `item` too, as the reviewer's decoy did.
          await writeTree(h.guarded, { 'com.x/item/secret.db': 'secret', 'Caches/com.x/item/secret.db': 'secret', 'item/secret.db': 'secret' });
          const before = names(h.guarded);
          const request = await requestFor(h.home, h.item, path.join(h.items, '1'));
          const reply = moveEntryHere(request, {
            at: (p) => {
              if (p === `source.${point}.${String(index)}`) {
                swapForLink(path.join(h.home, folder), h.guarded);
              }
            },
          });
          expect(reply).toMatchObject({ kind: 'refused', code: expect.stringMatching(/CHANGED|ENOENT|ENOTDIR/) as unknown });
          expect(names(h.guarded)).toEqual(before);
          expect(exists(path.join(h.items, '1'))).toBe(false);
        });
      }
    }
  });

  describe('a folder on the quarantine side swapped for a link', () => {
    const quarantineSteps = ['Library', 'Library/Application Support', 'Library/Application Support/MacCleaner', 'Library/Application Support/MacCleaner/Quarantine', 'Library/Application Support/MacCleaner/Quarantine/run', 'Library/Application Support/MacCleaner/Quarantine/run/items'];
    for (const [index, folder] of quarantineSteps.entries()) {
      it(`never plants the item where the link points (${folder.split('/').at(-1) ?? ''}, before the move)`, async () => {
        const h = await fakeHome();
        const before = names(h.guarded);
        const reply = moveEntryHere(await requestFor(h.home, h.item, path.join(h.items, '1')), {
          at: (p) => {
            if (p === `target.enter.${String(index)}`) {
              swapForLink(path.join(h.home, folder), h.guarded);
            }
          },
        });
        expect(reply).toMatchObject({ kind: 'refused' });
        expect(names(h.guarded)).toEqual(before);
        // The item stays in its real folder (renamed aside by the swap when it lies above it).
        const swapped = path.join(h.home, folder);
        const real = h.item.startsWith(`${swapped}/`) ? `${swapped}-real${h.item.slice(swapped.length)}` : h.item;
        expect(names(real)).toEqual(['a.bin']);
      });
    }

    for (const point of ['look', 'enter'] as const) {
      it(`puts the item back when the run's items folder is swapped between the two steps (${point})`, async () => {
        const h = await fakeHome();
        const before = names(h.guarded);
        const itemIno = ino(h.item);
        const reply = moveEntryHere(await requestFor(h.home, h.item, path.join(h.items, '1')), {
          at: (p) => {
            if (p === `again.${point}.5`) {
              swapForLink(h.items, h.guarded);
            }
          },
        });
        expect(reply).toEqual({ id: 1, op: 'move', kind: 'put-back', code: 'CHANGED' });
        expect(names(h.guarded)).toEqual(before);
        expect(ino(h.item)).toBe(itemIno);
        expect(leftovers(h)).toEqual([]);
      });
    }

    it('puts the item back when a folder on the quarantine side is replaced by another plain folder between the two steps', async () => {
      const h = await fakeHome();
      const itemIno = ino(h.item);
      const reply = moveEntryHere(await requestFor(h.home, h.item, path.join(h.items, '1')), {
        at: (p) => {
          if (p === 'again.look.4') {
            const run = path.dirname(h.items);
            renameSync(run, `${run}-real`);
            mkdirSync(path.join(run, 'items'), { recursive: true });
          }
        },
      });
      expect(reply).toEqual({ id: 1, op: 'move', kind: 'put-back', code: 'CHANGED' });
      expect(ino(h.item)).toBe(itemIno);
      expect(names(h.items)).toEqual([]);
    });
  });

  it('refuses when the shared folder is replaced between the two walks, before anything moves', async () => {
    const h = await fakeHome();
    const reply = moveEntryHere(await requestFor(h.home, h.item, path.join(h.items, '1')), {
      at: (p) => {
        if (p === 'source.look.0') {
          // Another plain ~/Library, holding the item's folders: not the one the destination walk passed.
          renameSync(path.join(h.home, 'Library'), path.join(h.home, 'Library-real'));
          mkdirSync(path.join(h.home, 'Library'));
          renameSync(path.join(h.home, 'Library-real/Caches'), path.join(h.home, 'Library/Caches'));
        }
      },
    });
    expect(reply).toEqual({ id: 1, op: 'move', kind: 'refused', code: 'CHANGED' });
    expect(names(path.join(h.home, 'Library/Caches/com.x/item'))).toEqual(['a.bin']);
  });

  it('puts the item back from its own folder when a folder above it moved right before the first step', async () => {
    const h = await fakeHome();
    const reply = moveEntryHere(await requestFor(h.home, h.item, path.join(h.items, '1')), {
      at: (p) => {
        if (p === 'source.ready') {
          // `..` from the item's folder now leads to ~/aside, not to ~/Library.
          renameSync(path.join(h.home, 'Library/Caches'), path.join(h.aside, 'Caches'));
        }
      },
    });
    expect(reply).toEqual({ id: 1, op: 'move', kind: 'put-back', code: 'CHANGED' });
    expect(names(path.join(h.aside, 'Caches/com.x/item'))).toEqual(['a.bin']);
    expect(names(h.aside)).toEqual(['Caches']);
  });

  it('refuses when something stands at the destination, and when something stands at the staging name', async () => {
    const h = await fakeHome();
    writeFileSync(path.join(h.items, '1'), 'in the way');
    expect(moveEntryHere(await requestFor(h.home, h.item, path.join(h.items, '1')))).toMatchObject({ kind: 'refused', code: 'EXISTS' });
    const g = await fakeHome();
    writeFileSync(path.join(g.home, 'Library', STAGING), 'in the way');
    expect(moveEntryHere(await requestFor(g.home, g.item, path.join(g.items, '1')))).toMatchObject({ kind: 'refused', code: 'STAGING' });
    expect(exists(h.item) && exists(g.item)).toBe(true);
  });

  it('puts a file item back instead of replacing a file that appeared at the destination between the steps', async () => {
    const h = await fakeHome('file');
    const itemIno = ino(h.item);
    const reply = moveEntryHere(await requestFor(h.home, h.item, path.join(h.items, '1')), {
      at: (p) => {
        if (p === 'again.look.0') {
          writeFileSync(path.join(h.items, '1'), 'planted');
        }
      },
    });
    expect(reply).toEqual({ id: 1, op: 'move', kind: 'put-back', code: 'EXISTS' });
    expect(ino(h.item)).toBe(itemIno);
    expect(lstatSync(path.join(h.items, '1')).size).toBe('planted'.length);
  });

  it('refuses a link, an item that is not the checked object, and an item on another volume', async () => {
    const h = await fakeHome();
    const request = await requestFor(h.home, h.item, path.join(h.items, '1'));
    expect(moveEntryHere({ ...request, inode: request.inode + 1 })).toMatchObject({ kind: 'refused', code: 'NOT_ITEM' });
    const otherVolume: MoveHooks = { deviceOf: (where, _name, stats) => (where === 'item' ? stats.dev + 1 : stats.dev) };
    expect(moveEntryHere(request, otherVolume)).toMatchObject({ kind: 'refused', code: 'CHANGED' });
    const stepOnOtherVolume: MoveHooks = { deviceOf: (where, name, stats) => (where === 'step' && name === 'com.x' ? stats.dev + 1 : stats.dev) };
    expect(moveEntryHere(request, stepOnOtherVolume)).toMatchObject({ kind: 'refused', code: 'CHANGED' });
    renameSync(h.item, `${h.item}-real`);
    symlinkSync(`${h.item}-real`, h.item);
    expect(moveEntryHere(await requestFor(h.home, h.item, path.join(h.items, '1'), { checked: lstatSync(h.item) })))
      .toMatchObject({ kind: 'refused', code: 'LINK' });
    expect(names(h.items)).toEqual([]);
  });

  it('refuses a request whose names are not plain or whose shared part is not shared', async () => {
    const h = await fakeHome();
    const request = await requestFor(h.home, h.item, path.join(h.items, '1'));
    for (const bad of [
      { ...request, from: { ...request.from, name: '..' } },
      { ...request, to: { ...request.to, steps: [...request.to.steps.slice(0, -1), 'a/b'] } },
      { ...request, staging: '' },
      { ...request, shared: request.shared + 1 },
      { ...request, to: { ...request.to, create: request.to.steps.length } },
      { ...request, home: 'relative' },
      // The first step named differently at the two ends, though `shared` says they share it.
      { ...request, to: { ...request.to, steps: ['Other', ...request.to.steps.slice(1)] } },
    ]) {
      expect(moveEntryHere(bad)).toEqual({ id: 1, op: 'move', kind: 'refused', code: 'REQUEST' });
    }
    expect(exists(h.item)).toBe(true);
  });

  it('leaves another object that took the item\'s name before the first step at the staging name, and moves nothing else', async () => {
    const h = await fakeHome();
    const reply = moveEntryHere(await requestFor(h.home, h.item, path.join(h.items, '1')), {
      at: (p) => {
        if (p === 'source.ready') {
          renameSync(h.item, path.join(h.aside, 'item'));
          mkdirSync(h.item);
        }
      },
    });
    expect(reply).toEqual({ id: 1, op: 'move', kind: 'stranded', where: 'staging', other: true, code: 'NOT_ITEM' });
    expect(names(h.items)).toEqual([]);
    expect(names(path.join(h.aside, 'item'))).toEqual(['a.bin']);
  });

  it('never moves another object swapped in at the staging name between the steps', async () => {
    const h = await fakeHome();
    const staged = path.join(h.home, 'Library', STAGING);
    const points: string[] = [];
    const reply = moveEntryHere(await requestFor(h.home, h.item, path.join(h.items, '1')), {
      at: (p) => {
        points.push(p);
        if (p === 'again.look.0') {
          renameSync(staged, path.join(h.aside, 'taken'));
          mkdirSync(staged);
        }
      },
    });
    expect(reply).toEqual({ id: 1, op: 'move', kind: 'stranded', where: 'staging', other: true, code: 'NOT_ITEM' });
    expect(names(h.items)).toEqual([]);
    // The second step never ran: the other object was not even briefly in the run.
    expect(points).not.toContain('step2.done');
  });

  it('takes another object that reached the destination straight out to a fresh name, never the staging name', async () => {
    const h = await fakeHome();
    const reply = moveEntryHere(await requestFor(h.home, h.item, path.join(h.items, '1')), {
      at: (p) => {
        if (p === 'step2.done') {
          renameSync(path.join(h.items, '1'), path.join(h.aside, 'taken'));
          mkdirSync(path.join(h.items, '1'));
        }
      },
    });
    expect(reply).toMatchObject({ id: 1, op: 'move', kind: 'stranded', where: 'shared', other: true, code: 'NOT_ITEM' });
    const out = (reply as { name: string }).name;
    expect(out).toMatch(/^\.MacCleaner-other-[0-9a-f]{16}$/);
    expect(names(h.items)).toEqual([]);
    expect(lstatSync(path.join(h.home, 'Library', out)).isDirectory()).toBe(true);
  });

  it('takes another object swapped in at the staging name right after its look straight back out of a protected place (review NIT-1)', async () => {
    // A restore into ~/Documents/proj: the shared folder is the home folder.
    const h = await fakeHome('file');
    const stored = path.join(h.items, '1');
    renameSync(h.item, stored);
    await mkdir(path.join(h.home, 'Documents/proj'), { recursive: true });
    const original = path.join(h.home, 'Documents/proj/report.txt');
    const staged = path.join(h.home, STAGING);
    const reply = moveEntryHere(await requestFor(h.home, stored, original), {
      at: (p) => {
        if (p === 'again.ready') {
          // In the instant after the look at the staging name: another program's file there.
          renameSync(staged, path.join(h.aside, 'taken'));
          writeFileSync(staged, 'planted');
        }
        if (p === 'step2.done') {
          // And it holds the staging name again, so a take-back by that name would fail.
          writeFileSync(staged, 'again');
        }
      },
    });
    expect(reply).toMatchObject({ kind: 'stranded', where: 'shared', other: true, code: 'NOT_ITEM' });
    expect(exists(original)).toBe(false);
    expect(readdirSync(path.join(h.home, 'Documents/proj'))).toEqual([]);
  });

  it('never puts the item back onto something that appeared at its place, and says where it is', async () => {
    // A file item: a rename would replace a file standing at its place.
    const h = await fakeHome('file');
    const reply = moveEntryHere(await requestFor(h.home, h.item, path.join(h.items, '1')), {
      at: (p) => {
        if (p === 'again.look.5') {
          swapForLink(h.items, h.guarded);
          writeFileSync(h.item, 'appeared');
        }
      },
    });
    expect(reply).toEqual({ id: 1, op: 'move', kind: 'stranded', where: 'staging', other: false, code: 'CHANGED' });
    expect(lstatSync(path.join(h.home, 'Library', STAGING)).size).toBe('cache'.length);
    expect(lstatSync(h.item).size).toBe('appeared'.length);
  });

  it('never puts back another object that took the staging name before the put-back looked', async () => {
    const h = await fakeHome();
    const staged = path.join(h.home, 'Library', STAGING);
    const reply = moveEntryHere(await requestFor(h.home, h.item, path.join(h.items, '1')), {
      at: (p) => {
        if (p === 'again.look.5') {
          swapForLink(h.items, h.guarded);
        }
        if (p === 'back.look.0') {
          renameSync(staged, path.join(h.aside, 'taken'));
          mkdirSync(staged);
        }
      },
    });
    expect(reply).toEqual({ id: 1, op: 'move', kind: 'stranded', where: 'staging', other: true, code: 'CHANGED' });
    expect(exists(h.item)).toBe(false);
  });

  it('refuses a step that is not a folder at its look, before trying to enter it', async () => {
    const h = await fakeHome();
    const request = await requestFor(h.home, h.item, path.join(h.items, '1'));
    renameSync(h.items, `${h.items}-real`);
    writeFileSync(h.items, 'a file where the folder was');
    // Entering a file would fail too (ENOTDIR); the look refuses it first, as changed.
    expect(moveEntryHere(request)).toEqual({ id: 1, op: 'move', kind: 'refused', code: 'CHANGED' });
  });

  it('starts from the home folder it was given: another folder at that path refuses', async () => {
    const h = await fakeHome();
    const request = await requestFor(h.home, h.item, path.join(h.items, '1'));
    expect(moveEntryHere({ ...request, homeInode: request.homeInode + 1 })).toEqual({ id: 1, op: 'move', kind: 'refused', code: 'CHANGED' });
    expect(names(h.item)).toEqual(['a.bin']);
  });

  it('takes another object swapped in right before the put-back straight out of the item\'s place (review SHOULD-2)', async () => {
    const h = await fakeHome();
    const staged = path.join(h.home, 'Library', STAGING);
    const reply = moveEntryHere(await requestFor(h.home, h.item, path.join(h.items, '1')), {
      at: (p) => {
        if (p === 'again.look.5') {
          swapForLink(h.items, h.guarded);
        }
        if (p === 'back.ready') {
          renameSync(staged, path.join(h.aside, 'taken'));
          mkdirSync(staged);
        }
      },
    });
    expect(reply).toMatchObject({ id: 1, op: 'move', kind: 'stranded', where: 'shared', other: true, code: 'CHANGED' });
    // Nothing of the other program's stays at the item's place.
    expect(exists(h.item)).toBe(false);
    expect(lstatSync(path.join(h.home, 'Library', (reply as { name: string }).name)).isDirectory()).toBe(true);
  });

  it('never leaves another object at a protected place it was put back into (the review\'s put-back plant)', async () => {
    // Mac Cleaner removes a container out of ~/Library/Containers; step two fails (something at
    // the run's entry), and right before the put-back another program swaps the staging name.
    const h = await fakeHome();
    const container = path.join(h.home, 'Library/Containers/com.x');
    await writeTree(container, { 'Data/prefs': 'user' });
    const staged = path.join(h.home, 'Library', STAGING);
    const reply = moveEntryHere(await requestFor(h.home, container, path.join(h.items, '1')), {
      at: (p) => {
        if (p === 'again.look.0') {
          writeFileSync(path.join(h.items, '1'), 'in the way');
        }
        if (p === 'back.ready') {
          renameSync(staged, path.join(h.aside, 'taken'));
          mkdirSync(path.join(staged, 'Data'), { recursive: true });
          writeFileSync(path.join(staged, 'Data/prefs'), 'planted');
        }
      },
    });
    expect(reply).toMatchObject({ kind: 'stranded', where: 'shared', other: true, code: 'EXISTS' });
    expect(exists(container)).toBe(false);
  });

  it('never moves the user\'s own item out: one swapped back in before the move out is put back (re-review RR-3)', async () => {
    const h = await fakeHome();
    const staged = path.join(h.home, 'Library', STAGING);
    const itemIno = ino(h.item);
    let swapped = false;
    const reply = moveEntryHere(await requestFor(h.home, h.item, path.join(h.items, '1')), {
      at: (p) => {
        if (p === 'again.look.0') {
          writeFileSync(path.join(h.items, '1'), 'in the way');
        }
        if (p === 'back.ready') {
          renameSync(staged, path.join(h.aside, 'stolen'));
          mkdirSync(staged);
        }
      },
      // Between the look at what landed and the move out, the user's item comes back to its place.
      freshName: () => {
        if (!swapped) {
          swapped = true;
          renameSync(h.item, path.join(h.aside, 'planted'));
          renameSync(path.join(h.aside, 'stolen'), h.item);
        }
        return 'fixed0000';
      },
    });
    expect(reply).toEqual({ id: 1, op: 'move', kind: 'put-back', code: 'EXISTS' });
    expect(ino(h.item)).toBe(itemIno);
    expect(exists(path.join(h.home, 'Library', '.MacCleaner-other-fixed0000'))).toBe(false);
  });

  it('moves out only the object it looked at: a third one swapped in before the move out stays, as not the user\'s item (re-review RR-3)', async () => {
    const h = await fakeHome();
    const staged = path.join(h.home, 'Library', STAGING);
    let swapped = false;
    const reply = moveEntryHere(await requestFor(h.home, h.item, path.join(h.items, '1')), {
      at: (p) => {
        if (p === 'again.look.0') {
          writeFileSync(path.join(h.items, '1'), 'in the way');
        }
        if (p === 'back.ready') {
          renameSync(staged, path.join(h.aside, 'stolen'));
          mkdirSync(staged);
        }
      },
      freshName: () => {
        if (!swapped) {
          swapped = true;
          renameSync(h.item, path.join(h.aside, 'landed'));
          mkdirSync(h.item);
        }
        return 'fixed0001';
      },
    });
    expect(reply).toEqual({ id: 1, op: 'move', kind: 'stranded', where: 'place', other: true, code: 'EXISTS' });
    expect(exists(path.join(h.home, 'Library', '.MacCleaner-other-fixed0001'))).toBe(false);
    expect(lstatSync(h.item).isDirectory()).toBe(true);
  });

  it('says another object stands at the item\'s place when it cannot be moved out', async () => {
    const h = await fakeHome();
    const staged = path.join(h.home, 'Library', STAGING);
    const reply = moveEntryHere(await requestFor(h.home, h.item, path.join(h.items, '1')), {
      at: (p) => {
        if (p === 'again.look.5') {
          swapForLink(h.items, h.guarded);
        }
        if (p === 'back.ready') {
          renameSync(staged, path.join(h.aside, 'taken'));
          mkdirSync(staged);
          // Every fresh name is taken: the move out cannot be made.
          mkdirSync(path.join(h.home, 'Library', '.MacCleaner-other-taken'));
        }
      },
      freshName: () => 'taken',
    });
    expect(reply).toEqual({ id: 1, op: 'move', kind: 'stranded', where: 'place', other: true, code: 'CHANGED' });
  });

  it('puts the item back from its folder when the folder above cannot be looked at after step one (review NIT-4)', async () => {
    const h = await fakeHome();
    const itemIno = ino(h.item);
    const reply = moveEntryHere(await requestFor(h.home, h.item, path.join(h.items, '1')), {
      at: (p) => {
        if (p === 'step1.done') {
          // Search permission on ~/Library/Caches taken away: `..` from the item's folder cannot be looked at.
          chmodSync(path.join(h.home, 'Library/Caches'), 0o600);
        }
      },
    });
    chmodSync(path.join(h.home, 'Library/Caches'), 0o700);
    // A precise answer from the walk (not an error out of it), naming where the item is.
    expect(reply).toEqual({ id: 1, op: 'move', kind: 'stranded', where: 'staging', other: false, code: 'CHANGED' });
    expect(ino(path.join(h.home, 'Library', STAGING))).toBe(itemIno);
  });

  it('puts the item back when the walk back cannot reach its folder, and otherwise says it is at the staging name', async () => {
    const h = await fakeHome();
    const reply = moveEntryHere(await requestFor(h.home, h.item, path.join(h.items, '1')), {
      at: (p) => {
        if (p === 'again.look.5') {
          swapForLink(h.items, h.guarded);
          // The item's folder is replaced too: the walk back refuses it.
          renameSync(path.join(h.home, 'Library/Caches/com.x'), path.join(h.aside, 'com.x'));
          mkdirSync(path.join(h.home, 'Library/Caches/com.x'));
        }
      },
    });
    expect(reply).toEqual({ id: 1, op: 'move', kind: 'stranded', where: 'staging', other: false, code: 'CHANGED' });
    expect(names(path.join(h.home, 'Library', STAGING))).toEqual(['a.bin']);
    expect(names(path.join(h.home, 'Library/Caches/com.x'))).toEqual([]);
  });

  describe('the folders a restore makes on the way', () => {
    /** A stored entry and a request to restore it to ~/a/b/item, with ~/a and ~/a/b missing. */
    async function restoreSetup(): Promise<{ h: Home; request: MoveRequest }> {
      const h = await fakeHome();
      const stored = path.join(h.items, '1');
      renameSync(h.item, stored);
      return { h, request: await requestFor(h.home, stored, path.join(h.home, 'a/b/item'), { create: 2 }) };
    }

    it('removes the folders it made when the move does not happen', async () => {
      const { h, request } = await restoreSetup();
      expect(moveEntryHere({ ...request, inode: request.inode + 1 })).toMatchObject({ kind: 'refused', code: 'NOT_ITEM' });
      expect(exists(path.join(h.home, 'a'))).toBe(false);
    });

    it('never creates more than it may: a missing folder above the ones it may make refuses', async () => {
      const { h, request } = await restoreSetup();
      expect(moveEntryHere({ ...request, to: { ...request.to, create: 1 } })).toMatchObject({ kind: 'refused', code: 'ENOENT' });
      expect(exists(path.join(h.home, 'a'))).toBe(false);
    });

    it('keeps a folder it made that was replaced since by another folder', async () => {
      const { h, request } = await restoreSetup();
      let theirs = 0;
      const reply = moveEntryHere(request, {
        at: (p) => {
          if (p === 'target.look.1') {
            renameSync(path.join(h.home, 'a'), path.join(h.aside, 'a-made'));
            mkdirSync(path.join(h.home, 'a'));
            theirs = ino(path.join(h.home, 'a'));
          }
        },
      });
      // The destination walk notices the replacement on its second pass and puts the item back.
      expect(reply).toMatchObject({ kind: 'put-back', code: 'CHANGED' });
      expect(ino(path.join(h.home, 'a'))).toBe(theirs);
      expect(exists(path.join(h.items, '1'))).toBe(true);
    });

    it('never removes a folder someone else made on the way while it was making it', async () => {
      const { h, request } = await restoreSetup();
      const reply = moveEntryHere({ ...request, inode: request.inode + 1 }, {
        at: (p) => {
          if (p === 'target.look.1') {
            mkdirSync(path.join(h.home, 'a/b'));
          }
        },
      });
      expect(reply).toMatchObject({ kind: 'refused', code: 'NOT_ITEM' });
      expect(lstatSync(path.join(h.home, 'a/b')).isDirectory()).toBe(true);
    });

    it('makes nothing inside a folder on the way that became a link', async () => {
      const { h, request } = await restoreSetup();
      const outside = await makeTempDir('mac-cleaner-outside-');
      const reply = moveEntryHere(request, {
        at: (p) => {
          if (p === 'target.look.1') {
            rmdirSync(path.join(h.home, 'a'));
            symlinkSync(outside, path.join(h.home, 'a'));
          }
        },
      });
      expect(reply).toMatchObject({ kind: 'refused' });
      expect(readdirSync(outside)).toEqual([]);
      expect(exists(path.join(h.items, '1'))).toBe(true);
    });
  });
});

describe('moves through the forked process', () => {
  it('moves into the run and back', async () => {
    const h = await fakeHome();
    const deleter = openDeleter();
    try {
      const into = await requestFor(h.home, h.item, path.join(h.items, '1'));
      expect(await deleter.moveEntry(into)).toEqual({ id: 1, op: 'move', kind: 'moved' });
      const back = await requestFor(h.home, path.join(h.items, '1'), h.item);
      expect(await deleter.moveEntry(back)).toEqual({ id: 2, op: 'move', kind: 'moved' });
    } finally {
      deleter.close();
    }
    expect(names(h.item)).toEqual(['a.bin']);
  });
});

describe('move replies', () => {
  it('trusts only a reply that parses, for the request it waits for', () => {
    expect(parseMoveReply({ id: 4, op: 'move', kind: 'moved' }, 4)).toEqual({ id: 4, op: 'move', kind: 'moved' });
    expect(parseMoveReply({ id: 4, op: 'move', kind: 'stranded', where: 'staging', other: false, code: 'CHANGED' }, 4))
      .toEqual({ id: 4, op: 'move', kind: 'stranded', where: 'staging', other: false, code: 'CHANGED' });
    expect(parseMoveReply({ id: 4, op: 'move', kind: 'stranded', where: 'shared', other: true, code: 'NOT_ITEM', name: '.MacCleaner-other-ab12' }, 4))
      .toEqual({ id: 4, op: 'move', kind: 'stranded', where: 'shared', other: true, code: 'NOT_ITEM', name: '.MacCleaner-other-ab12' });
    for (const bad of [
      { id: 5, op: 'move', kind: 'moved' },
      { id: 4, kind: 'moved' },
      { id: 4, op: 'move', kind: 'refused' },
      { id: 4, op: 'move', kind: 'refused', code: 'lower case' },
      { id: 4, op: 'move', kind: 'stranded', where: 'elsewhere', other: false, code: 'CHANGED' },
      { id: 4, op: 'move', kind: 'stranded', where: 'staging', code: 'CHANGED' },
      { id: 4, op: 'move', kind: 'other', code: 'CHANGED' },
      { id: 4, op: 'move', kind: 'stranded', where: 'shared', other: true, code: 'NOT_ITEM', name: '../.MacCleaner-other-x' },
      { id: 4, op: 'move', kind: 'stranded', where: 'shared', other: true, code: 'NOT_ITEM', name: 'elsewhere' },
    ]) {
      expect(parseMoveReply(bad, 4)).toBeNull();
    }
  });

  it('answers no-answer at the time limit and kills the process', async () => {
    let killed = false;
    const silent = (): DeleteProcess => ({
      send: () => undefined,
      onMessage: () => undefined,
      onExit: () => undefined,
      kill: () => {
        killed = true;
      },
    });
    const deleter = openDeleter(silent, { moveTimeoutMs: 50 });
    const h = await fakeHome();
    expect(await deleter.moveEntry(await requestFor(h.home, h.item, path.join(h.items, '1'))))
      .toEqual({ kind: 'no-answer', reason: 'It took longer than 50 ms' });
    expect(killed).toBe(true);
  });
});
