import { readdir } from 'node:fs/promises';
import path from 'node:path';

import { blockWhileAppRunning, blockWhileRunning, executableNamed, isRealFolder, plural } from '../helpers.ts';
import { EVIDENCE } from '../sources.ts';
import type { Rule } from '../types.ts';

export const xcodeDerivedData: Rule = {
  id: 'developer/xcode-derived-data',
  // 2: Needs review instead of Safe: its only source is a community answer on Apple's forum, not
  // Apple's documentation (constitution II).
  version: 2,
  list: 'review',
  title: 'Xcode DerivedData',
  why: 'Build products, intermediate files and indexes Xcode creates for each project. They grow back when '
    + 'you build again.',
  after: 'The next build of each project is a full build, and Xcode indexes again, so code completion is '
    + 'slower for a while.',
  risk: 'Apple does not document removing this folder; the advice comes from developers on Apple\'s forum. '
    + 'Builds, logs and test results kept only here (an app you run from its build folder) are gone.',
  action: { kind: 'quarantine' },
  sources: [{
    kind: 'forum',
    title: 'What can I safely clean in ~/Library/Developer? | Apple Developer Forums',
    url: 'https://developer.apple.com/forums/thread/812408',
  }],
  evidence: `${EVIDENCE}#16-xcode-deriveddata-librarydeveloperxcodederiveddata`,
  roots: (ctx) => [path.join(ctx.home, 'Library', 'Developer', 'Xcode')],
  find: async (ctx) => {
    const target = path.join(ctx.home, 'Library', 'Developer', 'Xcode', 'DerivedData');
    if (!(await isRealFolder(target))) {
      return { status: 'none', reason: 'No Xcode DerivedData folder' };
    }
    const projects = (await readdir(target)).filter((name) => !name.startsWith('.'));
    if (projects.length === 0) {
      return { status: 'none', reason: 'Xcode DerivedData is empty' };
    }
    return {
      status: 'found',
      candidates: [{
        key: path.relative(ctx.home, target),
        path: target,
        facts: [`${plural(projects.length, 'entry', 'entries')} built by Xcode`],
        // An Apple engineer advises quitting Xcode before deleting behind its back.
        blockedBy: [
          ...await blockWhileAppRunning(ctx, 'com.apple.dt.Xcode', 'Xcode'),
          ...await blockWhileRunning(ctx, 'xcodebuild', executableNamed('xcodebuild')),
        ],
      }],
    };
  },
};
