import { formatNumber } from '../../format.ts';
import { plural } from '../helpers.ts';
import { EVIDENCE } from '../sources.ts';
import type { Rule } from '../types.ts';

/** `com.apple.TimeMachine.2026-12-04-102003.local`, as `tmutil listlocalsnapshots /` prints them. */
const SNAPSHOT = /^com\.apple\.TimeMachine\.(\d{4})-(\d{2})-(\d{2})-(\d{2})(\d{2})(\d{2})\.local$/;

/** The snapshot's date and time ("2026-12-04 10:20"), or null for names of another shape. */
export function snapshotTime(name: string): string | null {
  const match = SNAPSHOT.exec(name.trim());
  if (match === null) {
    return null;
  }
  const [, year, month, day, hour, minute] = match;
  return `${year ?? ''}-${month ?? ''}-${day ?? ''} ${hour ?? ''}:${minute ?? ''}`;
}

/**
 * Time Machine local snapshots, information only (rules-evidence.md section 28): macOS counts
 * their space as available and deletes them by itself as they age or when space is needed.
 */
export const timeMachineSnapshots: Rule = {
  id: 'system/time-machine-snapshots',
  version: 1,
  list: 'system',
  title: 'Time Machine local snapshots',
  why: 'Time Machine keeps local snapshots on your startup disk as recent restore points. Apple says your '
    + 'Mac counts the space they use as available storage and deletes them as they age or when space is needed.',
  after: 'Nothing to do: macOS frees this space by itself when it is needed. To remove them now, Apple\'s '
    + 'method is to turn off automatic backups in Time Machine settings for a few minutes, then turn them on '
    + 'again. Restoring from those points then needs the backup disk.',
  action: { kind: 'report' },
  sources: [
    { kind: 'official', title: 'About Time Machine local snapshots | Apple Support', url: 'https://support.apple.com/en-us/102154' },
  ],
  evidence: `${EVIDENCE}#28-time-machine-local-snapshots`,
  roots: () => [],
  find: async (ctx) => {
    const result = await ctx.system.runTool(['/usr/bin/tmutil'], ['listlocalsnapshots', '/'], 15_000);
    if (result === null) {
      return { status: 'not-checked', reason: 'tmutil was not found' };
    }
    if (result.exitCode !== 0) {
      return { status: 'not-checked', reason: 'tmutil could not list the local snapshots' };
    }
    const times = result.stdout.split('\n').map(snapshotTime).filter((t): t is string => t !== null).sort();
    const oldest = times[0];
    const newest = times.at(-1);
    if (oldest === undefined || newest === undefined) {
      return { status: 'none', reason: 'There are no Time Machine local snapshots on the startup disk' };
    }
    return {
      status: 'found',
      candidates: [{
        key: 'startup-disk',
        title: `Time Machine local snapshots · ${formatNumber(times.length)}`,
        // No bytes: tmutil does not report their size (Size unknown).
        facts: [
          `${plural(times.length, 'local snapshot', 'local snapshots')} on the startup disk (tmutil listlocalsnapshots /)`,
          times.length === 1 ? `Taken ${oldest}` : `Oldest ${oldest}, newest ${newest}`,
          'Their size is not shown: tmutil does not report it',
        ],
        blockedBy: [],
      }],
    };
  },
};
