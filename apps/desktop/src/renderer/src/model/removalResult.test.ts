import { describe, expect, it } from 'vitest';

import type { RemovalResultView } from '../../../shared/api.ts';
import { countedText, groupNote, mergeNotes, purgeHeading, resultHeading, stayNotes } from './removalResult.ts';

type RemovalItemView = RemovalResultView['items'][number];

function item(findingId: string, status: RemovalItemView['status'], reason: string | null = null): RemovalItemView {
  return { findingId, title: findingId, status, reason, detail: null, bytes: 10 };
}

function result(items: RemovalItemView[], aborted: string | null = null): RemovalResultView {
  return { runId: null, aborted, items };
}

describe('resultHeading', () => {
  const inUse = 'A program has files or its working folder in this project; quit it first';

  it('says nothing moved, after the button pressed, when every item was skipped', () => {
    const skippedOnly = result([item('a', 'skipped', inUse), item('b', 'skipped', inUse)]);
    expect(resultHeading(skippedOnly, 'trash', false, 0, '')).toBe('Nothing was moved to the Trash');
    expect(resultHeading(skippedOnly, 'quarantine', false, 0, '')).toBe('Nothing was moved to quarantine');
    expect(resultHeading(skippedOnly, 'permanent', false, 0, '')).toBe('Nothing was deleted');
    expect(resultHeading(result([item('a', 'skipped', 'x')]), 'permanent', true, 0, '')).toBe('Nothing was deleted');
  });

  it('never says nothing happened when an item failed, since it may have left its place in part', () => {
    const partlyDeleted = result([item('a', 'failed', 'Partly deleted; the rest stays in Quarantine'), item('b', 'skipped', 'x')]);
    expect(resultHeading(partlyDeleted, 'permanent', false, 0, '')).toBe('The removal did not finish');
    expect(resultHeading(result([item('a', 'failed', 'x')]), 'permanent', true, 0, '')).toBe('The removal did not finish');
  });

  it('counts what moved when some items moved', () => {
    const partly = result([item('a', 'trashed'), item('b', 'skipped', inUse)]);
    expect(resultHeading(partly, 'trash', false, 1, '')).toBe('1 item moved to the Trash');
    expect(resultHeading(result([item('a', 'moved'), item('b', 'moved')]), 'quarantine', false, 1, ' (2 folders)'))
      .toBe('1 item (2 folders) moved to quarantine');
    expect(resultHeading(result([item('a', 'deleted')]), 'permanent', false, 1, '')).toBe('1 item deleted');
  });

  it('says nothing was removed when the request stopped', () => {
    expect(resultHeading(result([], 'Scan first'), 'trash', false, 0, '')).toBe('Nothing was removed');
  });
});

describe('stayNotes', () => {
  it('says why each skipped item stayed, and nothing for moved ones', () => {
    const notes = stayNotes(result([
      item('a', 'moved'),
      item('b', 'skipped', 'Changed since the scan; scan again'),
      item('c', 'skipped', null),
      item('d', 'trashed'),
    ]));
    expect([...notes]).toEqual([
      ['b', { text: 'Skipped: Changed since the scan; scan again', failed: false }],
      ['c', { text: 'Skipped: Not removed', failed: false }],
    ]);
  });

  it('says that part of a failed item may be gone and to scan again, never that it was skipped', () => {
    const notes = stayNotes(result([
      item('a', 'failed', 'Partly deleted; the rest stays in Quarantine'),
      item('b', 'failed', null),
    ]));
    expect([...notes]).toEqual([
      ['a', { text: 'Did not finish, part of it may be gone; scan again · Partly deleted; the rest stays in Quarantine', failed: true }],
      ['b', { text: 'Did not finish, part of it may be gone; scan again', failed: true }],
    ]);
  });
});

describe('groupNote and mergeNotes', () => {
  const skipped = { text: 'Skipped: in use', failed: false };
  const failed = { text: 'Did not finish, part of it may be gone; scan again', failed: true };

  it('shows a project\'s "did not finish" note before a skipped one', () => {
    expect(groupNote([undefined, skipped, failed])).toBe(failed);
    expect(groupNote([undefined, skipped])).toBe(skipped);
    expect(groupNote([undefined])).toBeNull();
  });

  it('keeps a "did not finish" note when a retry skips the item, and takes every other new note', () => {
    const merged = mergeNotes(new Map([['a', failed], ['b', skipped]]), new Map([['a', skipped], ['b', failed], ['c', skipped]]));
    expect([...merged]).toEqual([['a', failed], ['b', failed], ['c', skipped]]);
  });
});

describe('countedText and purgeHeading', () => {
  it('counts items as the lists do, with the folders and files only when every row went whole', () => {
    expect(countedText(1, 2, true)).toBe('1 item (2 folders and files)');
    expect(countedText(2, 2, true)).toBe('2 items');
    expect(countedText(1, 1, true)).toBe('1 item');
    // Something was skipped: which rows went whole is not known, so only the raw count.
    expect(countedText(2, 3, false)).toBe('3 items');
  });

  it('counts a purged project as one item, as its confirmation did', () => {
    expect(purgeHeading(1, 2, 0)).toBe('1 item (2 folders and files) deleted for good');
    expect(purgeHeading(1, 1, 0)).toBe('1 item deleted for good');
    expect(purgeHeading(3, 2, 1)).toBe('2 items deleted for good');
  });

  it('never says "0 items deleted": a skipped item may be partly deleted', () => {
    expect(purgeHeading(2, 0, 2)).toBe('The deletion did not finish');
    expect(purgeHeading(0, 0, 0)).toBe('Nothing was deleted');
  });
});
