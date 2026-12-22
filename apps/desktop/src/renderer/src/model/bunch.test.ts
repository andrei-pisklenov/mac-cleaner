import { describe, expect, it } from 'vitest';

import { bunch, commonFolder, insideLabel } from './bunch.ts';

describe('bunch', () => {
  const g = (id: string) => ({ id, title: `Project ${id}` });
  const items = [
    { n: 1, group: g('a') },
    { n: 2, group: null },
    { n: 3, group: g('a') },
    { n: 4, group: g('b') },
  ];

  it('puts a group\'s items together in first-seen order; a group of one stands alone', () => {
    const rows = bunch(items, (i) => i.group?.id ?? null, (i) => i.group);
    expect(rows.map((r) => [r.group?.id ?? null, r.members.map((m) => m.n)])).toEqual([
      ['a', [1, 3]],
      [null, [2]],
      [null, [4]],
    ]);
    expect(new Set(rows.map((r) => r.key)).size).toBe(rows.length);
  });

  it('joins only neighbours when asked (History), with unique keys', () => {
    const rows = bunch(items, (i) => i.group?.id ?? null, (i) => i.group, { adjacent: true });
    expect(rows.map((r) => r.members.map((m) => m.n))).toEqual([[1], [2], [3], [4]]);
    const [a, solo] = [items[0]!, items[1]!];
    const twice = bunch([a, a, solo, a, a], (i) => i.group?.id ?? null, (i) => i.group, { adjacent: true });
    expect(twice.map((r) => r.members.length)).toEqual([2, 1, 2]);
    expect(new Set(twice.map((r) => r.key)).size).toBe(3);
  });
});

describe('commonFolder and insideLabel', () => {
  it('find the folder a group\'s paths share and show each path inside it', () => {
    const paths = ['~/work/mono/node_modules', '~/work/mono/packages/a/node_modules'];
    expect(commonFolder(paths)).toBe('~/work/mono');
    expect(insideLabel('~/work/mono', paths[1]!)).toBe('packages/a/node_modules');
    expect(insideLabel(undefined, paths[1]!)).toBe(paths[1]);
    expect(commonFolder([])).toBeUndefined();
  });
});
