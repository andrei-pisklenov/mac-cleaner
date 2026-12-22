// What the project rules (stale-node-modules.ts, project-artifacts.ts, and nvm-old-versions.ts for
// the walk) say the same way about an inactive project: how long nothing changed, whether it is in
// git, whether iCloud may sync it, whether the walk missed folders, and whether a program uses it
// right now.
import path from 'node:path';

import { formatNumber } from '../../../format.ts';
import { isInUse, tildify } from '../../../paths.ts';
import { isoDay, perScan, shortList } from '../../helpers.ts';
import type { ScanContext } from '../../types.ts';
import type { GitInfo } from './git.ts';

/** One snapshot of open files and working folders per scan (lsof), shared by the project rules. */
const openFilesOnce = perScan((ctx) => ctx.system.openFiles());

/** The fact that says how long the project has been inactive and by which threshold. */
export function inactivityFact(
  newestMs: number,
  newestWhat: string,
  ageDays: number,
  days: number,
  git: GitInfo | null,
): string {
  return newestMs > 0
    ? `Nothing changed for ${formatNumber(ageDays)} days (newest: ${newestWhat}, ${isoDay(newestMs)}); `
    + `inactive after ${formatNumber(days)} days${git?.worktree === true ? ' (the threshold for git worktrees)' : ''}`
    : `No dated change found; inactive after ${formatNumber(days)} days`;
}

/** The fact that says whether the project is in git, and how. */
export function gitFact(git: GitInfo | null): string {
  return git === null ? 'Not in a git repository' : git.worktree ? 'In a git worktree' : 'In a git repository';
}

/**
 * A warning for every item offered while the project walk could not read some folders (no
 * permission: ~/Documents and ~/Desktop without Full Disk Access). A project there, an .nvmrc or
 * a symbolic link into the item, was not seen, so it may still need the item. The owner chose a
 * warning over "not checked", which would offer nothing at all without Full Disk Access.
 */
export function unreadableFoldersWarnings(ctx: ScanContext, unreadable: readonly string[]): string[] {
  if (unreadable.length === 0) {
    return [];
  }
  const shown = unreadable.map((folder) => tildify(folder, ctx.home));
  return [`Some folders could not be read (${shortList(shown)}); a project in them may still need this`];
}

/** A warning for projects under ~/Desktop or ~/Documents, which iCloud may sync to other devices. */
export function syncedFolderWarnings(ctx: ScanContext, root: string): string[] {
  const top = path.relative(ctx.home, root).split(path.sep)[0];
  return top === 'Desktop' || top === 'Documents'
    ? [`If iCloud syncs Desktop and Documents, removing it from ~/${top} syncs to your other devices`]
    : [];
}

/**
 * Whether a program uses the project: what blocks the candidate, or else the fact that nothing
 * does. Asks lsof at the first candidate that needs it, once per scan. Unknown blocks.
 */
export async function projectUse(
  ctx: ScanContext,
  folders: readonly string[],
): Promise<{ blockedBy: string[]; facts: string[] }> {
  const open = await openFilesOnce(ctx);
  if (open === null) {
    return { blockedBy: ['Could not check whether a program uses this project'], facts: [] };
  }
  if (folders.some((folder) => isInUse(folder, open))) {
    return { blockedBy: ['A program has files or its working folder in this project; quit it first'], facts: [] };
  }
  return { blockedBy: [], facts: ['No program has a file or its working folder in the project'] };
}
