// Restore: puts quarantined items back at their original place. Whatever stands there now stays
// exactly as it is and the item is skipped (specs/20261219-235718-restore-safety/, amending FR-016
// of specs/20261127-160314-guarded-removal/): nothing in a run folder may decide what restore moves.
import { createHash, randomBytes } from 'node:crypto';
import { lstat, readdir } from 'node:fs/promises';
import type { Stats } from 'node:fs';
import path from 'node:path';

import { deniedReason } from '../deny.ts';
import { isStrictlyInside, tildify } from '../paths.ts';
import { realPathOrNull } from '../realpath.ts';
import { heldName, itemStoredPath, readManifest, realIo, runDir, writeManifest } from './journal.ts';
import type { JournalIo, Manifest, ManifestItem } from './journal.ts';
import { withRunLock } from './lock.ts';
import { groupFields, logEvent } from './log.ts';
import { openDeleter } from './delete-protocol.ts';
import type { Deleter } from './delete-protocol.ts';
import { adoptStored, heldListing, leftoverReason, moveChecked, movingName, restoringName, stagingLeftover } from './moves.ts';
import type { HeldListing } from './moves.ts';
import { creationProblem, protectedPlaceOf, protectedPlaceProblem } from './protected-places.ts';
import { RULES } from '../rules/index.ts';
import { errorText } from './quarantine.ts';

export interface RestoreResult {
  restored: string[];
  skipped: { findingId: string; reason: string }[];
}

/** Why the original path may not be restored to, or null when it may. */
async function targetProblem(home: string, target: string): Promise<string | null> {
  if (!path.isAbsolute(target) || !isStrictlyInside(target, home) || deniedReason(target, home) !== null) {
    return 'Its original place is not allowed';
  }
  // Every existing folder on the way must be a real folder at exactly this path (no links).
  let current = path.dirname(target);
  while (isStrictlyInside(current, home)) {
    const real = await realPathOrNull(current);
    if (real !== null && real !== current) {
      return 'A folder on the way to its original place is now a link';
    }
    current = path.dirname(current);
  }
  return null;
}

/**
 * Why the item may not be moved back now, or null when it may: the stored entry must be the
 * recorded object, and nothing at all may stand at the original place (FR-001). Read only.
 */
async function moveBackProblem(
  home: string,
  runId: string,
  stored: string,
  item: ManifestItem,
): Promise<string | null> {
  try {
    const storedStats = await lstat(stored);
    // A link is refused by moveEntry; here only the recorded identity counts.
    if (storedStats.dev !== item.device || storedStats.ino !== item.inode) {
      return 'The quarantined item is not the one that was moved';
    }
  } catch (error: unknown) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
      return errorText(error);
    }
    // An interrupted move may have left it at a staging name (checked-moves FR-003).
    const at = await stagingLeftover(home, runId, item);
    return at === null ? 'It is no longer in quarantine' : leftoverReason(home, at, item.originalPath);
  }
  try {
    await lstat(item.originalPath);
    return placeTakenReason(item.originalPath, home);
  } catch (error: unknown) {
    return (error as NodeJS.ErrnoException).code === 'ENOENT' ? null : errorText(error);
  }
}

/**
 * How many folders on the way to `dir` are missing, counted from the deepest one up, read only.
 * The move's process creates them by name inside folders it confirmed, and removes them again
 * when the move does not happen (FR-006 of specs/20261221-121628-checked-moves/).
 */
async function missingFolders(home: string, dir: string): Promise<number> {
  let missing = 0;
  for (let current = dir; isStrictlyInside(current, home); current = path.dirname(current)) {
    if (await lstat(current).then(() => true, () => false)) {
      break;
    }
    missing += 1;
  }
  return missing;
}

export interface RestoreOptions {
  /**
   * Only these items (by n), whatever their origin. Left out, the whole run: only the items the
   * removal moved, never the "replaced on restore" entries older versions made (FR-004).
   */
  items?: readonly number[];
  /**
   * The items (by n) the user confirmed for a protected place, after the app showed their paths
   * (FR-011 of specs/20261221-125240-restore-protected-places/). Never given by the command line.
   */
  confirmed?: readonly RestoreConfirmation[];
  io?: JournalIo;
}

/** An item that would go back into a place macOS protects: the app asks before it moves (FR-010). */
/**
 * The user's yes for one item, bound to what the question showed: the item's number and the token
 * of its record at that moment (FR-011, bound after review: a record rewritten since then no
 * longer matches).
 */
export interface RestoreConfirmation {
  n: number;
  token: string;
}

/**
 * What the question shows and the yes is bound to: the run, the item's number, its original place
 * and the stored object's identity. Any change to the record gives another token.
 */
export function confirmationToken(runId: string, item: Pick<ManifestItem, 'n' | 'originalPath' | 'device' | 'inode'>): string {
  return createHash('sha256').update(JSON.stringify([runId, item.n, item.originalPath, item.device, item.inode])).digest('hex');
}

/** For tests only: replaces the device a folder of the item reads, to stand in for a mounted volume. */
export interface SecondNameHooks {
  deviceOf?: (at: string, stats: Stats) => number;
}

/**
 * Why an item may not go into, or stay in, a place macOS protects because it could still be
 * reached from another place, or null: a file with more than one name (a hard link, which also
 * comes from ordinary tools such as `git clone --local` or `cp -al`), another volume inside it, or
 * a part that cannot be read through (re-review RR-1). Every file of a folder is looked at, without
 * following links. Read only.
 */
export async function secondNameProblem(
  root: string,
  originalPath: string,
  home: string,
  hooks: SecondNameHooks = {},
): Promise<string | null> {
  const place = tildify(originalPath, home);
  const deviceOf = (at: string, stats: Stats): number => hooks.deviceOf?.(at, stats) ?? stats.dev;
  try {
    const top = await lstat(root);
    if (!top.isDirectory()) {
      return top.nlink > 1 ? linkedReason(place) : null;
    }
    const folders = [root];
    for (let folder = folders.pop(); folder !== undefined; folder = folders.pop()) {
      for (const entry of await readdir(folder, { withFileTypes: true })) {
        const at = path.join(folder, entry.name);
        const stats = await lstat(at);
        if (stats.isDirectory()) {
          if (deviceOf(at, stats) !== top.dev) {
            return `It holds another volume, which Mac Cleaner does not move into a folder macOS protects (${place})`;
          }
          folders.push(at);
        } else if (stats.nlink > 1) {
          return linkedReason(place);
        }
      }
    }
    return null;
  } catch {
    return `Part of it cannot be read, so Mac Cleaner cannot check it before putting it into a folder macOS protects (${place})`;
  }
}

function linkedReason(place: string): string {
  return `It has more than one name (a hard link), so it could still be reached from another place; `
    + `Mac Cleaner does not put it into a folder macOS protects (${place})`;
}

/** The skip reason of a protected item whose record changed since the user confirmed it. */
export function changedSinceAskedReason(originalPath: string, home: string): string {
  return `It changed since you confirmed it (${tildify(originalPath, home)}); restore it again to see where it goes`;
}

export interface ProtectedRestoreItem {
  n: number;
  title: string;
  /** Its original place, in `~` form. */
  path: string;
  /** What a yes for this item must carry back (confirmationToken). */
  token: string;
}

/** The skip reason of a protected item nobody confirmed (FR-011). */
export function askFirstReason(originalPath: string, home: string): string {
  return `It goes back into a folder macOS protects (${tildify(originalPath, home)}); restore it in the app, which asks you first`;
}

/** The items a restore looks at: by number, or the whole run's removal items (FR-004 of restore safety). */
function chosenItems(manifest: Manifest, items: readonly number[] | undefined): ManifestItem[] {
  // The origin comes from the run, but it can only make a whole-run restore do less.
  return manifest.items.filter((i) => (items === undefined ? i.origin === 'removal' : items.includes(i.n)));
}

/**
 * Every check before an item's move, read only: its place, a protected place's shape, the stored
 * entry and its place, and the folders to make. The reason it stays, or what the move needs.
 */
async function checkBeforeMove(
  home: string,
  runId: string,
  item: ManifestItem,
  listing: HeldListing,
): Promise<{ problem: string } | { stored: string; missing: number }> {
  // The record is forgeable: a place macOS protects takes back only what a rule takes from
  // there (specs/20261221-125240-restore-protected-places/).
  const problem = await targetProblem(home, item.originalPath)
    ?? protectedPlaceProblem(home, item, RULES.map((rule) => rule.id));
  if (problem !== null) {
    return { problem };
  }
  // Every refusal before the move is a skip: nothing moved (contracts/restore-and-outcomes.md).
  // A stored entry the record lost (a full disk after a move back to a held name) is found first;
  // restore has looked already and written it, the preview only reads.
  await adoptStored(home, runId, item, listing);
  const stored = itemStoredPath(home, runId, item);
  const refusal = await moveBackProblem(home, runId, stored, item);
  if (refusal !== null) {
    return { problem: refusal };
  }
  // Never a folder made inside a place macOS protects (FR-004 of restore-protected-places).
  const missing = await missingFolders(home, path.dirname(item.originalPath));
  const creation = creationProblem(home, path.dirname(item.originalPath), missing);
  return creation === null ? { stored, missing } : { problem: creation };
}

/** What a restore would ask about (FR-010): the protected items, and the numbers of the others. */
export interface RestorePreview {
  asking: ProtectedRestoreItem[];
  /** The other chosen items still in quarantine, which restore without a question. */
  others: number[];
}

/**
 * The chosen items that would go back into a place macOS protects: every check passes and the
 * original place lies in a protected place (FR-010). Read only; the app shows them and asks.
 */
export async function restorePreview(
  home: string,
  runId: string,
  options: { items?: readonly number[] } = {},
): Promise<RestorePreview> {
  const preview: RestorePreview = { asking: [], others: [] };
  const manifest = await readManifest(home, runId);
  if (manifest === null) {
    return preview;
  }
  const listing = heldListing();
  for (const item of chosenItems(manifest, options.items).filter((i) => i.state === 'moved')) {
    if (protectedPlaceOf(home, item.originalPath) !== null && !('problem' in await checkBeforeMove(home, runId, item, listing))) {
      const token = confirmationToken(runId, item);
      preview.asking.push({ n: item.n, title: item.title, path: tildify(item.originalPath, home), token });
    } else {
      preview.others.push(item.n);
    }
  }
  return preview;
}

/** The skip reason when anything at all stands at an item's original place (FR-001). */
function placeTakenReason(originalPath: string, home: string): string {
  return `Something now stands at its original place (${tildify(originalPath, home)}); move it away, then restore again.`;
}

/**
 * Puts quarantined items back. Anything at an item's original place (a folder, a file, a link,
 * even one that points nowhere) skips the item: never moved aside, merged or overwritten.
 */
export function restoreItems(
  home: string,
  runId: string,
  options: RestoreOptions = {},
): Promise<RestoreResult> {
  return withRunLock(home, runId, () => restoreLocked(home, runId, options));
}

async function restoreLocked(
  home: string,
  runId: string,
  options: RestoreOptions,
): Promise<RestoreResult> {
  const io = options.io ?? realIo;
  const result: RestoreResult = { restored: [], skipped: [] };
  // History explains every refusal, as for removals: a `skip` line per item passed over (a move
  // that failed gets its `error` line instead), and an `abort` line for a run without a record.
  const skip = async (item: ManifestItem, reason: string): Promise<void> => {
    result.skipped.push({ findingId: item.findingId, reason });
    await logEvent(home, io, 'skip', { runId, findingId: item.findingId, path: item.originalPath, reason }).catch(() => undefined);
  };
  const manifest = await readManifest(home, runId);
  if (manifest === null) {
    await logEvent(home, io, 'abort', { runId, reason: 'Nothing to restore: the run has no valid record' }).catch(() => undefined);
    return result;
  }
  const { items } = options;
  const listing = heldListing();
  // One deleting process makes every move of this restore; started at the first move.
  let mover: Deleter | null = null;
  try {
    for (const item of chosenItems(manifest, items)) {
      if (item.state !== 'moved') {
        if (item.state === 'purge-incomplete') {
          await skip(item, 'Partly purged; it cannot be restored as a whole');
        } else if (items !== undefined && (item.state === 'purged' || item.state === 'restored')) {
          // Asked for by number (the window ticked it), so say why nothing happened.
          await skip(item, `${item.title}: ${item.state === 'purged' ? 'already deleted for good' : 'already restored'}`);
        }
        continue;
      }
      if (await adoptStored(home, runId, item, listing)) {
        // Where a held entry the record lost is, written now, also when the item then stays.
        await writeManifest(home, manifest, io).catch(() => undefined);
      }
      const checked = await checkBeforeMove(home, runId, item, listing);
      if ('problem' in checked) {
        await skip(item, checked.problem);
        continue;
      }
      // Decided here again, from the run: a protected item moves only when confirmed (FR-011),
      // and only when its record is still what the question showed.
      if (protectedPlaceOf(home, item.originalPath) !== null) {
        const yes = options.confirmed?.find((c) => c.n === item.n);
        if (yes === undefined) {
          await skip(item, askFirstReason(item.originalPath, home));
          continue;
        }
        if (yes.token !== confirmationToken(runId, item)) {
          await skip(item, changedSinceAskedReason(item.originalPath, home));
          continue;
        }
        // A file with a second name would stay reachable from another place after the move
        // (review SHOULD-1). Checked here, and again once it has landed (below).
        const reached = await secondNameProblem(checked.stored, item.originalPath, home);
        if (reached !== null) {
          await skip(item, reached);
          continue;
        }
      }
      const { stored, missing } = checked;
      mover ??= openDeleter();
      // The move refuses again if something appeared at the place since this check, and takes back
      // the folders it made when it does not happen.
      const moved = await moveChecked(home, {
        from: stored,
        to: item.originalPath,
        device: item.device,
        inode: item.inode,
        staging: restoringName(runId, item.n),
        create: missing,
      }, mover);
      if (moved.status === 'refused' || moved.status === 'put-back') {
        // Still in quarantine: nothing moved.
        await skip(item, moved.reason);
        continue;
      }
      if (moved.status === 'stranded') {
        // Not in quarantine and not restored: an `error` line names where it is.
        result.skipped.push({ findingId: item.findingId, reason: moved.reason });
        await logEvent(home, io, 'error', { runId, findingId: item.findingId, path: item.originalPath, reason: moved.reason }).catch(() => undefined);
        continue;
      }
      // In a place macOS protects, no program without Full Disk Access can add a name any more:
      // check again now, since one may have been made after the check above (re-review RR-1).
      const landed = protectedPlaceOf(home, item.originalPath) === null
        ? null
        : await secondNameProblem(item.originalPath, item.originalPath, home);
      if (landed !== null) {
        // Back to its stored entry; when that name is taken, or the fixed staging name is held
        // (another program holding a second name could plant either), to a fresh, unpredictable
        // name in the run's items folder, with a fresh staging name (re-review 2 RR2-1).
        let back = await moveChecked(home, {
          from: item.originalPath,
          to: stored,
          device: item.device,
          inode: item.inode,
          staging: movingName(runId, item.n),
        }, mover);
        let held: string | undefined;
        if (back.status === 'refused' || back.status === 'put-back') {
          held = heldName(randomBytes(8).toString('hex'));
          back = await moveChecked(home, {
            from: item.originalPath,
            to: path.join(runDir(home, runId), 'items', held),
            device: item.device,
            inode: item.inode,
            staging: `${movingName(runId, item.n)}-${randomBytes(8).toString('hex')}`,
          }, mover);
        }
        if (back.status === 'moved') {
          // Back in quarantine, still restorable; the record names the stored entry's new name.
          if (held !== undefined) {
            item.storedName = held;
          }
          await writeManifest(home, manifest, io).catch(() => undefined);
          await skip(item, `${landed}; it went back to Quarantine`);
          continue;
        }
        if (back.status === 'stranded') {
          // It stopped halfway: not at its place. The move's own reason says where; the record stays
          // moved, so restore and purge still look for it at the staging name (RR2-2).
          const halfway = `${landed}. ${back.reason}`;
          item.reason = halfway;
          result.skipped.push({ findingId: item.findingId, reason: halfway });
          await logEvent(home, io, 'error', { runId, findingId: item.findingId, path: item.originalPath, reason: halfway }).catch(() => undefined);
          await writeManifest(home, manifest, io).catch(() => undefined);
          continue;
        }
        // It stays at its place: recorded as restored, and said plainly (an `error` line, and the
        // reason instead of a plain "restored").
        const plain = `${landed}. It is at ${tildify(item.originalPath, home)} now: Mac Cleaner could not move it back to Quarantine (${back.reason})`;
        item.state = 'restored';
        item.restoredAt = new Date().toISOString();
        item.reason = plain;
        result.skipped.push({ findingId: item.findingId, reason: plain });
        await logEvent(home, io, 'error', { runId, findingId: item.findingId, path: item.originalPath, reason: plain }).catch(() => undefined);
        await writeManifest(home, manifest, io).catch(() => undefined);
        continue;
      }
      item.state = 'restored';
      item.restoredAt = new Date().toISOString();
      if (item.reason?.startsWith('Not deleted for good: ') === true) {
        // Back at its place: why a delete did not run no longer applies.
        delete item.reason;
      }
      result.restored.push(item.findingId);
      await logEvent(home, io, 'restore', {
        runId,
        findingId: item.findingId,
        path: item.originalPath,
        bytes: item.bytes,
        ...groupFields(item.group),
      }).catch(() => undefined);
      await writeManifest(home, manifest, io).catch(() => undefined);
    }
  } finally {
    mover?.close();
  }
  return result;
}
