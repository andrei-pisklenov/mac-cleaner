import { describe, expect, it } from 'vitest';

import { PROTECTED_ITEM_LINE, protectedFoldersNote, protectedItemsNote, protectedRunNote } from './protectedNote.ts';

const ONE = 'While in Quarantine, other programs on this Mac can read it (macOS protects it only in its own place). '
  + 'Delete it for good when you are sure.';
const MANY = 'While in Quarantine, other programs on this Mac can read them (macOS protects them only in their own place). '
  + 'Delete them for good when you are sure.';

describe('protectedItemsNote', () => {
  it('is null when no item comes from a protected place', () => {
    expect(protectedItemsNote([])).toBeNull();
  });

  it('names one item and uses the owner\'s text as written', () => {
    expect(protectedItemsNote(['Backup of iPhone from 2024-01-02'])).toEqual({
      lead: 'Backup of iPhone from 2024-01-02 comes from a place macOS protects.',
      text: ONE,
    });
  });

  it('names two or three items in the plural', () => {
    expect(protectedItemsNote(['A', 'B'])).toEqual({ lead: '2 items come from places macOS protects: A and B.', text: MANY });
    expect(protectedItemsNote(['A', 'B', 'C'])?.lead).toBe('3 items come from places macOS protects: A, B and C.');
  });

  it('names at most three items, then says how many more', () => {
    expect(protectedItemsNote(['A', 'B', 'C', 'D', 'E'])?.lead).toBe('5 items come from places macOS protects: A, B, C and 2 more.');
  });
});

describe('protectedFoldersNote', () => {
  it('is null when no ticked data folder comes from a protected place', () => {
    expect(protectedFoldersNote([])).toBeNull();
  });

  it('names the folders by their labels', () => {
    expect(protectedFoldersNote(['Sandbox container'])).toBe(`Its sandbox container comes from a place macOS protects. ${ONE}`);
    expect(protectedFoldersNote(['Sandbox container', 'Group container']))
      .toBe(`Its sandbox container and group container come from places macOS protects. ${MANY}`);
  });
});

describe('protectedRunNote and the item line', () => {
  it('says what a run holds, singular and plural, and nothing for none', () => {
    expect(protectedRunNote(0)).toBeNull();
    expect(protectedRunNote(1)).toBe('Holds an item from a place macOS protects: other programs on this Mac can read it here. '
      + 'Delete it for good when you are sure.');
    expect(protectedRunNote(3)).toBe('Holds 3 items from places macOS protects: other programs on this Mac can read them here. '
      + 'Delete them for good when you are sure.');
  });

  it('marks one item', () => {
    expect(PROTECTED_ITEM_LINE).toBe('Other programs on this Mac can read it here; macOS protects it only in its own place.');
  });
});
