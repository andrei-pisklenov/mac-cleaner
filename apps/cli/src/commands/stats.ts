// `stats`: how much space Mac Cleaner has freed, holds in quarantine and moved to the Trash.
import { formatBytes, formatNumber, readCleanupStats } from '@mac-cleaner/core';
import type { CleanupStats, FreedHow, ListName } from '@mac-cleaner/core';

import type { Args } from '../args.ts';
import type { CliEnv } from '../env.ts';
import { EXIT } from '../env.ts';
import { json, printableDeep, scrubDeep, usageError } from '../output.ts';

const FREED_HOW: Record<FreedHow, string> = {
  retention: 'after its time in quarantine (automatic or quarantine purge --expired)',
  chosen: 'deleted for good from quarantine by you',
  permanent: 'deleted for good right away (permanent mode)',
  tool: 'by the tools\' own commands',
  unknown: 'earlier; how was not recorded',
};

const LIST_NAMES: Record<ListName | 'unknown', string> = { safe: 'Safe', review: 'Needs review', system: 'System', unknown: 'Unknown list' };

function formatStats(stats: CleanupStats, cli: string): string {
  const lines = [
    `Deleted: ${formatBytes(stats.freed.allTime.bytes)} in ${formatNumber(stats.freed.allTime.items)} items`
    + ` (this month: ${formatBytes(stats.freed.thisMonth.bytes)})`,
    `Held in quarantine: ${formatBytes(stats.held.bytes)} in ${formatNumber(stats.held.items)} items`
    + ' (still uses its space until it is purged or deleted for good)',
  ];
  if (stats.trash.allTime.items > 0) {
    lines.push(`Moved to the Trash: ${formatBytes(stats.trash.allTime.bytes)} in ${formatNumber(stats.trash.allTime.items)} items`
      + ' (freed only when the Trash is emptied)');
  }
  if (stats.restored.items > 0) {
    lines.push(`Restored, not counted: ${formatBytes(stats.restored.bytes)} in ${formatNumber(stats.restored.items)} items`);
  }
  if (stats.snapshotHold !== null) {
    lines.push('', `A Time Machine local snapshot from ${stats.snapshotHold.since.slice(0, 10)} may still keep up to `
    + `${formatBytes(stats.snapshotHold.bytes)} of this on the disk: macOS gives that space back after the next Time `
    + 'Machine backup or when it removes the snapshot. Until then Time Machine can restore those files.');
  }
  if (stats.measured.items > 0) {
    lines.push(`Measured for ${formatNumber(stats.measured.items)} of them: ${formatBytes(stats.measured.deletedBytes)} deleted, `
      + `macOS reported ${formatBytes(Math.max(0, stats.measured.freeGainBytes))} more free space right afterwards (approximate).`);
  }
  if (stats.freedBy.length > 0) {
    lines.push('', 'Deleted, by how:');
    for (const entry of stats.freedBy) {
      lines.push(`  ${formatBytes(entry.bytes).padStart(10)}  ${FREED_HOW[entry.how]}`);
    }
  }
  if (stats.byList.length > 0) {
    lines.push('', 'Deleted, by list:');
    for (const entry of stats.byList) {
      lines.push(`  ${formatBytes(entry.bytes).padStart(10)}  ${LIST_NAMES[entry.list]}`);
    }
  }
  if (stats.byCategory.length > 0) {
    lines.push('', 'Deleted, by category:');
    for (const category of stats.byCategory) {
      lines.push(`  ${formatBytes(category.bytes).padStart(10)}  ${category.title}`);
      for (const rule of category.rules.slice(0, 3)) {
        lines.push(`  ${''.padStart(10)}    ${formatBytes(rule.bytes)} ${rule.title}`);
      }
    }
  }
  const active = stats.months.filter((m) => m.freedBytes > 0 || m.trashBytes > 0);
  if (active.length > 0) {
    lines.push('', 'Deleted per month (last 12 months):');
    for (const month of active) {
      lines.push(`  ${month.month}  ${formatBytes(month.freedBytes).padStart(10)}`
        + (month.trashBytes > 0 ? `  (+ ${formatBytes(month.trashBytes)} to the Trash)` : ''));
    }
  }
  if (stats.sources.damagedLogLines > 0) {
    lines.push('', `${formatNumber(stats.sources.damagedLogLines)} damaged lines in the action log were skipped.`);
  }
  if (stats.held.items > 0) {
    lines.push('', `Quarantine keeps its space until it is purged: ${cli} quarantine purge --expired deletes the Safe items `
    + 'whose retention is over (the app does this at start).');
  }
  return lines.join('\n');
}

export async function statsCommand(env: CliEnv, args: Args): Promise<number> {
  if (args.positional.length > 0) {
    return usageError(env, 'Usage: stats [--json]');
  }
  // Read only: the quarantine records and the action log of this home. Nothing is sent anywhere.
  const snapshots = (): Promise<Date[] | null> => env.scanContext().system.localSnapshotDates();
  const stats = await readCleanupStats(env.home, env.now(), env.rules, snapshots);
  if (args.flags.has('--json')) {
    json(env, scrubDeep({ schema: 'mac-cleaner.stats', schemaVersion: 1, ...stats }, env.home));
    return EXIT.ok;
  }
  env.out(formatStats(printableDeep(stats), env.cli));
  return EXIT.ok;
}
