import { link, lstat, mkdir, readdir, readlink, rename, symlink, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { makeTempDir, writeTree } from '../testing/fixture.ts';
import type { Deleter, MoveAnswer } from './delete-protocol.ts';
import { quarantineRoot, runDir } from './journal.ts';
import { adoptStored, heldListing, moveChecked } from './moves.ts';
import type { CheckedMove } from './moves.ts';
import { exists } from './test-fixture.ts';

/** A home with ~/cache/item.bin and an empty run, and the move of the item into the run. */
async function setup(): Promise<{ home: string; stored: string; move: CheckedMove }> {
  const home = await makeTempDir('mac-cleaner-home-');
  await writeTree(home, { 'cache/item.bin': 'data' });
  const stored = path.join(quarantineRoot(home), 'run-1', 'items');
  await mkdir(stored, { recursive: true });
  const item = await lstat(path.join(home, 'cache/item.bin'));
  return {
    home,
    stored,
    move: { from: path.join(home, 'cache/item.bin'), to: path.join(stored, '1'), device: item.dev, inode: item.ino, staging: '.MacCleaner-moving-run-1-1' },
  };
}

/** A deleter whose move does `act` and answers `answer` (as a process that died would: no answer). */
function fakeMover(answer: MoveAnswer, act: () => Promise<void> = () => Promise.resolve()): Deleter {
  return {
    deleteEntry: () => Promise.resolve({ ok: false, reason: 'not here' }),
    moveEntry: async () => {
      await act();
      return answer;
    },
    close: () => undefined,
  };
}

describe('moveChecked', () => {
  it('moves the checked object into the run, and back out to its place', async () => {
    const { home, move } = await setup();
    expect(await moveChecked(home, move)).toEqual({ status: 'moved' });
    expect((await lstat(move.to)).ino).toBe(move.inode);
    expect(await exists(move.from)).toBe(false);
    expect(await moveChecked(home, { ...move, from: move.to, to: move.from, staging: '.MacCleaner-restoring-run-1-1' })).toEqual({ status: 'moved' });
    expect((await lstat(move.from)).ino).toBe(move.inode);
    // Nothing is left at either staging name (both in ~/, the deepest folder both ends share).
    expect((await readdir(home)).filter((n) => n.startsWith('.MacCleaner'))).toEqual([]);
  });

  it('refuses a destination that is a dangling link, and keeps both ends as they were', async () => {
    const { home, stored, move } = await setup();
    await writeFile(path.join(stored, '1'), 'stored');
    const storedIno = (await lstat(path.join(stored, '1'))).ino;
    const destination = path.join(home, 'cache', 'restored.bin');
    await symlink(path.join(home, 'nowhere'), destination);
    const outcome = await moveChecked(home, { from: path.join(stored, '1'), to: destination, device: move.device, inode: storedIno, staging: 's' });
    expect(outcome).toEqual({ status: 'refused', reason: 'Refused to move: the destination exists' });
    expect(await readlink(destination)).toBe(path.join(home, 'nowhere'));
    expect(await exists(path.join(stored, '1'))).toBe(true);
  });

  it('refuses a path with ".." even when it reads as inside the home folder', async () => {
    const { home, stored, move } = await setup();
    const outside = await makeTempDir('mac-cleaner-outside-');
    await writeTree(outside, { 'deep/.keep': '', 'item.bin': 'not the user\'s to move' });
    // By name `<home>/cache/link/../item.bin` is `<home>/cache/item.bin`; the kernel reaches `<outside>/item.bin`.
    await symlink(path.join(outside, 'deep'), path.join(home, 'cache', 'link'));
    const outcome = await moveChecked(home, { ...move, from: `${home}/cache/link/../item.bin` });
    expect(outcome).toMatchObject({ status: 'refused', reason: expect.stringMatching(/not a plain path/) as unknown });
    expect(await exists(path.join(outside, 'item.bin'))).toBe(true);
    expect(await exists(path.join(stored, '1'))).toBe(false);
  });

  it('refuses to move out of the quarantine through a folder that is a link', async () => {
    const { home, stored } = await setup();
    const outside = await makeTempDir('mac-cleaner-outside-');
    await writeFile(path.join(stored, '1'), 'stored');
    const storedStats = await lstat(path.join(stored, '1'));
    // A folder on the way to the original place became a link after the caller checked it.
    await symlink(outside, path.join(home, 'cache', 'tool'));
    const outcome = await moveChecked(home, {
      from: path.join(stored, '1'),
      to: path.join(home, 'cache', 'tool', 'item.bin'),
      device: storedStats.dev,
      inode: storedStats.ino,
      staging: 's',
    });
    expect(outcome).toMatchObject({ status: 'refused', reason: expect.stringMatching(/a folder on the way changed/) as unknown });
    expect(await readdir(outside)).toEqual([]);
    expect(await exists(path.join(stored, '1'))).toBe(true);
  });

  it('moves only into or out of the quarantine', async () => {
    const { home, move } = await setup();
    await writeTree(home, { 'other/.keep': '' });
    const outcome = await moveChecked(home, { ...move, to: path.join(home, 'other/item.bin') });
    expect(outcome).toMatchObject({ status: 'refused', reason: expect.stringMatching(/quarantine/) as unknown });
    expect(await exists(move.from)).toBe(true);
    expect(await exists(path.join(home, 'other/item.bin'))).toBe(false);
  });

  it('does not count a quarantine reached through a link', async () => {
    const home = await makeTempDir('mac-cleaner-home-');
    await writeTree(home, { 'cache/item.bin': 'data', 'elsewhere/.keep': '' });
    await mkdir(path.dirname(quarantineRoot(home)), { recursive: true });
    await symlink(path.join(home, 'elsewhere'), quarantineRoot(home));
    const item = await lstat(path.join(home, 'cache/item.bin'));
    const outcome = await moveChecked(home, {
      from: path.join(home, 'cache/item.bin'),
      to: path.join(quarantineRoot(home), 'item.bin'),
      device: item.dev,
      inode: item.ino,
      staging: 's',
    });
    expect(outcome).toMatchObject({ status: 'refused', reason: expect.stringMatching(/quarantine/) as unknown });
    expect(await exists(path.join(home, 'elsewhere/item.bin'))).toBe(false);
  });

  it('refuses an item that vanished, and one that is not the checked object', async () => {
    const { home, move } = await setup();
    expect(await moveChecked(home, { ...move, from: path.join(home, 'cache', 'gone') }))
      .toMatchObject({ status: 'refused', reason: expect.stringMatching(/ENOENT/) as unknown });
    expect(await moveChecked(home, { ...move, inode: move.inode + 1 }))
      .toEqual({ status: 'refused', reason: 'Refused to move: it is not the item that was checked' });
    expect(await exists(move.from)).toBe(true);
  });

  it('refuses when something stands at the staging name', async () => {
    const { home, move } = await setup();
    await writeFile(path.join(home, move.staging), 'in the way');
    expect(await moveChecked(home, move)).toEqual({ status: 'refused', reason: 'Refused to move: something stands where the move passes' });
    expect(await exists(move.from)).toBe(true);
  });

  it('names the staging place when the move stopped halfway', async () => {
    const { home, move } = await setup();
    const outcome = await moveChecked(home, move, fakeMover({ id: 1, op: 'move', kind: 'stranded', where: 'staging', other: false, code: 'CHANGED' }));
    expect(outcome).toMatchObject({ status: 'stranded', where: path.join(home, move.staging), other: false });
    const reason = (outcome as { reason: string }).reason;
    expect(reason).toMatch(/it should be at ~\/\.MacCleaner-moving-run-1-1; move it back in Finder$/);
  });

  it('names where another object was moved out to, and that it is not the user\'s item', async () => {
    const { home, move } = await setup();
    const movedOut = fakeMover({ id: 1, op: 'move', kind: 'stranded', where: 'shared', name: '.MacCleaner-other-ab12', other: true, code: 'NOT_ITEM' });
    const outcome = await moveChecked(home, move, movedOut);
    expect(outcome).toMatchObject({ status: 'stranded', where: path.join(home, '.MacCleaner-other-ab12'), other: true });
    const reason = (outcome as { reason: string }).reason;
    expect(reason).toMatch(/moved that object out to ~\/\.MacCleaner-other-ab12\. It is not your item$/);
  });

  describe('with no answer from the process (FR-007)', () => {
    const silent: MoveAnswer = { kind: 'no-answer', reason: 'It took longer than 1 minute' };

    it('skips an item still at its place', async () => {
      const { home, move } = await setup();
      expect(await moveChecked(home, move, fakeMover(silent)))
        .toEqual({ status: 'refused', reason: 'The move did not finish (It took longer than 1 minute); it is still in its place' });
    });

    it('counts an item at its destination as moved', async () => {
      const { home, move } = await setup();
      expect(await moveChecked(home, move, fakeMover(silent, () => rename(move.from, move.to)))).toEqual({ status: 'moved' });
    });

    it('puts back an item left at the staging name, with a new process', async () => {
      const { home, move } = await setup();
      const leftHalfway = fakeMover(silent, () => rename(move.from, path.join(home, move.staging)));
      const outcome = await moveChecked(home, move, leftHalfway);
      expect(outcome).toEqual({ status: 'put-back', reason: 'The move did not finish (It took longer than 1 minute); it was put back' });
      expect((await lstat(move.from)).ino).toBe(move.inode);
      expect(await exists(path.join(home, move.staging))).toBe(false);
    });

    it('says where it was last seen when it is nowhere to be found', async () => {
      const { home, move } = await setup();
      const outcome = await moveChecked(home, move, fakeMover(silent, () => rename(move.from, path.join(home, 'taken'))));
      expect(outcome).toMatchObject({ status: 'stranded', where: move.from, other: false });
      const reason = (outcome as { reason: string }).reason;
      expect(reason).toMatch(/it may have moved; it was last seen at ~\/cache\/item\.bin$/);
    });
  });
});

describe('adoptStored (re-review 4 RR4-1)', () => {
  const HELD_A = '.MacCleaner-held-00000000000000aa';
  const HELD_B = '.MacCleaner-held-00000000000000bb';

  /** A run's items folder with the item's file at `name`; returns what adoptStored needs. */
  interface Run {
    home: string;
    runId: string;
    items: string;
    item: { n: number; device: number; inode: number; storedName?: string };
  }

  async function run(name: string): Promise<Run> {
    const home = await makeTempDir('mac-cleaner-home-');
    const runId = '20261221-200000Z-adopt';
    const items = path.join(runDir(home, runId), 'items');
    await mkdir(items, { recursive: true });
    await writeFile(path.join(items, name), 'user data');
    const stats = await lstat(path.join(items, name));
    return { home, runId, items, item: { n: 1, device: stats.dev, inode: stats.ino } };
  }

  it('keeps a right held name, even when another name of the same file stands at the number', async () => {
    const { home, runId, items, item } = await run(HELD_A);
    item.storedName = HELD_A;
    await link(path.join(items, HELD_A), path.join(items, '1'));
    expect(await adoptStored(home, runId, item)).toBe(false);
    expect(item.storedName).toBe(HELD_A);
  });

  it('reads the items folder only when the record is wrong, and at most once per listing', async () => {
    const { home, runId, items, item } = await run('1');
    const listing = heldListing();
    expect(await adoptStored(home, runId, item, listing)).toBe(false);
    expect(listing.size).toBe(0);
    // The record lost a held name: found, from one reading of the folder.
    await rename(path.join(items, '1'), path.join(items, HELD_A));
    expect(await adoptStored(home, runId, item, listing)).toBe(true);
    expect(item.storedName).toBe(HELD_A);
    // A held entry made after that reading is not seen with the same listing, only with a new one.
    const other = { ...item };
    delete other.storedName;
    await rename(path.join(items, HELD_A), path.join(items, HELD_B));
    expect(await adoptStored(home, runId, other, listing)).toBe(false);
    expect(await adoptStored(home, runId, other, heldListing())).toBe(true);
    expect(other.storedName).toBe(HELD_B);
  });

  it('never looks through a link in place of the items folder', async () => {
    const { home, runId, items, item } = await run(HELD_A);
    const elsewhere = path.join(home, 'Library/Messages');
    await rename(items, elsewhere);
    await symlink(elsewhere, items);
    expect(await adoptStored(home, runId, item)).toBe(false);
    expect(item.storedName).toBeUndefined();
  });

  it('never adopts a link at a held name, even for a record naming the link itself', async () => {
    const { home, runId, items, item } = await run('elsewhere');
    await rename(path.join(items, 'elsewhere'), path.join(home, 'target'));
    await symlink(path.join(home, 'target'), path.join(items, HELD_A));
    const forged = await lstat(path.join(items, HELD_A));
    const record = { ...item, device: forged.dev, inode: forged.ino };
    expect(await adoptStored(home, runId, record)).toBe(false);
    expect(record.storedName).toBeUndefined();
  });
});
