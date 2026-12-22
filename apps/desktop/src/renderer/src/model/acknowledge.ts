// Step 1 of the Needs review confirmation: the items whose warnings the user ticked go on; the
// rest stay in their list, still selected.
import { formatNumber } from './format.ts';
import type { Entry } from './groups.ts';

/** The rows whose every finding is acknowledged, in their order: what the confirmation goes on with. */
export function acknowledgedEntries(entries: readonly Entry[], acknowledged: ReadonlySet<string>): Entry[] {
  return entries.filter((e) => e.members.every((m) => acknowledged.has(m.id)));
}

/** The footer count of step 1: "2 of 3 ticked", and how many stay out while only some are. */
export function ackCount(ticked: number, total: number): string {
  const count = `${formatNumber(ticked)} of ${formatNumber(total)} ticked`;
  const out = total - ticked;
  if (ticked === 0 || out === 0) {
    return count;
  }
  return `${count} · ${formatNumber(out)} ${out === 1 ? 'is' : 'are'} left out`;
}
