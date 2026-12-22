import { CONFIRM_WORD as CORE_CONFIRM_WORD } from '@mac-cleaner/core';
import { describe, expect, it } from 'vitest';

import { CONFIRM_WORD } from '../shared/confirm.ts';

describe('CONFIRM_WORD (shared with the window, which cannot import core)', () => {
  it('is the word core checks', () => {
    expect(CONFIRM_WORD).toBe(CORE_CONFIRM_WORD);
  });
});
