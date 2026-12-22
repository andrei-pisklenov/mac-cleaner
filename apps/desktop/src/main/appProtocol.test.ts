import { describe, expect, it, vi } from 'vitest';

import { APP_PAGE_URL, appFileFor } from './appProtocol.ts';

// appProtocol.ts registers the scheme through Electron's protocol, which these tests never use.
vi.mock('electron', () => ({ protocol: {} }));

describe('appFileFor (what the app: scheme serves)', () => {
  const root = '/App/out/renderer';

  it('serves the page and its assets from the renderer folder', () => {
    expect(appFileFor(APP_PAGE_URL, root)).toBe('/App/out/renderer/index.html');
    expect(appFileFor('app://mac-cleaner/assets/index-abc.js', root)).toBe('/App/out/renderer/assets/index-abc.js');
    expect(appFileFor('app://mac-cleaner/assets/index-abc.css?v=1#x', root)).toBe('/App/out/renderer/assets/index-abc.css');
  });

  it('keeps a plain ../ inside the folder: the URL parser removes it first', () => {
    expect(appFileFor('app://mac-cleaner/../main/index.js', root)).toBe('/App/out/renderer/main/index.js');
  });

  it.each([
    ['another host', 'app://other/index.html'],
    ['another scheme', 'file:///App/out/renderer/index.html'],
    ['an encoded path out of the folder', 'app://mac-cleaner/%2e%2e%2fmain%2findex.js'],
    ['an encoded slash out of the folder', 'app://mac-cleaner/assets/..%2f..%2fmain/index.js'],
    ['the folder itself', 'app://mac-cleaner/'],
    ['a file type the build does not hold', 'app://mac-cleaner/assets/index.js.map'],
    ['a broken escape', 'app://mac-cleaner/%E0%A4%A'],
    ['no URL', 'not a url'],
  ])('refuses %s', (_name, url) => {
    expect(appFileFor(url, root)).toBeNull();
  });
});
