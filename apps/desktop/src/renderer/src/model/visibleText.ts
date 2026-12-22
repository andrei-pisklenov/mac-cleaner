// Text from a record another program can write, shown so that every character is seen: control,
// format (bidi overrides, zero-width), line and paragraph separator characters are written out as
// ⟨U+XXXX⟩ instead of acting on the text around them
// (specs/20261221-125240-restore-protected-places/, review NIT-3).

const HIDDEN = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu;

export function visibleText(text: string): string {
  return text.replace(HIDDEN, (c) => `⟨U+${(c.codePointAt(0) ?? 0).toString(16).toUpperCase().padStart(4, '0')}⟩`);
}
