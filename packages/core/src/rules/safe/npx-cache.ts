import { readdir } from 'node:fs/promises';
import path from 'node:path';

import type { ProcessInfo } from '../../system/probe.ts';
import { blockWhileRunning, isRealFolder, plural } from '../helpers.ts';
import { NPM_SOURCES, npmLocationOnce } from '../shared/npm-location.ts';
import { EVIDENCE } from '../sources.ts';
import type { Rule } from '../types.ts';

const isNpx = (proc: ProcessInfo): boolean => {
  const cmd = proc.commandLine;
  return /(^|\/)npx(\s|$)/.test(cmd) || cmd.includes('/_npx/') || /\bnpm(-cli\.js)?\s+exec\b/.test(cmd);
};

export const npxCache: Rule = {
  id: 'package-caches/npx',
  version: 1,
  list: 'safe',
  title: 'npx cache',
  why: 'Packages that npx (npm exec) installed to run a command. npm documents removing them with '
    + '"npm cache npx rm".',
  after: 'The next npx call of a command installs it again, which takes a moment.',
  action: { kind: 'quarantine' },
  sources: [
    { kind: 'official', title: 'npm-exec | npm Docs', url: 'https://docs.npmjs.com/cli/v11/commands/npm-exec' },
    ...NPM_SOURCES,
  ],
  evidence: `${EVIDENCE}#2-npx-cache-npm_npx`,
  roots: async (ctx) => [(await npmLocationOnce(ctx)).path],
  find: async (ctx) => {
    const { path: base, facts } = await npmLocationOnce(ctx);
    const target = path.join(base, '_npx');
    if (!(await isRealFolder(target))) {
      return { status: 'none', reason: 'No npx cache folder' };
    }
    // Entries are hash-named folders, so there is no fixed marker name to look for.
    const entries = (await readdir(target)).filter((name) => !name.startsWith('.'));
    if (entries.length === 0) {
      return { status: 'none', reason: 'The npx cache is empty' };
    }
    return {
      status: 'found',
      candidates: [{
        key: path.relative(ctx.home, target),
        path: target,
        facts: [...facts, `${plural(entries.length, 'package set', 'package sets')} installed by npx`],
        // Tools started with npx (MCP servers, dev tools) run from this folder.
        blockedBy: await blockWhileRunning(ctx, 'npx', isNpx),
      }],
    };
  },
};
