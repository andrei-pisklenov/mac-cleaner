import { describe, expect, it } from 'vitest';

import { parseAppRemovalRequest, parseRemovalRequest, selectionList } from './removalRequests.ts';

describe('selectionList (purge requests from the window)', () => {
  it('accepts runs with item numbers', () => {
    expect(selectionList([{ runId: '20261129-102116Z-8o2io1', items: [1, 3] }, { runId: 'b', items: [2] }]))
      .toEqual([{ runId: '20261129-102116Z-8o2io1', items: [1, 3] }, { runId: 'b', items: [2] }]);
  });

  it('accepts Select all over several full runs (more than 500 items in all)', () => {
    const runs = ['a', 'b'].map((runId) => ({ runId, items: Array.from({ length: 300 }, (_, i) => i + 1) }));
    expect(selectionList(runs)).toEqual(runs);
  });

  it.each([
    ['not a list', 'x'],
    ['an empty list', []],
    ['a run without items', [{ runId: 'a', items: [] }]],
    ['items left out', [{ runId: 'a' }]],
    ['a run ID with a path in it', [{ runId: '../a', items: [1] }]],
    ['item 0', [{ runId: 'a', items: [0] }]],
    ['a fraction', [{ runId: 'a', items: [1.5] }]],
    ['an item twice', [{ runId: 'a', items: [1, 1] }]],
    ['a run twice', [{ runId: 'a', items: [1] }, { runId: 'a', items: [2] }]],
    ['more than 500 items in one run', [{ runId: 'a', items: Array.from({ length: 501 }, (_, i) => i + 1) }]],
    ['more than 20,000 items in all', Array.from({ length: 41 }, (_, r) => ({
      runId: `r${String(r)}`,
      items: Array.from({ length: 500 }, (_, i) => i + 1),
    }))],
  ])('refuses %s', (_name, value) => {
    expect(selectionList(value)).toBeNull();
  });
});

describe('parseRemovalRequest (remove requests from the window)', () => {
  it('reads the finding IDs, the mode, the ticks and the Needs review confirmation', () => {
    expect(parseRemovalRequest({ findingIds: ['a'], mode: 'trash' }))
      .toEqual({ findingIds: ['a'], mode: 'trash', irreversible: false, runCommands: [], typed: '', acknowledged: [] });
    expect(parseRemovalRequest({
      findingIds: ['a'],
      mode: 'permanent',
      irreversible: true,
      runCommands: ['a'],
      confirmation: { typed: 'delete', acknowledged: ['a'] },
    })).toEqual({ findingIds: ['a'], mode: 'permanent', irreversible: true, runCommands: ['a'], typed: 'delete', acknowledged: ['a'] });
  });

  it('counts only `true` as the "cannot be undone" tick', () => {
    expect(parseRemovalRequest({ findingIds: ['a'], mode: 'permanent', irreversible: 'yes' })?.irreversible).toBe(false);
  });

  it.each([
    ['not an object', 'remove everything'],
    ['IDs that are not a list', { findingIds: 'a', mode: 'trash' }],
    ['an unknown mode', { findingIds: ['a'], mode: 'shred' }],
    ['tool commands that are not a list', { findingIds: ['a'], mode: 'permanent', runCommands: 'a' }],
    ['a null confirmation', { findingIds: ['a'], mode: 'trash', confirmation: null }],
    ['a confirmation without acknowledged IDs', { findingIds: ['a'], mode: 'trash', confirmation: { typed: 'delete' } }],
    ['a typed word that is not a string', { findingIds: ['a'], mode: 'trash', confirmation: { typed: 1, acknowledged: [] } }],
  ])('refuses %s', (_name, input) => {
    expect(parseRemovalRequest(input)).toBeNull();
  });
});

describe('parseAppRemovalRequest (Remove app requests from the window)', () => {
  it('reads the app, its ticked data folders, the typed word and the tick', () => {
    expect(parseAppRemovalRequest({ appId: 'a', parts: ['~/Library/Caches/a'], typed: 'delete', acknowledged: true, extra: 1 }))
      .toEqual({ appId: 'a', parts: ['~/Library/Caches/a'], typed: 'delete', acknowledged: true });
  });

  it.each([
    ['not an object', 'x'],
    ['no app ID', { parts: [], typed: 'delete', acknowledged: true }],
    ['an app ID over 1000 characters', { appId: 'x'.repeat(1001), parts: [], typed: 'delete', acknowledged: true }],
    ['parts that are not a list', { appId: 'a', parts: 'all', typed: 'delete', acknowledged: true }],
    ['an empty part', { appId: 'a', parts: [''], typed: 'delete', acknowledged: true }],
    ['a typed word that is not a string', { appId: 'a', parts: [], typed: 1, acknowledged: true }],
    ['a tick that is not a boolean', { appId: 'a', parts: [], typed: 'delete', acknowledged: 'yes' }],
  ])('refuses %s', (_name, input) => {
    expect(parseAppRemovalRequest(input)).toBeNull();
  });
});
