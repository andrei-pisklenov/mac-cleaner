// `quarantine list`, `quarantine purge --expired` and `restore`: what is in quarantine, and the
// two ways out of it.
import { formatBytes, formatNumber } from '@mac-cleaner/core';

import type { Args } from '../args.ts';
import type { CliEnv } from '../env.ts';
import { EXIT } from '../env.ts';
import { sumBytes } from '../findings.ts';
import { json, printableDeep, scrubDeep, usageError } from '../output.ts';
import type { QuarantineItem } from '../removal-port.ts';

const STATE_TEXT: Record<QuarantineItem['state'], string> = {
  'pending': '  (not moved)',
  'moved': '',
  'restored': '  (restored)',
  'purged': '  (deleted for good)',
  'purge-incomplete': '  (partly deleted; cannot be restored)',
  'failed': '  (not moved)',
};

/** In quarantine and restorable. */
function isRestorable(item: QuarantineItem): boolean {
  return item.state === 'moved';
}

/**
 * Still in the quarantine folder: restorable, or partly deleted (a purge stopped part way, and what
 * is left stays there until it is deleted again, which the app's Quarantine page offers).
 */
function isHeld(item: QuarantineItem): boolean {
  return item.state === 'moved' || item.state === 'purge-incomplete';
}

/**
 * The space held items still use. A partly deleted item holds an unknown part of its size, so it
 * counts for nothing, as in the app's Quarantine page and `stats`.
 */
function heldBytes(items: readonly QuarantineItem[]): number {
  return sumBytes(items.filter(isRestorable));
}

/** Items of one group (two or more) together, in first-seen order; the others one by one. */
function quarantineRows(items: readonly QuarantineItem[]): { group?: QuarantineItem['group']; items: QuarantineItem[] }[] {
  const rows: { group?: QuarantineItem['group']; items: QuarantineItem[] }[] = [];
  const byGroup = new Map<string, QuarantineItem[]>();
  for (const item of items) {
    const id = item.group?.id;
    const members = id === undefined ? undefined : byGroup.get(id);
    if (members !== undefined) {
      members.push(item);
      continue;
    }
    const row = { ...(item.group === undefined ? {} : { group: item.group }), items: [item] };
    rows.push(row);
    if (id !== undefined) {
      byGroup.set(id, row.items);
    }
  }
  return rows.flatMap((row) => (row.items.length > 1 ? [row] : row.items.map((item) => ({ items: [item] }))));
}

export async function quarantineCommand(env: CliEnv, args: Args): Promise<number> {
  const asJson = args.flags.has('--json');
  const [sub, ...extra] = args.positional;
  if (sub === 'purge' && extra.length === 0) {
    return purgeCommand(env, args);
  }
  if (sub !== 'list' || extra.length > 0 || args.flags.has('--expired')) {
    return usageError(env, 'Usage: quarantine list [--json]   or   quarantine purge --expired [--json]');
  }
  const scrubbed = scrubDeep(await env.removal.listQuarantine(env.scanContext()), env.home);
  if (asJson) {
    json(env, { schema: 'mac-cleaner.quarantine', schemaVersion: 1, ...scrubbed });
    return EXIT.ok;
  }
  const listing = printableDeep(scrubbed);
  const runs = listing.runs.filter((run) => run.items.some(isHeld));
  if (runs.length === 0) {
    env.out('Nothing is in quarantine.');
  }
  for (const run of runs) {
    const held = run.items.filter(isHeld);
    const heldRows = quarantineRows(held).length;
    const paths = heldRows === held.length ? '' : ` (${formatNumber(held.length)} folders and files)`;
    env.out(`Run ${run.runId} · ${run.createdAt} · ${formatNumber(heldRows)} items${paths} · ${formatBytes(heldBytes(held))}`
      + ` · may be purged after ${run.purgeAfter}`);
    for (const row of quarantineRows(run.items)) {
      const { group } = row;
      if (group === undefined) {
        for (const item of row.items) {
          env.out(`  ${String(item.n).padStart(3)}  ${formatBytes(item.bytes).padStart(10)}  ${item.displayPath}${STATE_TEXT[item.state]}`);
        }
        continue;
      }
      // A project's node_modules folders (removed in the app): one line, then each folder inside it.
      const groupHeld = row.items.filter(isHeld);
      env.out(`       ${formatBytes(heldBytes(groupHeld)).padStart(10)}  ${group.title} · ${formatNumber(groupHeld.length)} folders`
        + `  ${group.displayPath}`);
      for (const item of row.items) {
        const inside = item.displayPath.startsWith(`${group.displayPath}/`)
          ? item.displayPath.slice(group.displayPath.length + 1)
          : item.displayPath;
        env.out(`  ${String(item.n).padStart(3)}  ${formatBytes(item.bytes).padStart(10)}    ${inside}${STATE_TEXT[item.state]}`);
      }
      if (row.items.some(isRestorable)) {
        env.out(`                   restore all of them: ${env.cli} restore ${run.runId} ${group.id}`);
      }
    }
  }
  if (listing.unrecorded.length > 0) {
    env.out(`\nFolders in the quarantine without a valid record (never emptied automatically): ${listing.unrecorded.join(', ')}`);
  }
  if (runs.some((run) => run.items.some(isRestorable))) {
    env.out(`\nRestore a run: ${env.cli} restore <run-id>   or single items: ${env.cli} restore <run-id> <number>...`
      + '   (a group ID restores all of its folders)');
  }
  if (runs.some((run) => run.items.some((item) => item.state === 'purge-incomplete'))) {
    env.out('Partly deleted items cannot be restored; delete what is left of them in the app\'s Quarantine page.');
  }
  return EXIT.ok;
}

/** Deletes for good what the app would purge at start: Safe items of runs past their date. */
async function purgeCommand(env: CliEnv, args: Args): Promise<number> {
  if (!args.flags.has('--expired')) {
    return usageError(env, 'quarantine purge needs --expired: it deletes only Safe items whose retention is over');
  }
  const scrubbed = scrubDeep(await env.removal.purgeExpired(env.scanContext(), env.now()), env.home);
  if (args.flags.has('--json')) {
    json(env, { schema: 'mac-cleaner.purge', schemaVersion: 1, ...scrubbed, purgedBytes: sumBytes(scrubbed.purged) });
    return EXIT.ok;
  }
  const outcome = printableDeep(scrubbed);
  if (outcome.purged.length > 0) {
    env.out(`Deleted for good ${formatNumber(outcome.purged.length)} items, ${formatBytes(sumBytes(outcome.purged))}:`);
  } else {
    env.out(outcome.skipped.length > 0
      ? 'No Safe items were deleted.'
      : 'Nothing in quarantine has reached the end of its retention.');
  }
  for (const item of outcome.purged) {
    env.out(`  ${formatBytes(item.bytes).padStart(10)}  ${item.displayPath}`);
  }
  if (outcome.skipped.length > 0) {
    env.out('\nNot deleted:');
    for (const item of outcome.skipped) {
      env.out(`  ${item.displayPath ?? item.id}: ${item.reason}`);
    }
    if (outcome.skipped.some((item) => item.reason.includes('needed review'))) {
      env.out('Items that needed review wait for you in the app\'s Quarantine.');
    }
  }
  return EXIT.ok;
}

export async function restoreCommand(env: CliEnv, args: Args): Promise<number> {
  const asJson = args.flags.has('--json');
  const [runId, ...itemIds] = args.positional;
  if (runId === undefined) {
    return usageError(env, 'restore needs a run ID. See them with: quarantine list');
  }
  const scrubbed = scrubDeep(await env.removal.restore(env.scanContext(), runId, itemIds), env.home);
  // Nothing restored but something refused (unknown run or items, blocked places): exit 3.
  const exit = scrubbed.restored.length === 0 && scrubbed.skipped.length > 0 ? EXIT.refused : EXIT.ok;
  if (asJson) {
    json(env, { schema: 'mac-cleaner.restore', schemaVersion: 1, runId, ...scrubbed });
    return exit;
  }
  const outcome = printableDeep(scrubbed);
  env.out(outcome.restored.length > 0 ? `Restored ${formatNumber(outcome.restored.length)} items:` : 'Nothing was restored.');
  for (const item of outcome.restored) {
    env.out(`  ${formatBytes(item.bytes).padStart(10)}  ${item.displayPath}`);
  }
  if (outcome.skipped.length > 0) {
    env.out('\nNot restored:');
    for (const item of outcome.skipped) {
      env.out(`  ${item.displayPath ?? item.id}: ${item.reason}`);
    }
  }
  return exit;
}
