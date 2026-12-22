// Purge: deletes quarantined items for good, by the user's choice, in permanent mode or after the
// retention (FR-015, FR-017 in specs/20261127-160314-guarded-removal/), and brings the records of
// entries already gone up to date.
import { lstat } from 'node:fs/promises';

import { itemStoredPath, listRuns, readManifest, realIo, writeManifest } from './journal.ts';
import type { JournalIo, Manifest, ManifestItem, PurgeReason } from './journal.ts';
import { RunBusyError, withRunLock } from './lock.ts';
import { groupFields, logEvent, volumeFree } from './log.ts';
import { openDeleter } from './delete-protocol.ts';
import type { Deleter } from './delete-protocol.ts';
import { adoptStored, heldListing, leftoverReason, NothingDeleted, purgeEntry, stagingLeftover } from './moves.ts';

/** How far a purge is: `done` of `total` items, and the item it works on now. */
export interface PurgeProgress {
  done: number;
  total: number;
  title: string;
}

export interface PurgeOptions {
  /** Only these items (by n); all quarantined items of the run when left out. */
  items?: readonly number[];
  /** Items from the Needs review list are purged only when the user confirmed it. */
  allowReview: boolean;
  /** Why these items are deleted for good; recorded in the manifest and the log for the statistics. */
  reason: PurgeReason;
  /**
   * Also tries again items a purge left partly deleted. Only on the user's request: the
   * automatic purge at app start would otherwise fail on the same root-owned files every time.
   */
  retryIncomplete?: boolean;
  io?: JournalIo;
  /** Called before each item is deleted. */
  onProgress?: (progress: PurgeProgress) => void;
}

export interface PurgeResult {
  /** Finding IDs purged. */
  purged: string[];
  /** `kept`: the delete removed nothing; the item stays in Quarantine, restorable. */
  skipped: { findingId: string; reason: string; kept?: true }[];
}

function isPurgeable(item: ManifestItem, options: PurgeOptions): boolean {
  if (options.items !== undefined && !options.items.includes(item.n)) {
    return false;
  }
  return item.state === 'moved' || (item.state === 'purge-incomplete' && options.retryIncomplete === true);
}

/** Deletes quarantined items of a run for good. One purge or restore of a run at a time. */
export function purgeItems(home: string, runId: string, options: PurgeOptions): Promise<PurgeResult> {
  return withRunLock(home, runId, () => purgeLocked(home, runId, options));
}

async function purgeLocked(home: string, runId: string, options: PurgeOptions): Promise<PurgeResult> {
  const io = options.io ?? realIo;
  const result: PurgeResult = { purged: [], skipped: [] };
  const manifest = await readManifest(home, runId);
  if (manifest === null) {
    return result;
  }
  const todo: ManifestItem[] = [];
  let reconciled = false;
  const listing = heldListing();
  for (const item of manifest.items.filter((i) => isPurgeable(i, options))) {
    // A stored entry the record lost (a full disk after a move back to a held name) is purged
    // where it is, never counted as gone while its data is still in the run (RR3-1).
    if (await adoptStored(home, runId, item, listing)) {
      reconciled = true;
    }
    if (await restoredUnrecorded(home, runId, item)) {
      // Back at its place, though the record still said moved: nothing to delete, nothing freed.
      item.state = 'restored';
      item.restoredAt ??= new Date().toISOString();
      delete item.reason;
      reconciled = true;
      result.skipped.push({ findingId: item.findingId, reason: 'It was restored already' });
    } else if (item.list !== 'safe' && !options.allowReview) {
      // The automatic purge passes over these at every start: reported to the caller, never logged.
      result.skipped.push({ findingId: item.findingId, reason: 'Items that needed review are purged only when you confirm it' });
    } else {
      todo.push(item);
    }
  }
  if (reconciled) {
    await writeManifest(home, manifest, io).catch(() => undefined);
  }
  if (todo.length > 0) {
    // Like a removal, a purge starts with a request line, so History shows when and why it ran.
    await logEvent(home, io, 'request', { runId, count: todo.length, reason: `purge: ${options.reason}` }).catch(() => undefined);
  }
  // One deleting process for the whole call, started at the first item that needs deleting.
  const deleter = todo.length > 0 ? openDeleter() : null;
  try {
    for (const [index, item] of todo.entries()) {
      options.onProgress?.({ done: index, total: todo.length, title: item.title });
      await purgeOne(home, manifest, item, options.reason, io, result, deleter ?? undefined);
      // Recorded after every item: a purge that stops halfway (the app quits) keeps what it did.
      await writeManifest(home, manifest, io).catch(() => undefined);
    }
  } finally {
    deleter?.close();
  }
  return result;
}

/**
 * True when an item's stored entry is gone and the recorded object stands at its original place
 * (same device and inode, not a link): a restore moved it back but could not write the record (a
 * full disk). Without this, the purge would count it as deleted and as freed space. Read only.
 */
async function restoredUnrecorded(home: string, runId: string, item: ManifestItem): Promise<boolean> {
  if (item.state !== 'moved') {
    return false;
  }
  const gone = await lstat(itemStoredPath(home, runId, item))
    .then(() => false, (error: unknown) => (error as NodeJS.ErrnoException).code === 'ENOENT');
  if (!gone) {
    return false;
  }
  const back = await lstat(item.originalPath).catch(() => null);
  return back !== null && !back.isSymbolicLink() && back.dev === item.device && back.ino === item.inode;
}

async function purgeOne(
  home: string,
  manifest: Manifest,
  item: ManifestItem,
  purgedBy: PurgeReason,
  io: JournalIo,
  result: PurgeResult,
  deleter?: Deleter,
): Promise<void> {
  const { runId } = manifest;
  const stored = itemStoredPath(home, runId, item);
  const gone = await lstat(stored).then(() => false, (error: unknown) => (error as NodeJS.ErrnoException).code === 'ENOENT');
  let reason: string | undefined;
  let freeBefore: number | null = null;
  let freeAfter: number | null = null;
  const leftover = gone ? await stagingLeftover(home, runId, item) : null;
  if (leftover !== null) {
    // A move that did not finish left the item at a staging name: not deleted, not purged.
    const why = leftoverReason(home, leftover, item.originalPath);
    result.skipped.push({ findingId: item.findingId, reason: why });
    await logEvent(home, io, 'error', { runId, findingId: item.findingId, reason: why }).catch(() => undefined);
    return;
  }
  if (gone) {
    // Nothing is left to delete (for example an earlier purge finished it): it is purged.
    reason = 'It was already gone from quarantine';
  } else {
    try {
      freeBefore = await volumeFree(home);
      reason = (await purgeEntry(home, stored, deleter)).note;
      freeAfter = await volumeFree(home);
    } catch (error: unknown) {
      if (error instanceof NothingDeleted) {
        // Nothing was deleted: the item is intact, stays moved and restorable, with the reason
        // (specs/20261221-125240-restore-protected-places/ FR-006).
        item.reason = `Not deleted for good: ${error.message}; it is still in Quarantine`;
        result.skipped.push({ findingId: item.findingId, reason: item.reason, kept: true });
        await logEvent(home, io, 'error', { runId, findingId: item.findingId, reason: item.reason }).catch(() => undefined);
        return;
      }
      // For example files owned by root inside a cache: whatever is left stays in quarantine.
      item.state = 'purge-incomplete';
      item.reason = error instanceof Error ? error.message : String(error);
      result.skipped.push({ findingId: item.findingId, reason: item.reason });
      await logEvent(home, io, 'error', { runId, findingId: item.findingId, reason: item.reason }).catch(() => undefined);
      return;
    }
  }
  item.state = 'purged';
  item.purgedAt = new Date().toISOString();
  item.purgedBy = purgedBy;
  if (reason === undefined) {
    delete item.reason;
  } else {
    item.reason = reason;
  }
  result.purged.push(item.findingId);
  await logEvent(home, io, 'purge', {
    runId,
    findingId: item.findingId,
    path: item.originalPath,
    bytes: item.bytes,
    purgedBy,
    ...(freeBefore === null || freeAfter === null ? {} : { freeBefore, freeAfter }),
    ...(reason === undefined ? {} : { reason }),
    ...groupFields(item.group),
  }).catch(() => undefined);
}

/**
 * Finishes items a purge left "partly purged" whose quarantine entry is gone by now (deleted
 * outside the app, or by an interrupted purge): they are purged. The automatic purge never tries
 * such items again (retryIncomplete), so without this they would stay listed. Never deletes
 * anything; only the record is brought up to date. Returns the finding IDs repaired.
 */
export async function repairVanished(home: string, io: JournalIo = realIo): Promise<string[]> {
  const repaired: string[] = [];
  const { manifests } = await listRuns(home);
  for (const { runId } of manifests) {
    // A run another process works on now is left for the next start.
    await withRunLock(home, runId, async () => {
      const manifest = await readManifest(home, runId);
      if (manifest === null) {
        return;
      }
      let changed = false;
      const listing = heldListing();
      for (const item of manifest.items) {
        if (item.state !== 'purge-incomplete') {
          continue;
        }
        if (await adoptStored(home, runId, item, listing)) {
          changed = true;
          continue;
        }
        const gone = await lstat(itemStoredPath(home, runId, item))
          .then(() => false, (error: unknown) => (error as NodeJS.ErrnoException).code === 'ENOENT');
        if (!gone) {
          continue;
        }
        item.state = 'purged';
        item.purgedAt ??= new Date().toISOString();
        item.reason = 'It was already gone from quarantine';
        changed = true;
        repaired.push(item.findingId);
        await logEvent(home, io, 'purge', {
          runId,
          findingId: item.findingId,
          path: item.originalPath,
          bytes: item.bytes,
          reason: item.reason,
          ...groupFields(item.group),
        }).catch(() => undefined);
      }
      if (changed) {
        await writeManifest(home, manifest, io);
      }
    }).catch((error: unknown) => {
      if (!(error instanceof RunBusyError)) {
        throw error;
      }
    });
  }
  return repaired;
}

/** Runs whose retention ended: Safe items are purged; Review items wait for the user. */
export async function purgeExpired(
  home: string,
  manifests: readonly Manifest[],
  now: Date,
  io?: JournalIo,
): Promise<PurgeResult> {
  const total: PurgeResult = { purged: [], skipped: [] };
  for (const manifest of manifests) {
    if (Date.parse(manifest.purgeAfter) > now.getTime()) {
      continue;
    }
    try {
      const result = await purgeItems(home, manifest.runId, { allowReview: false, reason: 'retention', ...(io ? { io } : {}) });
      total.purged.push(...result.purged);
      total.skipped.push(...result.skipped);
    } catch (error: unknown) {
      if (!(error instanceof RunBusyError)) {
        throw error;
      }
      // The other process works on this run now; the next purge takes it up again.
      const waiting = manifest.items.filter((i) => i.state === 'moved' && i.list === 'safe');
      total.skipped.push(...waiting.map((i) => ({ findingId: i.findingId, reason: error.message })));
    }
  }
  return total;
}

/** One run's part of the automatic purge: its manifest as listed before the purge, and what went. */
export interface ExpiredRunPurge {
  manifest: Manifest;
  result: PurgeResult;
}

/**
 * The automatic purge, as the app runs it at start and the command line's `quarantine purge
 * --expired`: records of items already gone from quarantine are brought up to date first (nothing
 * is deleted there), then every run whose retention ended is purged. One run at a time, so each
 * result belongs to one manifest: the same finding (a cache removed twice) can sit in several
 * runs, and its size must come from the run it was purged from.
 */
export async function purgeExpiredRuns(home: string, now: Date): Promise<ExpiredRunPurge[]> {
  await repairVanished(home).catch(() => []);
  const { manifests } = await listRuns(home);
  const runs: ExpiredRunPurge[] = [];
  for (const manifest of manifests) {
    runs.push({ manifest, result: await purgeExpired(home, [manifest], now) });
  }
  return runs;
}
