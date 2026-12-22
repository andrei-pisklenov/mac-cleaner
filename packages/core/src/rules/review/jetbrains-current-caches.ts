import path from 'node:path';

import { blockWhileRunning, isRealFolder } from '../helpers.ts';
import { installedBuild, installedJetBrainsVersions } from '../shared/jetbrains.ts';
import type { JetBrainsBuild } from '../shared/jetbrains.ts';
import { EVIDENCE } from '../sources.ts';
import type { Candidate, Rule } from '../types.ts';

/** How a second app that uses the same cache folder is named in the facts. */
function describeBuild(build: JetBrainsBuild): string {
  const number = build.build === '' ? '' : ` ${build.build}`;
  return build.rollback
    ? `the build${number} the JetBrains Toolbox keeps for rollback`
    : `another installed ${path.basename(build.app, '.app')}${number}`;
}

/** What "Invalidate Caches" removes. Local History and everything else stays. */
const PARTS = [
  { folder: 'caches', label: 'caches' },
  { folder: 'index', label: 'indexes' },
] as const;

export const jetbrainsCurrentCaches: Rule = {
  id: 'ide-caches/jetbrains-installed',
  version: 3,
  list: 'review',
  title: 'JetBrains caches of installed IDEs',
  why: 'Caches and indexes of a JetBrains IDE you have installed. This is what the IDE’s own '
    + '"Invalidate Caches" removes.',
  after: 'The IDE rebuilds them when you open your projects again.',
  risk: 'Re-indexing large projects takes a while. Local History stays. Inside the IDE, File › Invalidate '
    + 'Caches does the same.',
  action: { kind: 'quarantine' },
  sources: [{ kind: 'official', title: 'Invalidate caches | IntelliJ IDEA Documentation', url: 'https://www.jetbrains.com/help/idea/invalidate-caches.html' }],
  evidence: `${EVIDENCE}#23-jetbrains-caches-of-the-installed-ide-version`,
  roots: (ctx) => [path.join(ctx.home, 'Library', 'Caches', 'JetBrains')],
  claims: (ctx) => [path.join(ctx.home, 'Library', 'Caches', 'JetBrains')],
  find: async (ctx) => {
    const root = path.join(ctx.home, 'Library', 'Caches', 'JetBrains');
    const installed = await installedJetBrainsVersions(ctx);
    const candidates: Candidate[] = [];
    for (const [name, builds] of installed.versions) {
      const current = installedBuild(builds);
      if (current === undefined) {
        continue; // Only a rollback copy the Toolbox keeps uses it: not an installed IDE.
      }
      const appLabel = path.basename(current.app, '.app');
      // Every build that shares the folder uses these caches, a rollback copy too.
      const blockedBy = await blockWhileRunning(
        ctx,
        appLabel,
        (p) => builds.some((b) => p.executable.startsWith(`${b.app}/`)),
      );
      const others = builds.filter((b) => b !== current);
      const facts = [`Belongs to the installed ${appLabel}${current.build === '' ? '' : ` ${current.build}`}`];
      if (others.length > 0) {
        facts.push(`Also used by ${others.map(describeBuild).join(', ')}; waits while any of them runs`);
      }
      for (const part of PARTS) {
        const folder = path.join(root, name, part.folder);
        if (!(await isRealFolder(folder))) {
          continue;
        }
        candidates.push({
          key: path.relative(ctx.home, folder),
          title: `${appLabel} ${part.label} (${name})`,
          path: folder,
          facts,
          blockedBy,
        });
      }
    }
    return candidates.length === 0
      ? { status: 'none', reason: 'No caches of installed JetBrains IDEs' }
      : { status: 'found', candidates };
  },
};
