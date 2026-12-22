import { describe, expect, it } from 'vitest';

import { FOLDER_NOUN } from '../../../shared/nouns.ts';
import { finding } from '../testing/fakeFinding.ts';
import { attribute, attributedText, entriesOf, entryFor, memberIds, memberLabel } from './groups.ts';

const mono = { id: 'rule#mono', title: 'node_modules of mono', displayPath: '~/mono', noun: FOLDER_NOUN };

describe('entriesOf', () => {
  it('makes one row per group, largest total first, and shows a group of one like any finding', () => {
    const rows = entriesOf([
      finding('big', 500),
      finding('mono', 300, { group: mono }),
      finding('mono/packages/a', 300, { group: mono }),
      finding('solo', 100, { group: { id: 'rule#solo', title: 'node_modules of solo', displayPath: '~/solo', noun: FOLDER_NOUN } }),
    ]);
    expect(rows.map((r) => [r.id, r.title, r.displayPath, r.bytes, r.members.length])).toEqual([
      ['rule#mono', 'node_modules of mono', '~/mono', 600, 2],
      ['rule:big', 'node_modules of big', '~/big/node_modules', 500, 1],
      ['rule:solo', 'node_modules of solo', '~/solo/node_modules', 100, 1],
    ]);
    expect(entryFor(rows, 'rule:mono/packages/a')?.id).toBe('rule#mono');
    expect(entryFor(rows, 'rule#mono')?.id).toBe('rule#mono');
    expect(entryFor(rows, null)).toBeNull();
  });
});

describe('attribute', () => {
  it('lists a warning once, with the folders it applies to unless it applies to all', () => {
    const [row] = entriesOf([
      finding('mono', 300, { group: mono, warnings: ['risk', 'native add-ons'] }),
      finding('mono/packages/a', 200, { group: mono, warnings: ['risk'] }),
    ]);
    expect(row).toBeDefined();
    const warnings = attribute(row!, (m) => m.warnings);
    expect(warnings).toEqual([{ text: 'risk', where: [] }, { text: 'native add-ons', where: ['node_modules'] }]);
    expect(warnings.map(attributedText)).toEqual(['risk', 'native add-ons (in node_modules)']);
    expect(memberLabel(row!, row!.members[1]!)).toBe('packages/a/node_modules');
  });
});

describe('memberIds', () => {
  it('keeps each project\'s folders together for the removal request, whatever the size order', () => {
    const other = { id: 'rule#other', title: 'node_modules of other', displayPath: '~/other', noun: FOLDER_NOUN };
    const bySize = [
      finding('mono', 900, { group: mono }),
      finding('other', 800, { group: other }),
      finding('mono/packages/a', 20, { group: mono }),
      finding('other/packages/b', 10, { group: other }),
    ];
    expect(memberIds(entriesOf(bySize))).toEqual([
      'rule:mono',
      'rule:mono/packages/a',
      'rule:other',
      'rule:other/packages/b',
    ]);
  });
});
