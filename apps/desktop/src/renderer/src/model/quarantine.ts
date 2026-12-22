// Quarantine's tickable items and how the page counts them, shared by the page and the purge dialog.
import type { QuarantineItemView, QuarantineRunView, QuarantineSelectionView } from '../../../shared/api.ts';

/** One quarantined item the user can tick: still held, or partly deleted (delete only). */
export interface Choice {
  key: string;
  runId: string;
  item: QuarantineItemView;
}

/** The key the page ticks an item by: its run and its number in that run. */
export function choiceKey(runId: string, n: number): string {
  return `${runId}:${String(n)}`;
}

export function choicesOf(run: QuarantineRunView): Choice[] {
  return run.items
    .filter((item) => item.state === 'moved' || item.state === 'purge-incomplete')
    .map((item) => ({ key: choiceKey(run.runId, item.n), runId: run.runId, item }));
}

/**
 * The choices a run tick, a group tick or Select all covers: every choice except the "replaced on
 * restore" entries older versions made. Those come back only when ticked by their own box
 * (FR-005 in specs/20261219-235718-restore-safety/), for Restore and Delete for good alike.
 */
export function bulkChoices(choices: readonly Choice[]): Choice[] {
  return choices.filter((c) => c.item.origin !== 'replaced-on-restore');
}

/** Ticked items counted as the page shows them: one project's folders in one run are one item. */
export function rowCount(chosen: readonly Choice[]): number {
  return new Set(chosen.map((c) => (c.item.group === null ? c.key : `${c.runId}|${c.item.group.id}`))).size;
}

/** The chosen items by run, in the order the page shows them. */
export function byRun(chosen: readonly Choice[]): QuarantineSelectionView[] {
  const runs = new Map<string, number[]>();
  for (const c of chosen) {
    runs.set(c.runId, [...runs.get(c.runId) ?? [], c.item.n]);
  }
  return [...runs].map(([runId, items]) => ({ runId, items }));
}

/** Space still held: partly deleted items hold an unknown part of their size, so they count for nothing. */
export const bytesOf = (chosen: readonly Choice[]): number => chosen
  .filter((c) => c.item.state === 'moved')
  .reduce((sum, c) => sum + c.item.bytes, 0);
