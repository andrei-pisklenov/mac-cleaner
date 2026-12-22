import { describe, expect, it } from 'vitest';

import { FOLDER_NOUN } from '../../../shared/nouns.ts';
import { finding } from '../testing/fakeFinding.ts';
import { formatBytes } from './format.ts';
import { entriesOf } from './groups.ts';
import { listSections, sectionHeader, sectionOf, selectedRows } from './sections.ts';

const mono = { id: 'rule#mono', title: 'node_modules of mono', displayPath: '~/mono', noun: FOLDER_NOUN };

describe('sectionOf and listSections', () => {
  const findings = [
    finding('ready', 1),
    finding('busy', 1, { blockedBy: ['Xcode is running'] }),
    finding('tool', 1, { removal: 'permanent' }),
    finding('report', 1, { removal: 'report' }),
    finding('ready-2', 1),
  ];

  it('puts each finding in its section', () => {
    expect(findings.map(sectionOf)).toEqual(['ready', 'waiting', 'byTool', 'byTool', 'ready']);
  });

  it('splits a list as it shows it, each section in the findings\' order', () => {
    const sections = listSections(findings);
    expect(sections.ready.map((f) => f.id)).toEqual(['rule:ready', 'rule:ready-2']);
    expect(sections.waiting.map((f) => f.id)).toEqual(['rule:busy']);
    expect(sections.byTool.map((f) => f.id)).toEqual(['rule:tool', 'rule:report']);
  });
});

describe('selectedRows', () => {
  it('counts a project\'s folders as one row, and only items that can be ticked', () => {
    const rows = entriesOf([
      finding('mono/a', 10, { group: mono }),
      finding('mono/b', 20, { group: mono }),
      finding('solo', 5),
      finding('busy', 5, { blockedBy: ['Xcode is running'] }),
    ]);
    const checked = new Set(['rule:mono/a', 'rule:mono/b', 'rule:busy']);
    expect(selectedRows(rows, checked).map((e) => e.id)).toEqual(['rule#mono']);
    expect(selectedRows(rows, new Set())).toEqual([]);
  });
});

describe('sectionHeader', () => {
  const rows = entriesOf([finding('mono/a', 1_000_000, { group: mono }), finding('mono/b', 2_000_000, { group: mono }), finding('solo', 500_000)]);
  const size = formatBytes(3_500_000);

  it('names each section with its item count and size', () => {
    expect(sectionHeader('safe', 'ready', rows)).toBe(`Ready · 2 items · ${size}`);
    expect(sectionHeader('review', 'ready', rows)).toBe(`You can choose · 2 items · ${size}`);
    expect(sectionHeader('review', 'waiting', rows)).toBe(`Waits until an app quits · 2 items · ${size}`);
    expect(sectionHeader('system', 'byTool', rows)).toBe(`Shown only · 2 items · ${size}`);
  });

  it('says one item in the singular', () => {
    const one = entriesOf([finding('solo', 500_000)]);
    expect(sectionHeader('review', 'waiting', one)).toBe(`Waits until an app quits · 1 item · ${formatBytes(500_000)}`);
  });

  it('says how the tool section goes', () => {
    const report = entriesOf([finding('r', 1, { removal: 'report', command: 'brew cleanup' })]);
    expect(sectionHeader('review', 'byTool', report)).toBe(`Removed by its own tool · you run the command · 1 item · ${formatBytes(1)}`);
    const runnable = entriesOf([finding('t', 1, { list: 'safe', removal: 'permanent', toolCommand: 'brew cleanup' })]);
    expect(sectionHeader('safe', 'byTool', runnable)).toBe(`Removed by its own tool · one at a time · 1 item · ${formatBytes(1)}`);
  });

  it('adds the ticked count only when one is given', () => {
    expect(sectionHeader('review', 'ready', rows, 1)).toBe(`You can choose · 2 items · ${size} · 1 selected`);
    expect(sectionHeader('review', 'ready', rows, 0)).toBe(`You can choose · 2 items · ${size}`);
  });
});
