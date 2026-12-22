import { describe, expect, it } from 'vitest';

import { expandHome, isInUse, isSameOrNested, isStrictlyInside, scrubHome, tildify } from './paths.ts';

const home = '/Users/test';

describe('expandHome', () => {
  it('expands ~ and ~/', () => {
    expect(expandHome('~', home)).toBe('/Users/test');
    expect(expandHome('~/Library/Caches', home)).toBe('/Users/test/Library/Caches');
  });

  it('normalises absolute paths', () => {
    expect(expandHome('/Library//Caches/./x', home)).toBe('/Library/Caches/x');
  });

  it('rejects other users, relative paths and a relative home', () => {
    expect(() => expandHome('~root/x', home)).toThrow();
    expect(() => expandHome('Library/Caches', home)).toThrow();
    expect(() => expandHome('~/x', 'Users/test')).toThrow();
  });
});

describe('isStrictlyInside', () => {
  const root = '/Users/test/Library/Caches';

  it('accepts children', () => {
    expect(isStrictlyInside('/Users/test/Library/Caches/com.example', root)).toBe(true);
    expect(isStrictlyInside('/Users/test/Library/Caches/a/b/c', root)).toBe(true);
  });

  it('rejects the root itself', () => {
    expect(isStrictlyInside(root, root)).toBe(false);
    expect(isStrictlyInside(`${root}/`, root)).toBe(false);
  });

  it('rejects siblings that share a prefix', () => {
    expect(isStrictlyInside('/Users/test/Library/CachesOld/x', root)).toBe(false);
  });

  it('rejects escapes through ..', () => {
    expect(isStrictlyInside('/Users/test/Library/Caches/../Keychains', root)).toBe(false);
    expect(isStrictlyInside('/Users/test/Library/Caches/x/../../Mail', root)).toBe(false);
  });

  it('accepts names that only start with two dots', () => {
    expect(isStrictlyInside('/Users/test/Library/Caches/..hidden', root)).toBe(true);
  });

  it('rejects relative input', () => {
    expect(isStrictlyInside('Library/Caches/x', root)).toBe(false);
    expect(isStrictlyInside('/x', 'relative/root')).toBe(false);
  });
});

describe('isSameOrNested', () => {
  it('is true for the same path and for either one inside the other, not for siblings or another case', () => {
    expect(isSameOrNested('/Users/al/p', '/Users/al/p/')).toBe(true);
    expect(isSameOrNested('/Users/al/p/x', '/Users/al/p')).toBe(true);
    expect(isSameOrNested('/Users/al/p', '/Users/al/p/x')).toBe(true);
    expect(isSameOrNested('/Users/al/p', '/Users/al/project')).toBe(false);
    expect(isSameOrNested('/Users/al/p', '/Users/al/P')).toBe(false);
  });
});

describe('isInUse', () => {
  it('is true for the folder itself or anything inside it, not for a sibling with the same prefix', () => {
    expect(isInUse('/Users/al/p', ['/Users/al/p'])).toBe(true);
    expect(isInUse('/Users/al/p', ['/Users/al/p/node_modules/x.js'])).toBe(true);
    expect(isInUse('/Users/al/p', ['/Users/al/project/x.js', '/Users/al'])).toBe(false);
    expect(isInUse('/Users/al/p', [])).toBe(false);
  });

  it('compares control characters in the caret form lsof lists them in', () => {
    expect(isInUse('/Users/al/a\x01b', ['/Users/al/a^Ab/x'])).toBe(true);
    // A literal "^A" looks the same in lsof's listing: counted as open, never the other way round.
    expect(isInUse('/Users/al/a^Ab', ['/Users/al/a^Ab/x'])).toBe(true);
    expect(isInUse('/Users/al/tab\there', ['/Users/al/tab\there/x'])).toBe(true);
  });
});

describe('tildify', () => {
  it('shortens paths in the home folder only', () => {
    expect(tildify('/Users/test', home)).toBe('~');
    expect(tildify('/Users/test/.npm/_cacache', home)).toBe('~/.npm/_cacache');
    expect(tildify('/Users/tester/x', home)).toBe('/Users/tester/x');
    expect(tildify('/Library/Caches', home)).toBe('/Library/Caches');
  });
});

describe('scrubHome', () => {
  it('replaces every occurrence of the home folder', () => {
    expect(scrubHome('/Users/x/a and /Users/x/b', '/Users/x')).toBe('~/a and ~/b');
    expect(scrubHome('"/Users/x" and /Users/x. Done', '/Users/x')).toBe('"~" and ~. Done');
    // Only the whole folder: another user's folder that starts with the same letters stays.
    expect(scrubHome('/Users/al/x and /Users/alice/y', '/Users/al')).toBe('~/x and /Users/alice/y');
  });

  it('leaves text without the home folder alone', () => {
    expect(scrubHome('no path here, /tmp/x and /Users/other', '/Users/x')).toBe('no path here, /tmp/x and /Users/other');
  });
});
