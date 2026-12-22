import { readdir } from 'node:fs/promises';
import path from 'node:path';

import { blockWhileAppRunning, isRealFolder, plural } from '../helpers.ts';
import { APPLE_LIBRARY_CACHES, EVIDENCE } from '../sources.ts';
import type { Rule } from '../types.ts';

const CHROME_BUNDLE_ID = 'com.google.Chrome';

/** Chrome keeps one cache folder per profile: Default, Profile 1, ..., System Profile. */
function isProfileFolder(name: string): boolean {
  return name === 'Default' || name === 'System Profile' || name === 'Guest Profile' || /^Profile \d+$/.test(name);
}

export const chromeCache: Rule = {
  id: 'app-caches/google-chrome',
  version: 1,
  list: 'safe',
  title: 'Google Chrome cache',
  why: 'Pages and images Chrome keeps so sites load faster. Chrome’s own docs keep the profile (cookies, '
    + 'passwords, history, settings) in Application Support, not here.',
  after: 'Sites load a little slower until the cache fills again. You stay signed in; nothing in your '
    + 'profile is touched.',
  action: { kind: 'quarantine' },
  sources: [
    { kind: 'official', title: 'Clear cache & cookies | Google Chrome Help', url: 'https://support.google.com/chrome/answer/95582' },
    {
      kind: 'official',
      title: 'User Data Directory | Chromium docs',
      url: 'https://chromium.googlesource.com/chromium/src/+/HEAD/docs/user_data_dir.md',
    },
    APPLE_LIBRARY_CACHES,
  ],
  evidence: `${EVIDENCE}#11-google-chrome-cache-librarycachesgooglechrome`,
  roots: (ctx) => [path.join(ctx.home, 'Library', 'Caches', 'Google')],
  claims: (ctx) => [path.join(ctx.home, 'Library', 'Caches', 'Google', 'Chrome')],
  find: async (ctx) => {
    const target = path.join(ctx.home, 'Library', 'Caches', 'Google', 'Chrome');
    if (!(await isRealFolder(target))) {
      return { status: 'none', reason: 'No Google Chrome cache folder' };
    }
    const profiles = (await readdir(target)).filter(isProfileFolder);
    if (profiles.length === 0) {
      return { status: 'none', reason: 'The Chrome cache folder holds no profile caches, so it was left alone' };
    }
    return {
      status: 'found',
      candidates: [{
        key: path.relative(ctx.home, target),
        path: target,
        facts: [`Cache folders of ${plural(profiles.length, 'Chrome profile', 'Chrome profiles')} (${profiles.join(', ')})`],
        blockedBy: await blockWhileAppRunning(ctx, CHROME_BUNDLE_ID, 'Google Chrome'),
      }],
    };
  },
};
