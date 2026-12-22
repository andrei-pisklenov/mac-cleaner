import { describe, expect, it } from 'vitest';

import { printable, printableLine, scrubDeep } from './output.ts';

describe('scrubDeep', () => {
  it('replaces the home folder followed by a quote, newline or tab, in keys and nested values', () => {
    const value = {
      'a': 'open "/Users/al" failed',
      'b': 'line /Users/al\nnext',
      'd': 'tab /Users/al\tx',
      'list': [{ path: '/Users/al/cache' }, 7, null, true],
      '/Users/al/key': 'value',
    };
    expect(scrubDeep(value, '/Users/al')).toEqual({
      'a': 'open "~" failed',
      'b': 'line ~\nnext',
      'd': 'tab ~\tx',
      'list': [{ path: '~/cache' }, 7, null, true],
      '~/key': 'value',
    });
  });

  it('leaves a sibling home alone', () => {
    expect(scrubDeep(['/Users/alice/x', '/Users/al'], '/Users/al')).toEqual(['/Users/alice/x', '~']);
  });
});

describe('printable', () => {
  it('shows every control character but the line break as ?', () => {
    expect(printable('a\u001b[2Jb\u001b]0;title\u0007c\td\u009be\u007ff\ng')).toBe('a?[2Jb?]0;title?c?d?e?f\ng');
    expect(printable('Café 日本 ~/x')).toBe('Café 日本 ~/x');
    expect(printableLine('a\nb\rc\u001bd')).toBe('a?b?c?d');
  });
});
