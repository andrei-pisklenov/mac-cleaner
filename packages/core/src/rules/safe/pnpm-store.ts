import { readdir } from 'node:fs/promises';
import path from 'node:path';

import { formatBytes } from '../../measure/size.ts';
import { tildify } from '../../paths.ts';
import type { ProcessInfo } from '../../system/probe.ts';
import { blockWhileRunning, measureFor, perScan, toolReportedFolder } from '../helpers.ts';
import { pnpmCandidates } from '../shared/tool-paths.ts';
import { EVIDENCE } from '../sources.ts';
import type { Rule, ScanContext } from '../types.ts';

/** Where pnpm's default store lives, with one folder per pnpm major (v10, v11). */
const usualStore = (ctx: ScanContext): string => path.join(ctx.home, 'Library', 'pnpm', 'store');

/** Asks pnpm itself where its store is, the folder `pnpm store prune` works on (once per scan). */
const storeFolder = perScan((ctx: ScanContext) => toolReportedFolder(ctx, {
  tool: 'pnpm',
  folder: 'store',
  candidates: pnpmCandidates,
  args: ['store', 'path'],
  timeoutMs: 30_000,
  usual: usualStore(ctx),
  missing: 'pnpm has no store yet',
}));

const isPnpm = (proc: ProcessInfo): boolean => /(^|\/)pnpm(\.c?js)?(\s|$)/.test(proc.commandLine)
  || /(^|\/)pnpx?$/.test(proc.executable);

export const pnpmStore: Rule = {
  id: 'package-caches/pnpm',
  // 2: a store folder pnpm reports that cannot be read is "not checked", not "nothing found".
  version: 2,
  list: 'safe',
  title: 'pnpm store: packages no project uses',
  why: 'pnpm keeps every package once in its store and links projects to it. "pnpm store prune" removes '
    + 'the packages no project references; pnpm says it has no side effects on your projects.',
  after: 'A later install downloads a removed package again if a project needs it. pnpm deletes them for good, '
    + 'so they cannot go to quarantine. How much it frees is measured when it ran.',
  action: { kind: 'command', tool: ['pnpm'], args: ['store', 'prune'], permanent: true },
  sources: [
    { kind: 'official', title: 'pnpm store | pnpm', url: 'https://pnpm.io/cli/store' },
  ],
  evidence: `${EVIDENCE}#5-pnpm-store-pnpm-store-prune`,
  roots: () => [],
  // Only pnpm may change its store, also when nothing is offered (a custom rule must not move it).
  claims: async (ctx) => {
    const folder = await storeFolder(ctx);
    return folder.status === 'ok' ? [folder.path, usualStore(ctx)] : [usualStore(ctx)];
  },
  find: async (ctx) => {
    const folder = await storeFolder(ctx);
    if (folder.status !== 'ok') {
      return folder;
    }
    let size;
    try {
      size = await measureFor(ctx, folder.path);
    } catch {
      return { status: 'not-checked', reason: 'pnpm\'s store could not be read' };
    }
    if (size.files === 0) {
      return { status: 'none', reason: 'pnpm\'s store is empty' };
    }
    // Each pnpm major has its own store folder (v10, v11); prune works on its own one only.
    const others = (await readdir(path.dirname(folder.path)).catch(() => [] as string[]))
      .filter((name) => /^v\d+$/.test(name) && name !== path.basename(folder.path));
    return {
      status: 'found',
      candidates: [{
        key: 'store',
        // No bytes: pnpm cannot say beforehand how much of the store no project uses (Size unknown).
        measuredPath: folder.path,
        facts: [
          `Store from "pnpm store path": ${tildify(folder.path, ctx.home)}, ${formatBytes(size.bytes)} in all`,
          'pnpm cannot say in advance how much of it no project uses; the result shows what was freed',
          ...(others.length === 0 ? [] : [`The stores of other pnpm versions next to it (${others.join(', ')}) are not touched`]),
        ],
        blockedBy: await blockWhileRunning(ctx, 'pnpm', isPnpm),
      }],
    };
  },
};
