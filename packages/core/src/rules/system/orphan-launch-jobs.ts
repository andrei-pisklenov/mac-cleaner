import { constants } from 'node:fs/promises';
import path from 'node:path';

import { ownerAllowed } from '../../candidate-path.ts';
import { formatNumber } from '../../format.ts';
import { isStrictlyInside } from '../../paths.ts';
import { access, lstat, readdir, stat } from '../../reads.ts';
import { plistValue, shownPath, systemPath } from '../helpers.ts';
import { EVIDENCE } from '../sources.ts';
import type { Candidate, Rule, ScanContext } from '../types.ts';

/** Where system-wide job files live; the folder decides whether a job is an agent or a daemon. */
const JOB_FOLDERS = [
  { folder: 'Library/LaunchAgents', kind: 'Launch agent' },
  { folder: 'Library/LaunchDaemons', kind: 'Launch daemon' },
] as const;

type ProgramState = 'exists' | 'missing' | 'not-judged' | 'unknown';

/**
 * Whether a job's program is missing. Only an absolute path that does not exist counts (stat
 * follows links, so a link whose target is gone is missing too). A bare command name is found
 * on the search path, a program on another disk may only be disconnected, and a folder the scan
 * may not enter (permission) tells nothing: none of them is judged.
 * Program paths are checked on this Mac as given, also when the job folders come from a fixture
 * system root (`ScanContext.systemRoot`): a job file names real paths. This only reads (`stat`).
 */
export async function programState(program: string): Promise<ProgramState> {
  if (!path.isAbsolute(program)) {
    return 'not-judged';
  }
  if (isStrictlyInside(path.resolve(program).toLowerCase(), '/volumes')) {
    return 'not-judged';
  }
  try {
    await stat(program);
    return 'exists';
  } catch (error: unknown) {
    const code = (error as NodeJS.ErrnoException).code;
    return code === 'ENOENT' || code === 'ENOTDIR' ? 'missing' : 'unknown';
  }
}

interface Survey {
  candidates: Candidate[];
  /** Job folders that exist but could not be listed, as shown on the Mac. */
  unreadableFolders: string[];
  /** Job folders that were listed. */
  listed: number;
  unreadable: number;
  notJudged: number;
}

async function survey(ctx: ScanContext): Promise<Survey> {
  const result: Survey = { candidates: [], unreadableFolders: [], listed: 0, unreadable: 0, notJudged: 0 };
  for (const { folder, kind } of JOB_FOLDERS) {
    const full = systemPath(ctx, folder);
    let entries;
    try {
      entries = await readdir(full, { withFileTypes: true });
      result.listed += 1;
    } catch (error: unknown) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
        result.unreadableFolders.push(shownPath(folder));
      }
      continue;
    }
    for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
      ctx.signal?.throwIfAborted();
      if (!entry.isFile() || !entry.name.endsWith('.plist')) {
        continue;
      }
      const file = path.join(full, entry.name);
      const owner = await lstat(file).then((s) => s.uid, () => null);
      if (owner === null || !ownerAllowed('system', owner, ctx.uid)) {
        result.notJudged += 1;
        continue;
      }
      try {
        await access(file, constants.R_OK);
      } catch {
        result.unreadable += 1;
        continue;
      }
      // Program first; launchd uses the first ProgramArguments element only when it is missing.
      // A BundleProgram (relative to an app) is not judged.
      const declared = await plistValue(ctx, file, 'Program');
      const bundleProgram = declared === null ? await plistValue(ctx, file, 'BundleProgram') : null;
      const first = declared === null && bundleProgram === null ? await plistValue(ctx, file, 'ProgramArguments.0') : null;
      const program = declared ?? first;
      const state = program === null ? 'not-judged' : await programState(program);
      if (program === null || state !== 'missing') {
        result.notJudged += state === 'exists' ? 0 : 1;
        continue;
      }
      const label = await plistValue(ctx, file, 'Label');
      const shown = shownPath(`${folder}/${entry.name}`);
      result.candidates.push({
        key: `${folder}/${entry.name}`,
        title: `${kind} ${label ?? entry.name}`,
        path: file,
        facts: [
          `Its program ${program} does not exist (read from ${declared === null ? 'ProgramArguments, first element' : 'Program'})`,
          ...(label === null ? [] : [`Job label ${label}`]),
          `${kind === 'Launch daemon' ? 'A daemon: it runs for the whole Mac' : 'An agent: it runs for every user who logs in'} (${shown})`,
        ],
        blockedBy: [],
      });
    }
  }
  return result;
}

/**
 * System-wide launch agents and daemons whose program no longer exists, report only
 * (rules-evidence.md section 32).
 */
export const orphanLaunchJobs: Rule = {
  id: 'system/orphan-launch-jobs',
  // 2: a job folder that cannot be listed makes the rule "not checked" instead of "nothing found".
  version: 2,
  list: 'system',
  title: 'Launch job without its program',
  why: 'A launch agent or daemon tells macOS to start a program at login or at startup. The program this '
    + 'job names no longer exists, usually because the app that installed it was removed without its '
    + 'uninstaller, so macOS tries to start it and fails.',
  after: 'macOS stops trying to start the job. Removing it needs an admin password: unload it first '
    + '(sudo launchctl bootout system <file> for a daemon, launchctl bootout gui/<your user ID> <file> for an '
    + 'agent), then delete the file. Mac Cleaner only shows it.',
  risk: 'No documentation says an orphaned job is safe to remove. If its program is only missing for a '
    + 'while (an app in the middle of an update), the job no longer starts once its file is gone.',
  action: { kind: 'report' },
  sources: [
    { kind: 'official', title: 'Creating Launch Daemons and Agents | Apple', url: 'https://developer.apple.com/library/archive/documentation/MacOSX/Conceptual/BPSystemStartup/Chapters/CreatingLaunchdJobs.html' },
  ],
  evidence: `${EVIDENCE}#32-launch-agentsdaemons-whose-program-no-longer-exists`,
  roots: (ctx) => JOB_FOLDERS.map(({ folder }) => systemPath(ctx, folder)),
  find: async (ctx) => {
    const result = await survey(ctx);
    if (result.candidates.length > 0) {
      return { status: 'found', candidates: result.candidates };
    }
    if (result.listed === 0 && result.unreadableFolders.length === 0) {
      return { status: 'none', reason: 'There are no system-wide launch agents or daemons' };
    }
    const skipped = [
      ...(result.unreadable > 0 ? [`${formatNumber(result.unreadable)} could not be read`] : []),
      ...(result.notJudged > 0
        ? [`${formatNumber(result.notJudged)} name no program, a command name, or a program the scan cannot check`]
        : []),
    ];
    const notes = skipped.length > 0 ? ` (${skipped.join('; ')})` : '';
    // A folder that could not be listed may hold an orphaned job: not checked, never "none".
    if (result.unreadableFolders.length > 0) {
      return { status: 'not-checked', reason: `Could not read ${result.unreadableFolders.join(', ')}${notes}` };
    }
    return { status: 'none', reason: `No launch agent or daemon names a missing program${notes}` };
  },
};
