import { describe, expect, it } from 'vitest';

import { visibleText } from './visibleText.ts';

describe('visibleText', () => {
  it('writes out bidi overrides, zero-width and control characters, and leaves the rest', () => {
    expect(visibleText('~/Downloads/report\u202Efdp.exe')).toBe('~/Downloads/report⟨U+202E⟩fdp.exe');
    expect(visibleText('a\u200Bb\u0007c\u2028d')).toBe('a⟨U+200B⟩b⟨U+0007⟩c⟨U+2028⟩d');
    expect(visibleText('~/Documents/Résumé ü 文件')).toBe('~/Documents/Résumé ü 文件');
  });
});
