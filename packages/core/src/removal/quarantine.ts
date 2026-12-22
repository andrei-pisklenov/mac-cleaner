// The quarantine writer, shared by finding removal (guard.ts) and app removal (apps.ts): a journaled
// run folder, one rename per item on the same disk, and "delete for good" right after when asked.
// Also the result types and checks both callers share.
import { lstat } from 'node:fs/promises';
import path from 'node:path';

import { realPathOrNull } from '../realpath.ts';
import type { ListName, ScanContext } from '../rules/types.ts';
import type { Finding } from '../scanner.ts';
import { DAY_MS } from '../time.ts';
import { createDataFolder, ensureDataFolder, removeDataFile, removeDataFolder } from './data-files.ts';
import { manifestFile, newRunId, quarantineRoot, runDir, storedPath, writeManifest } from './journal.ts';
import type { ItemGroup, JournalIo, Manifest, ManifestItem, RemovalMode } from './journal.ts';
import { groupFields, logEvent } from './log.ts';
import { openDeleter } from './delete-protocol.ts';
import type { Deleter } from './delete-protocol.ts';
import { moveChecked, movingName } from './moves.ts';
import { purgeItems } from './purge.ts';
import type { PurgeProgress } from './purge.ts';

/** What a removal works on now: `done` of `total` items in this phase, and the item's title. */
export interface RemovalProgress {
  phase: 'checking' | 'moving' | 'deleting' | 'running';
  done: number;
  total: number;
  title: string;
}

export interface ItemOutcome {
  findingId: string;
  title: string;
  status: 'moved' | 'trashed' | 'deleted' | 'skipped' | 'failed';
  reason?: string;
  /** What the tool reported, for items removed by a tool command. */
  detail?: string;
  bytes: number;
}

export interface RemovalResult {
  runId: string | null;
  /** Set when nothing was moved for a reason that applies to the whole request. */
  aborted?: string;
  items: ItemOutcome[];
}

export const CHANGED = 'It changed since the scan; scan again';

export function skip(finding: Pick<Finding, 'id' | 'title' | 'bytes'>, reason: string): ItemOutcome {
  return { findingId: finding.id, title: finding.title, status: 'skipped', reason, bytes: finding.bytes };
}

export function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * After a move reported an error (the rename, or Finder's move to the Trash): true when the
 * checked object still stands at its place, the same device and inode and not a link. The item
 * then never left (skipped); otherwise something may be gone or misplaced (failed).
 */
export async function stillInPlace(real: string, checked: { device: number; inode: number }): Promise<boolean> {
  const now = await lstat(real).catch(() => null);
  return now !== null && !now.isSymbolicLink() && now.dev === checked.device && now.ino === checked.inode;
}

/** One item the quarantine takes, after every re-check of its caller. */
export interface QuarantineEntry {
  id: string;
  title: string;
  ruleId: string;
  ruleVersion: number;
  list: ListName;
  real: string;
  device: number;
  inode: number;
  bytes: number;
  kind: 'folder' | 'file';
  /** The finding's group, recorded in the journal for display. */
  group?: ItemGroup;
}

/**
 * Creates the quarantine root where it is missing, one folder at a time from the home folder, and
 * checks that every folder on the way is a plain folder, never a link: a recursive mkdir would
 * follow a linked `MacCleaner` or `Quarantine` and create the run folder wherever it points
 * (data-files.ts, specs/20261221-122204-data-files-no-links/). Returns the root's device, which
 * every item must share (a move, never a copy).
 */
async function plainQuarantineRoot(home: string, uid: number): Promise<number> {
  const refused = new Error('the quarantine folder is not a plain folder of yours');
  const root = quarantineRoot(home);
  await ensureDataFolder(root);
  const rootStats = await lstat(root);
  if (await realPathOrNull(root) !== root || rootStats.uid !== uid) {
    throw refused;
  }
  return rootStats.dev;
}

/**
 * Takes back a run folder this removal created when nothing moved into it. Only the manifest and
 * the two folders are removed, each by name in its checked folder, never through a link (a failed
 * manifest write takes back its own temporary file); anything else in it keeps the folder, which
 * then shows as unrecorded.
 */
async function removeEmptyRun(home: string, runId: string): Promise<void> {
  await removeDataFile(manifestFile(home, runId)).catch(() => undefined);
  const dir = runDir(home, runId);
  await removeDataFolder(path.join(dir, 'items')).catch(() => undefined);
  await removeDataFolder(dir).catch(() => undefined);
}

/** What happened to one entry at its move into the quarantine. */
type MoveOutcome =
  | { status: 'moved' }
  /** It never left its place: refused before the move, or moved and put back. */
  | { status: 'skipped'; reason: string }
  /** It is not at its place: the reason names where it is. */
  | { status: 'failed'; reason: string }
  /** Another object reached the item's quarantine entry and could not be taken out (FR-008). */
  | { status: 'other'; reason: string };

const OTHER_OBJECT = 'Another object reached Quarantine in its place; Mac Cleaner never restores or deletes it: remove it in Finder';

/**
 * Step 4 for one entry: checks it right before the move (same object, same disk as the
 * quarantine), then makes the checked move (moves.ts), which confirms what arrived and puts the
 * item back otherwise.
 */
async function moveIntoQuarantine(
  home: string,
  item: QuarantineEntry,
  target: string,
  staging: string,
  rootDevice: number,
  mover: Deleter,
): Promise<MoveOutcome> {
  let now;
  try {
    now = await lstat(item.real);
  } catch (error: unknown) {
    return { status: 'skipped', reason: errorText(error) };
  }
  if (now.isSymbolicLink() || now.dev !== item.device || now.ino !== item.inode) {
    return { status: 'skipped', reason: CHANGED };
  }
  if (now.dev !== rootDevice) {
    return { status: 'skipped', reason: 'It is on another disk than the quarantine; it is never copied' };
  }
  const move = { from: item.real, to: target, device: item.device, inode: item.inode, staging };
  const moved = await moveChecked(home, move, mover);
  switch (moved.status) {
    case 'moved':
      return { status: 'moved' };
    case 'refused':
    case 'put-back':
      return { status: 'skipped', reason: moved.reason };
    case 'stranded':
      return moved.other && moved.where === target ? { status: 'other', reason: OTHER_OBJECT } : { status: 'failed', reason: moved.reason };
  }
}

/**
 * Moves checked entries into a new quarantine run: the journal is written before anything moves,
 * each move is a single rename on the same disk, and "permanent" purges the run right after.
 */
export async function quarantineEntries(
  ctx: ScanContext,
  ready: readonly QuarantineEntry[],
  options: {
    mode: RemovalMode;
    retentionDays: number;
    io: JournalIo;
    onProgress?: (progress: RemovalProgress) => void;
  },
): Promise<RemovalResult> {
  const { io } = options;
  const home = ctx.home;
  const items: ItemOutcome[] = [];
  const byId = (e: QuarantineEntry): Pick<Finding, 'id' | 'title' | 'bytes'> => ({ id: e.id, title: e.title, bytes: e.bytes });
  const runId = newRunId(ctx.now);
  const manifest: Manifest = {
    version: 1,
    runId,
    createdAt: ctx.now.toISOString(),
    purgeAfter: new Date(ctx.now.getTime() + options.retentionDays * DAY_MS).toISOString(),
    mode: options.mode,
    items: ready.map((a, index): ManifestItem => ({
      n: index + 1,
      findingId: a.id,
      ruleId: a.ruleId,
      ruleVersion: a.ruleVersion,
      list: a.list,
      title: a.title,
      originalPath: a.real,
      kind: a.kind,
      bytes: a.bytes,
      device: a.device,
      inode: a.inode,
      state: 'pending',
      origin: 'removal',
      ...(a.group === undefined ? {} : { group: a.group }),
    })),
  };
  // Step 3 of removeFindings: the journal and the request's log line first; without them, nothing moves.
  let rootDevice: number;
  let runCreated = false;
  try {
    rootDevice = await plainQuarantineRoot(home, ctx.uid);
    // Each made by name in its checked folder; a run folder that exists already is an error.
    await createDataFolder(runDir(home, runId));
    runCreated = true;
    await createDataFolder(path.join(runDir(home, runId), 'items'));
    await writeManifest(home, manifest, io);
    await logEvent(home, io, 'request', { runId, count: ready.length, reason: options.mode });
  } catch (error: unknown) {
    // Nothing moved: remove the empty run folder so it does not linger as "unrecorded".
    if (runCreated) {
      await removeEmptyRun(home, runId);
    }
    return {
      runId: null,
      aborted: `Could not write the quarantine journal or the action log, so nothing was removed (${errorText(error)})`,
      items: ready.map((a) => skip(byId(a), 'Nothing was removed')),
    };
  }

  // Step 4: the quick checks and moves, in a tight loop, through one deleting process.
  const mover = openDeleter();
  try {
    for (const [index, item] of ready.entries()) {
      const record = manifest.items[index];
      if (record === undefined) {
        continue;
      }
      const target = storedPath(home, runId, record.n);
      options.onProgress?.({ phase: 'moving', done: index, total: ready.length, title: item.title });
      const outcome = await moveIntoQuarantine(home, item, target, movingName(runId, record.n), rootDevice, mover);
      if (outcome.status === 'skipped' || outcome.status === 'failed') {
        // Shown as "Not moved" in Quarantine. A skipped item gets its `skip` line from the caller,
        // so only a failed one is logged here.
        record.state = 'failed';
        record.reason = outcome.reason;
        items.push({ ...skip(byId(item), outcome.reason), status: outcome.status });
        if (outcome.status === 'failed') {
          await logEvent(home, io, 'error', { runId, findingId: item.id, path: item.real, reason: outcome.reason }).catch(() => undefined);
        }
        await writeManifest(home, manifest, io).catch(() => undefined);
        continue;
      }
      if (outcome.status === 'other') {
        // Another program's object in the item's entry (FR-008 of checked-moves): "Not moved", so
        // restore and purge never touch it. Reading the record never counts it as moved: its
        // device and inode are not the recorded ones.
        record.state = 'failed';
        record.reason = outcome.reason;
        items.push({ findingId: item.id, title: item.title, status: 'failed', reason: outcome.reason, bytes: item.bytes });
        await writeManifest(home, manifest, io).catch(() => undefined);
        await logEvent(home, io, 'error', { runId, findingId: item.id, path: item.real, reason: outcome.reason }).catch(() => undefined);
        continue;
      }
      // The move happened: record it first. A failing log or journal write must not hide it
      // (on reading, a stored entry that matches device and inode counts as moved anyway).
      record.state = 'moved';
      record.movedAt = new Date().toISOString();
      items.push({ findingId: item.id, title: item.title, status: 'moved', bytes: item.bytes });
      await writeManifest(home, manifest, io).catch(() => undefined);
      await logEvent(home, io, 'quarantine', {
        runId,
        findingId: item.id,
        ruleId: item.ruleId,
        path: item.real,
        bytes: item.bytes,
        ...groupFields(item.group),
      }).catch(() => undefined);
    }
  } finally {
    mover.close();
  }

  // Step 5: "delete for good" (Safe list only: requestCheck in guard.ts refused the rest): purge what was just moved.
  if (options.mode === 'permanent') {
    const report = options.onProgress;
    const purged = await purgeItems(home, runId, {
      allowReview: false,
      reason: 'permanent',
      io,
      ...(report === undefined ? {} : { onProgress: (p: PurgeProgress) => { report({ phase: 'deleting', ...p }); } }),
    });
    for (const outcome of items) {
      if (outcome.status !== 'moved') {
        continue;
      }
      const skip = purged.skipped.find((s) => s.findingId === outcome.findingId);
      if (purged.purged.includes(outcome.findingId)) {
        outcome.status = 'deleted';
      } else if (skip?.kept === true) {
        // Nothing was deleted: it stays in Quarantine as moved, and the undo command applies
        // (specs/20261221-125240-restore-protected-places/ FR-008).
        outcome.reason = skip.reason;
      } else {
        // Left partly deleted in the quarantine: it can no longer be restored as a whole, so it
        // must not read as "moved" with an undo command.
        outcome.status = 'failed';
        outcome.reason = `Partly deleted; the rest stays in Quarantine${skip === undefined ? '' : `: ${skip.reason}`}`;
      }
    }
  }
  return { runId, items };
}
