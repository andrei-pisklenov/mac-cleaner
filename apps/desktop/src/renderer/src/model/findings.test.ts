import { describe, expect, it } from 'vitest';

import { FOLDER_NOUN } from '../../../shared/nouns.ts';
import { finding } from '../testing/fakeFinding.ts';
import {
  entrySize,
  entrySummary,
  groupNotSelectableReason,
  groupRemovalText,
  membersHeading,
  notSelectableReason,
  removalText,
  rowNote,
  sizeLabel,
  sizeUnknown,
} from './findings.ts';
import { entriesOf } from './groups.ts';
import type { Entry } from './groups.ts';

const mono = { id: 'rule#mono', title: 'node_modules of mono', displayPath: '~/mono', noun: FOLDER_NOUN };
const reports = {
  id: 'crash#old',
  title: 'Old crash reports',
  displayPath: '~/Library/Logs/DiagnosticReports',
  noun: { one: 'report', many: 'reports' },
};

/** The one row these findings make. */
function rowOf(...findings: Parameters<typeof entriesOf>[0]): Entry {
  const [row] = entriesOf(findings);
  if (row === undefined) {
    throw new Error('no row');
  }
  return row;
}

const safePath = finding('pip', 100, { list: 'safe' });
const reviewPath = finding('app', 100);
const tool = finding('uv', 0, { list: 'safe', removal: 'permanent', toolCommand: 'uv cache clean', displayPath: null, sizeUnknown: true });
const trash = finding('Trash', 100, { list: 'safe', removal: 'report', displayPath: '~/.Trash' });
const withCommand = finding('sim', 100, { removal: 'report', command: 'xcrun simctl delete unavailable', displayPath: null });
const withOptions = finding('docker', 100, {
  removal: 'report',
  displayPath: null,
  cleanup: [{ id: 'x', group: 'G', title: 'T', command: 'tool ls', replace: null, effect: 'lists', shows: 's' }],
});
const system = finding('log', 100, { list: 'system', removal: 'report' });

describe('removalText', () => {
  it('lists the buttons of the item\'s list, in their order', () => {
    expect(removalText(safePath, 'safe'))
      .toBe('Move to Trash, Move to Quarantine (restorable for the time set in Settings) or Delete for good');
    expect(removalText(reviewPath, 'review'))
      .toBe('Move to Quarantine (restorable for the time set in Settings) or Move to Trash; deleted for good only from Quarantine');
  });

  it('says how tool, report and System items go', () => {
    expect(removalText(tool, 'safe')).toBe('Deleted for good by the tool itself; it cannot go to the Trash or quarantine');
    expect(removalText(trash, 'safe')).toBe('Shown only; you remove it yourself');
    expect(removalText(withCommand, 'review')).toBe('Shown only; you run the command yourself');
    expect(removalText(withOptions, 'review')).toBe('Shown only; you run the command yourself');
    expect(removalText(system, 'system')).toBe('Shown only. Removing it needs an admin password; Mac Cleaner does not do that');
  });
});

describe('notSelectableReason', () => {
  it('says why a row has no checkbox', () => {
    expect(notSelectableReason(system)).toBe('Shown only');
    expect(notSelectableReason(finding('busy', 100, { blockedBy: ['Xcode is running'] }))).toBe('Waits until an app quits');
    expect(notSelectableReason(tool)).toBe('Removed on its own, from its details');
    expect(notSelectableReason(withCommand)).toBe('You run the command yourself');
    // The Trash (Safe) and macOS installers have no command: the user removes them.
    expect(notSelectableReason(trash)).toBe('Shown only; you remove it yourself');
  });
});

describe('rowNote', () => {
  it('shows the command, or how the item goes', () => {
    expect(rowNote(withCommand)).toBe('xcrun simctl delete unavailable');
    expect(rowNote(tool)).toBe('uv cache clean');
    expect(rowNote(trash)).toBe('Shown only; you remove it yourself');
    expect(rowNote(finding('x', 1, { removal: 'permanent', displayPath: null }))).toBe('Removed with the tool’s own command');
  });
});

describe('sizeLabel and entrySummary', () => {
  it('says when a size is unknown or a lower bound', () => {
    expect(sizeLabel(tool)).toBe('Size unknown');
    expect(sizeUnknown(tool)).toBe(true);
    expect(sizeUnknown(finding('empty', 0))).toBe(false);
    // Only the flag says unknown: a tool item of 0 bytes is 0 bytes.
    expect(sizeLabel(finding('uv', 0, { list: 'safe', removal: 'permanent', toolCommand: 'uv cache clean', displayPath: null }))).not.toBe('Size unknown');
    expect(sizeLabel(finding('big', 2000, { partial: true }))).toMatch(/^≥ /);
  });

  it('shows "Size unknown" for a size the scan could not measure, and a lower bound for a group with one', () => {
    const unmeasured = finding('installer', 0, { removal: 'report', displayPath: null, sizeUnknown: true });
    expect(sizeLabel(unmeasured)).toBe('Size unknown');
    expect(entrySummary(rowOf(unmeasured))).toBe('Size unknown · 1 file');
    expect(entrySize(rowOf(finding('mono', 0, { group: mono, sizeUnknown: true }), finding('mono/a', 0, { group: mono, sizeUnknown: true }))))
      .toBe('Size unknown');
    expect(entrySize(rowOf(finding('mono', 2000, { group: mono }), finding('mono/a', 0, { group: mono, sizeUnknown: true }))))
      .toMatch(/^≥ 2/);
  });

  it('counts files inside folders, and a group of files with its own noun', () => {
    expect(entrySummary(rowOf(finding('one', 1000, { files: 3 })))).toMatch(/ · 3 files$/);
    const folders = rowOf(finding('mono', 300, { group: mono, files: 2 }), finding('mono/a', 200, { group: mono, files: 5 }));
    expect(entrySummary(folders)).toMatch(/ · 2 folders · 7 files$/);
    const files = rowOf(finding('r1', 300, { group: reports }), finding('r2', 200, { group: reports }));
    expect(entrySummary(files)).toMatch(/ · 2 reports$/);
  });
});

describe('group texts', () => {
  const folders = rowOf(finding('mono', 300, { group: mono }), finding('mono/a', 200, { group: mono }));
  const crashReports = rowOf(finding('r1', 300, { group: reports }), finding('r2', 200, { group: reports }));

  it('name the members with the group\'s noun', () => {
    expect(membersHeading(folders, 'review')).toBe('Folders · each one is checked again and moved on its own');
    expect(membersHeading(crashReports, 'review')).toBe('Reports · each one is checked again and moved on its own');
    expect(groupNotSelectableReason(folders)).toBe('Waits until an app quits');
  });

  it('say how each member goes, with the same choices as the list\'s buttons', () => {
    expect(groupRemovalText(crashReports, 'review')).toBe('Each report goes on its own, with the buttons below the list: '
      + 'Move to Quarantine (restorable for the time set in Settings) or Move to Trash; deleted for good only from Quarantine');
    const safeGroup = rowOf(finding('mono', 300, { list: 'safe', group: mono }), finding('mono/a', 200, { list: 'safe', group: mono }));
    expect(groupRemovalText(safeGroup, 'safe')).toBe('Each folder goes on its own, with the buttons below the list: '
      + 'Move to Trash, Move to Quarantine (restorable for the time set in Settings) or Delete for good');
  });

  it('say that System groups are shown only', () => {
    const files = { ...mono, noun: { one: 'file', many: 'files' } };
    const logs = rowOf(
      finding('l1', 3, { list: 'system', removal: 'report', group: files }),
      finding('l2', 2, { list: 'system', removal: 'report', group: files }),
    );
    expect(membersHeading(logs, 'system')).toBe('Files');
    expect(groupRemovalText(logs, 'system')).toBe('Shown only. Removing it needs an admin password; Mac Cleaner does not do that');
    expect(groupNotSelectableReason(logs)).toBe('Shown only');
  });
});
