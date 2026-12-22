import { describe, expect, it } from 'vitest';

import type { QuarantineItemView, QuarantineRunView } from '../../../shared/api.ts';

import { bulkChoices, choicesOf, rowCount } from './quarantine.ts';

const project = { id: 'g1', title: 'node_modules of old-app', displayPath: '~/workspace/old-app', noun: { one: 'folder', many: 'folders' } };

function item(n: number, overrides: Partial<QuarantineItemView> = {}): QuarantineItemView {
  return {
    n,
    title: `item ${String(n)}`,
    displayPath: `~/item-${String(n)}`,
    list: 'safe',
    bytes: 1000,
    state: 'moved',
    origin: 'removal',
    reason: null,
    group: null,
    privacyProtected: false,
    ...overrides,
  };
}

function run(runId: string, items: QuarantineItemView[]): QuarantineRunView {
  return { runId, createdAt: '2026-12-19T14:02:00Z', purgeAfter: '2027-01-18T14:02:00Z', mode: 'quarantine', items, heldBytes: 0 };
}

describe('choicesOf', () => {
  it('offers items still held or partly deleted, keyed by run and number', () => {
    const choices = choicesOf(run('r1', [
      item(1),
      item(2, { state: 'restored' }),
      item(3, { state: 'purge-incomplete' }),
      item(4, { state: 'purged' }),
    ]));
    expect(choices.map((c) => c.key)).toEqual(['r1:1', 'r1:3']);
  });
});

describe('bulkChoices', () => {
  it('leaves "replaced on restore" entries to their own tick box', () => {
    const choices = choicesOf(run('r1', [
      item(1),
      item(2, { origin: 'replaced-on-restore', list: 'review' }),
      item(3, { group: project }),
      item(4, { state: 'purge-incomplete' }),
    ]));
    expect(choices.map((c) => c.key)).toEqual(['r1:1', 'r1:2', 'r1:3', 'r1:4']);
    expect(bulkChoices(choices).map((c) => c.key)).toEqual(['r1:1', 'r1:3', 'r1:4']);
  });

  it('covers nothing in a run that holds only a "replaced on restore" entry', () => {
    const choices = choicesOf(run('r1', [item(1, { state: 'restored' }), item(2, { origin: 'replaced-on-restore' })]));
    expect(choices).toHaveLength(1);
    expect(bulkChoices(choices)).toEqual([]);
  });
});

describe('rowCount', () => {
  it('counts nothing ticked as zero', () => {
    expect(rowCount([])).toBe(0);
  });

  it('counts a project\'s folders as one item, ticked in full or in part', () => {
    const choices = choicesOf(run('r1', [
      item(1, { group: project }),
      item(2, { group: project }),
      item(3),
    ]));
    expect(rowCount(choices)).toBe(2);
    expect(rowCount(choices.slice(0, 1))).toBe(1);
    expect(rowCount(choices.slice(1))).toBe(2);
  });

  it('counts the same project in two runs as two items', () => {
    const choices = [
      ...choicesOf(run('r1', [item(1, { group: project })])),
      ...choicesOf(run('r2', [item(1, { group: project })])),
    ];
    expect(rowCount(choices)).toBe(2);
  });
});
