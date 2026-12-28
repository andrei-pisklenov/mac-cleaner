// A finding's cleanup commands must be ones its rule declares (specs/20261228-145953-cleanup-commands/).
import { describe, expect, it } from 'vitest';

import { testContext } from './rules/test-context.ts';
import type { CleanupOption, Rule } from './rules/types.ts';
import { scan } from './scanner.ts';

const declared: CleanupOption = {
  id: 'a/one',
  template: 'a/one',
  group: 'A',
  title: 'One',
  command: 'tool rm NAME',
  effect: 'deletes',
  deletes: 'd',
  stays: 's',
  asksFirst: false,
  getBack: 'g',
};

function rule(cleanup: readonly CleanupOption[]): Rule {
  return {
    id: 'test/rule',
    version: 1,
    list: 'review',
    title: 'T',
    why: 'w',
    after: 'a',
    action: { kind: 'report' },
    cleanup: [declared],
    sources: [],
    evidence: 'e',
    roots: () => [],
    find: () => Promise.resolve({
      status: 'found',
      candidates: [{ key: 'k', bytes: 1, facts: [], blockedBy: [], cleanup, cleanupNote: 'First this.' }],
    }),
  };
}

describe('cleanup commands of a finding', () => {
  it('come with their note', async () => {
    const mine = { ...declared, id: 'a/one/x', command: 'tool rm x' };
    const report = await scan([rule([mine])], await testContext());
    expect(report.errors).toEqual([]);
    expect(report.findings[0]).toMatchObject({ cleanup: [mine], cleanupNote: 'First this.' });
  });

  it('are left out, and the item kept, when one is not declared or is there twice', async () => {
    const undeclared: CleanupOption = { ...declared, template: 'a/other' };
    const otherEffect: CleanupOption = {
      id: 'a/one',
      template: 'a/one',
      group: 'A',
      title: 'One',
      command: 'x',
      effect: 'lists',
      shows: 's',
    };
    for (const cleanup of [[undeclared], [otherEffect], [declared, declared]]) {
      const report = await scan([rule(cleanup)], await testContext());
      expect(report.findings[0]?.cleanup).toEqual([]);
      expect(report.errors[0]?.message).toMatch(/^Left out the cleanup commands of k: /);
    }
  });
});
