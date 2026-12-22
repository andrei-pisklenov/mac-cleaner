// The note for items from places macOS privacy protection guards (core's privacy-places.ts): in
// quarantine, other programs on this Mac can read them. Texts per
// specs/20261221-121023-protected-place-warning/contracts/protected-note.md; the owner approved
// the two sentences for one item.
import { formatNumber } from './format.ts';

const SENTENCES = {
  one: 'While in Quarantine, other programs on this Mac can read it (macOS protects it only in its own place). '
    + 'Delete it for good when you are sure.',
  many: 'While in Quarantine, other programs on this Mac can read them (macOS protects them only in their own place). '
    + 'Delete them for good when you are sure.',
};

/** Under a marked item still in quarantine on the Quarantine page. */
export const PROTECTED_ITEM_LINE = 'Other programs on this Mac can read it here; macOS protects it only in its own place.';

/** "A", "A and B", "A, B and C", "A, B, C and 2 more". */
function names(list: readonly string[]): string {
  const shown = list.slice(0, 3);
  const more = list.length - shown.length;
  if (more > 0) {
    return `${shown.join(', ')} and ${formatNumber(more)} more`;
  }
  return shown.length <= 1 ? shown.join('') : `${shown.slice(0, -1).join(', ')} and ${shown[shown.length - 1] ?? ''}`;
}

/** The confirmation's note for the marked items it would move to quarantine, or null for none. */
export function protectedItemsNote(titles: readonly string[]): { lead: string; text: string } | null {
  if (titles.length === 0) {
    return null;
  }
  return titles.length === 1
    ? { lead: `${names(titles)} comes from a place macOS protects.`, text: SENTENCES.one }
    : { lead: `${formatNumber(titles.length)} items come from places macOS protects: ${names(titles)}.`, text: SENTENCES.many };
}

/** Remove app's line for the marked ticked data folders, by their labels, or null for none. */
export function protectedFoldersNote(labels: readonly string[]): string | null {
  if (labels.length === 0) {
    return null;
  }
  const lowered = labels.map((label) => label.charAt(0).toLowerCase() + label.slice(1));
  return labels.length === 1
    ? `Its ${names(lowered)} comes from a place macOS protects. ${SENTENCES.one}`
    : `Its ${names(lowered)} come from places macOS protects. ${SENTENCES.many}`;
}

/** A Quarantine run's note for its marked items still in quarantine, or null for none. */
export function protectedRunNote(count: number): string | null {
  if (count === 0) {
    return null;
  }
  return count === 1
    ? 'Holds an item from a place macOS protects: other programs on this Mac can read it here. Delete it for good when you are sure.'
    : `Holds ${formatNumber(count)} items from places macOS protects: other programs on this Mac can read them here. `
      + 'Delete them for good when you are sure.';
}
