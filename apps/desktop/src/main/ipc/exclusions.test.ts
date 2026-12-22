import { describe, expect, it } from 'vitest';

import { exclusionTarget } from './exclusions.ts';

describe('exclusionTarget (a "Never suggest this" target from the window)', () => {
  it('keeps only the kind and the ID', () => {
    expect(exclusionTarget({ kind: 'group', id: 'project-artifacts/node-modules#workspace/app', path: '/etc' }))
      .toEqual({ kind: 'group', id: 'project-artifacts/node-modules#workspace/app' });
  });

  it.each([
    ['nothing', undefined],
    ['null', null],
    ['a string', 'finding:x'],
    ['an unknown kind', { kind: 'everything', id: 'x' }],
    ['an empty ID', { kind: 'finding', id: '' }],
    ['an ID that is not a string', { kind: 'rule', id: 42 }],
    ['an ID over 1000 characters', { kind: 'finding', id: 'x'.repeat(1001) }],
  ])('refuses %s', (_name, input) => {
    expect(exclusionTarget(input)).toBeNull();
  });
});
