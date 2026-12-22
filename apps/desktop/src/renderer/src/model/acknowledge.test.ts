import { describe, expect, it } from 'vitest';

import { FOLDER_NOUN } from '../../../shared/nouns.ts';
import { ackCount, acknowledgedEntries } from './acknowledge.ts';
import { finding } from '../testing/fakeFinding.ts';
import { entriesOf } from './groups.ts';

const mono = { id: 'rule#mono', title: 'node_modules of mono', displayPath: '~/mono', noun: FOLDER_NOUN };

describe('acknowledgedEntries', () => {
  const entries = entriesOf([
    finding('big', 500),
    finding('mono', 300, { group: mono }),
    finding('mono/packages/a', 200, { group: mono }),
    finding('small', 100),
  ]);

  it('keeps the rows whose every finding is ticked, in their order', () => {
    const ticked = acknowledgedEntries(entries, new Set(['rule:small', 'rule:mono', 'rule:mono/packages/a']));
    expect(ticked.map((e) => e.id)).toEqual(['rule#mono', 'rule:small']);
  });

  it('leaves out a project with only some of its folders ticked', () => {
    expect(acknowledgedEntries(entries, new Set(['rule:mono'])).map((e) => e.id)).toEqual([]);
  });

  it('is empty with nothing ticked and complete with everything ticked', () => {
    expect(acknowledgedEntries(entries, new Set())).toEqual([]);
    const all = new Set(entries.flatMap((e) => e.members.map((m) => m.id)));
    expect(acknowledgedEntries(entries, all)).toEqual(entries);
  });
});

describe('ackCount', () => {
  it('says how many stay out only while some, not none or all, are ticked', () => {
    expect(ackCount(0, 2)).toBe('0 of 2 ticked');
    expect(ackCount(1, 2)).toBe('1 of 2 ticked · 1 is left out');
    expect(ackCount(1, 4)).toBe('1 of 4 ticked · 3 are left out');
    expect(ackCount(2, 2)).toBe('2 of 2 ticked');
  });
});
