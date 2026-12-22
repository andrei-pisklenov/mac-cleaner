import { describe, expect, it } from 'vitest';

import { FOLDER_NOUN } from '../../../shared/nouns.ts';
import { finding } from '../testing/fakeFinding.ts';
import { entriesOf } from './groups.ts';
import { shortWarning, warningGroups } from './warningGroups.ts';

const DOWNLOADS = 'These are your own downloads.';
const STALE = 'Whether the project is still in use is a guess.';
const mono = { id: 'rule#mono', title: 'node_modules of mono', displayPath: '~/mono', noun: FOLDER_NOUN };

describe('shortWarning', () => {
  it('drops parenthesised lists and keeps the sentence around them', () => {
    expect(shortWarning('Packages changed after the last install (@babel/core, @babel/code-frame and 89 more): hand edits there are lost'))
      .toBe('Packages changed after the last install: hand edits there are lost');
    expect(shortWarning('Has native add-ons (a (b), c) (in packages/a/node_modules)')).toBe('Has native add-ons');
  });

  it('keeps text without parentheses, and a text that is only a parenthesis', () => {
    expect(shortWarning(DOWNLOADS)).toBe(DOWNLOADS);
    expect(shortWarning('(only this)')).toBe('(only this)');
  });
});

describe('warningGroups', () => {
  it('puts rows with the same main warning under it once, groups in the order of their largest row', () => {
    const groups = warningGroups(entriesOf([
      finding('a.dmg', 155, { warnings: [DOWNLOADS] }),
      finding('app', 492, { warnings: [STALE, 'Packages changed after the last install (x, y): hand edits there are lost'] }),
      finding('b.dmg', 124, { warnings: [DOWNLOADS] }),
      finding('tool', 50, { warnings: [STALE] }),
    ]));
    expect(groups.map((g) => [g.warning, g.rows.map((r) => r.entry.title), g.bytes])).toEqual([
      [STALE, ['node_modules of app', 'node_modules of tool'], 542],
      [DOWNLOADS, ['node_modules of a.dmg', 'node_modules of b.dmg'], 279],
    ]);
    // A row joins its group although its other warnings differ; they stay its own.
    expect(groups[0]?.rows.map((r) => r.extra)).toEqual([
      [{ short: 'Packages changed after the last install: hand edits there are lost', full: 'Packages changed after the last install (x, y): hand edits there are lost' }],
      [],
    ]);
  });

  it('lets a row without warnings stand alone', () => {
    const groups = warningGroups(entriesOf([finding('x', 10), finding('y', 5)]));
    expect(groups.map((g) => [g.key, g.warning, g.rows.length])).toEqual([
      ['row:rule:x', null, 1],
      ['row:rule:y', null, 1],
    ]);
  });

  it('takes a project\'s first warning for all its folders as the main one, and names the folders of the others', () => {
    const groups = warningGroups(entriesOf([
      finding('mono', 300, { group: mono, warnings: ['native add-ons (sharp)', STALE] }),
      finding('mono/packages/a', 200, { group: mono, warnings: [STALE] }),
      finding('tool', 100, { warnings: [STALE] }),
    ]));
    expect(groups).toHaveLength(1);
    expect(groups[0]?.warning).toBe(STALE);
    expect(groups[0]?.rows[0]?.extra).toEqual([{ short: 'native add-ons', full: 'native add-ons (sharp) (in node_modules)' }]);
  });
});
