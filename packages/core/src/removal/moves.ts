// The two operations that change the disk: a move into or out of the quarantine, and removing an
// entry inside the quarantine. Both check containment themselves, on real paths, whatever their
// callers checked, and both act through the deleting process, which reaches every folder by name
// from the home folder (specs/20261221-121628-checked-moves/, specs/20261220-225901-purge-never-follows-links/).
import { lstat, readdir, stat } from 'node:fs/promises';
import path from 'node:path';

import { deniedReason } from '../deny.ts';
import { isStrictlyInside, tildify } from '../paths.ts';
import { realPathOrNull } from '../realpath.ts';
import { openDeleter } from './delete-protocol.ts';
import type { Deleter, DeleteOutcome, MoveAnswer, MoveRequest } from './delete-protocol.ts';
import { isPlainName } from './delete-walk.ts';
import { isPlainAbsolute, itemStoredPath, quarantineRoot } from './journal.ts';

/**
 * True when `p`'s real parent folder lies inside the quarantine root, and that root is a real folder
 * at its own path (no link on the way, as quarantineEntries requires when it creates a run).
 */
async function inQuarantine(home: string, p: string): Promise<boolean> {
  const root = quarantineRoot(home);
  const parent = await realPathOrNull(path.dirname(p));
  return await realPathOrNull(root) === root && parent !== null && (parent === root || isStrictlyInside(parent, root));
}

/** The staging name of a removal's move (specs/20261221-121628-checked-moves/ FR-003). */
export function movingName(runId: string, n: number): string {
  return `.MacCleaner-moving-${runId}-${n}`;
}

/** The staging name of a restore's move (checked-moves FR-003). */
export function restoringName(runId: string, n: number): string {
  return `.MacCleaner-restoring-${runId}-${n}`;
}

/** The deepest folder both paths' folders share, by name (the staging folder of a move between them). */
function sharedFolder(a: string, b: string): string {
  const one = path.dirname(a).split(path.sep);
  const two = path.dirname(b).split(path.sep);
  let i = 0;
  while (i < one.length && i < two.length && one[i] === two[i]) {
    i += 1;
  }
  return one.slice(0, i).join(path.sep) || path.sep;
}

/**
 * Where a move that did not finish (the app stopped between its two steps) left an item's
 * recorded object, at one of its staging names, or null. Read only.
 */
export async function stagingLeftover(
  home: string,
  runId: string,
  item: { n: number; originalPath: string; device: number; inode: number; storedName?: string | undefined },
): Promise<string | null> {
  const folder = sharedFolder(item.originalPath, itemStoredPath(home, runId, item));
  const names = [movingName(runId, item.n), restoringName(runId, item.n)];
  // The fixed names, then the ones with a suffix (`-back`, or the fresh suffix of a move back).
  const listed = await readdir(folder).catch(() => [] as string[]);
  const candidates = [...names, ...listed.filter((n) => names.some((name) => n.startsWith(`${name}-`)))];
  for (const name of candidates) {
    const p = path.join(folder, name);
    if (await holds(p, item)) {
      return p;
    }
  }
  return null;
}

/**
 * The run's `items` folder, read once per restore or purge call: whether it is a real folder (no
 * link in its place or above it), and its held-form names by device and inode (re-review 4 RR4-1).
 */
export type HeldListing = Map<string, Promise<Map<string, string> | null>>;

/** A fresh listing cache for one restore or purge call. */
export function heldListing(): HeldListing {
  return new Map();
}

const identity = (stats: { dev: number; ino: number }): string => `${stats.dev}:${stats.ino}`;

function heldNamesIn(items: string, listing: HeldListing): Promise<Map<string, string> | null> {
  let names = listing.get(items);
  if (names === undefined) {
    names = (async () => {
      // A link in place of the items folder (or above it) is never followed: nothing is adopted.
      if (await realPathOrNull(items) !== items) {
        return null;
      }
      const byIdentity = new Map<string, string>();
      const listed = await readdir(items).catch(() => [] as string[]);
      for (const name of listed.filter((entry) => HELD.test(entry)).sort()) {
        const stats = await lstat(path.join(items, name)).catch(() => null);
        // Indexed as found; `holds` decides, and refuses a link.
        if (stats !== null && !byIdentity.has(identity(stats))) {
          byIdentity.set(identity(stats), name);
        }
      }
      return byIdentity;
    })();
    listing.set(items, names);
  }
  return names;
}

/**
 * When an item's recorded stored entry is missing or is not the recorded object, finds the object
 * in the run's `items` folder: at `<n>`, or at a `.MacCleaner-held-<16 hex>` name a move back chose
 * when the record could not be written (a full disk, re-review 3 RR3-1). Sets the item's stored
 * name to where it is and returns true; false when the record was right or nothing holds the
 * object. A right record is never switched to another name of the same file. Only names of those
 * two forms are looked at, only by device and inode, never a link, and never through a link in
 * place of the items folder; the folder is read at most once per `listing` (re-review 4 RR4-1).
 */
export async function adoptStored(
  home: string,
  runId: string,
  item: { n: number; device: number; inode: number; storedName?: string | undefined },
  listing: HeldListing = heldListing(),
): Promise<boolean> {
  const recorded = itemStoredPath(home, runId, item);
  const items = path.dirname(itemStoredPath(home, runId, { n: item.n }));
  if (await holds(recorded, item)) {
    return false;
  }
  // Only now the folder is looked at: once per call, and never through a link.
  const held = await heldNamesIn(items, listing);
  if (held === null) {
    return false;
  }
  const found = held.get(identity({ dev: item.device, ino: item.inode }));
  for (const name of [String(item.n), ...(found === undefined ? [] : [found])]) {
    const storedName = name === String(item.n) ? undefined : name;
    // Looked at again here: the listing may be older than this item's move.
    if (await holds(path.join(items, name), item)) {
      if (storedName === undefined) {
        delete item.storedName;
      } else {
        item.storedName = storedName;
      }
      return true;
    }
  }
  return false;
}

const HELD = /^\.MacCleaner-held-[0-9a-f]{16}$/;

/** The reason for an item a move that did not finish left at a staging name. */
export function leftoverReason(home: string, at: string, originalPath: string): string {
  return `A move that did not finish left it at ${tildify(at, home)}; move it back to ${tildify(originalPath, home)} in Finder`;
}

/** One move between an item's place and its quarantine entry (data-model.md, Checked move). */
export interface CheckedMove {
  from: string;
  to: string;
  /** The checked object. */
  device: number;
  inode: number;
  /** The staging name in the deepest folder both ends share (FR-003). */
  staging: string;
  /** How many missing folders above `to` the move may create (restore only). */
  create?: number;
}

/**
 * What became of a move (data-model.md, Move outcome). `refused`: nothing moved. `put-back`: it
 * moved and is back at its place. `stranded`: it is not at its place; `where` is where the item
 * (`other: false`) or another object (`other: true`) is.
 */
export type MoveOutcome =
  | { status: 'moved' }
  | { status: 'refused'; reason: string }
  | { status: 'put-back'; reason: string }
  | { status: 'stranded'; where: string; other: boolean; reason: string };

/** The text for a code of the move's process (contracts/move-protocol.md). */
function codeText(code: string): string {
  switch (code) {
    case 'CHANGED':
      return 'a folder on the way changed during the move (another program may have swapped in a link)';
    case 'EXISTS':
      return 'the destination exists';
    case 'STAGING':
      return 'something stands where the move passes';
    case 'LINK':
      return 'it is a symbolic link';
    case 'NOT_ITEM':
      return 'it is not the item that was checked';
    case 'GONE':
      return 'it is no longer where it was moved to';
    case 'REQUEST':
      return 'the request is not valid';
    default:
      return `the system reported ${code}`;
  }
}

/** Steps from the home folder down to `p`'s folder, or null when one is not a plain name. */
function stepsTo(home: string, p: string): { steps: string[]; name: string } | null {
  const relative = path.relative(home, p).split(path.sep);
  const name = relative.pop();
  return name !== undefined && isPlainName(name) && relative.every(isPlainName) ? { steps: relative, name } : null;
}

/** The checked object at `p` (same device and inode, not a link)? Read only, never throws. */
async function holds(p: string, checked: { device: number; inode: number }): Promise<boolean> {
  const now = await lstat(p).catch(() => null);
  return now !== null && !now.isSymbolicLink() && now.dev === checked.device && now.ino === checked.inode;
}

/** Maps the walk's reply to the caller's outcome. */
function outcomeOf(home: string, move: CheckedMove, staged: string, reply: Exclude<MoveAnswer, { kind: 'no-answer' }>): MoveOutcome {
  switch (reply.kind) {
    case 'moved':
      return { status: 'moved' };
    case 'refused':
      return { status: 'refused', reason: reply.code === 'LINK' ? 'Refused to move a symbolic link' : `Refused to move: ${codeText(reply.code)}` };
    case 'put-back':
      return { status: 'put-back', reason: `Not moved: ${codeText(reply.code)}; it was put back` };
    case 'stranded': {
      if (reply.where === 'shared') {
        // Another object landed where the item belongs and was moved straight out (review SHOULD-2).
        const out = path.join(path.dirname(staged), reply.name);
        return {
          status: 'stranded',
          where: out,
          other: true,
          reason: `Another object took its place during the move (another program may have swapped it); Mac Cleaner moved that object out to ${tildify(out, home)}. It is not your item`,
        };
      }
      const where = reply.where === 'staging' ? staged : reply.where === 'target' ? move.to : move.from;
      const shown = tildify(where, home);
      if (reply.where === 'place') {
        return { status: 'stranded', where, other: true, reason: `Another object now stands at its place (${shown}); it is not your item: remove it in Finder` };
      }
      if (!reply.other) {
        return reply.where === 'target'
          ? { status: 'stranded', where, other: false, reason: `It was moved, but ${codeText(reply.code)}` }
          : { status: 'stranded', where, other: false, reason: `The move stopped halfway (${codeText(reply.code)}): it should be at ${shown}; move it back in Finder` };
      }
      return { status: 'stranded', where, other: true, reason: `Another object stood in its way during the move (another program may have swapped it); that object is at ${shown}` };
    }
  }
}

/**
 * Moves one checked object between its place and its quarantine entry, never by a path that runs
 * through folders not confirmed at that moment (specs/20261221-121628-checked-moves/). One end must
 * lie in the real quarantine root; both must be plain paths strictly inside the home folder. The
 * deleting process walks to both ends by name and moves in two steps through the deepest shared
 * folder. When it gives no answer, the item is looked for at its place, its destination and the
 * staging name (FR-007). Never throws.
 */
export async function moveChecked(home: string, move: CheckedMove, mover?: Deleter): Promise<MoveOutcome> {
  for (const p of [move.from, move.to]) {
    // Plain paths only: the containment check reads `..` by name, the kernel follows links first.
    if (!isPlainAbsolute(p) || !isStrictlyInside(p, home)) {
      return { status: 'refused', reason: `Refused to move: ${p} is not a plain path inside the home folder` };
    }
  }
  if (!await inQuarantine(home, move.from) && !await inQuarantine(home, move.to)) {
    return { status: 'refused', reason: 'Refused to move: neither end is inside the quarantine' };
  }
  const from = stepsTo(home, move.from);
  const to = stepsTo(home, move.to);
  if (from === null || to === null || !isPlainName(move.staging)) {
    return { status: 'refused', reason: 'Refused to move: not a plain path inside the home folder' };
  }
  let shared = 0;
  while (shared < from.steps.length && shared < to.steps.length && from.steps[shared] === to.steps[shared]) {
    shared += 1;
  }
  const staged = path.join(home, ...from.steps.slice(0, shared), move.staging);
  let anchor;
  try {
    anchor = await stat(home);
  } catch (error: unknown) {
    return { status: 'refused', reason: `Refused to move: ${error instanceof Error ? error.message : String(error)}` };
  }
  const request: Omit<MoveRequest, 'id'> = {
    op: 'move',
    home,
    homeDevice: anchor.dev,
    homeInode: anchor.ino,
    from,
    to: { ...to, create: move.create ?? 0 },
    shared,
    staging: move.staging,
    device: move.device,
    inode: move.inode,
  };
  const own = mover ?? openDeleter();
  let answer: MoveAnswer;
  try {
    answer = await own.moveEntry(request);
  } finally {
    if (mover === undefined) {
      own.close();
    }
  }
  if (answer.kind !== 'no-answer') {
    return outcomeOf(home, move, staged, answer);
  }
  // No answer (FR-007): find the checked object, read only, and put it back from the staging name.
  if (await holds(move.from, move)) {
    return { status: 'refused', reason: `The move did not finish (${answer.reason}); it is still in its place` };
  }
  if (await holds(move.to, move)) {
    return { status: 'moved' };
  }
  if (await holds(staged, move)) {
    const back = openDeleter();
    let again: MoveAnswer;
    try {
      again = await back.moveEntry({
        ...request,
        from: { steps: from.steps.slice(0, shared), name: move.staging },
        to: { ...from, create: 0 },
        staging: `${move.staging}-back`,
      });
    } finally {
      back.close();
    }
    if (again.kind === 'moved') {
      return { status: 'put-back', reason: `The move did not finish (${answer.reason}); it was put back` };
    }
    return { status: 'stranded', where: staged, other: false, reason: `The move did not finish (${answer.reason}): it is at ${tildify(staged, home)}; move it back in Finder` };
  }
  return { status: 'stranded', where: move.from, other: false, reason: `The move did not finish (${answer.reason}); it may have moved; it was last seen at ${tildify(move.from, home)}` };
}

/**
 * The delete removed nothing of the entry (the walk said so, or its process could not start): the
 * item is intact and stays restorable (specs/20261221-125240-restore-protected-places/ FR-006).
 */
export class NothingDeleted extends Error {
  override name = 'NothingDeleted';
}

/**
 * Removes an entry for good. Only entries strictly inside the quarantine root qualify, checked
 * on the real path. The deleting process (delete-protocol.ts) walks it without ever following a
 * link, also one another program swaps in during the delete: symbolic links inside are removed as
 * links, and a folder that changed stops the delete (specs/20261220-225901-purge-never-follows-links/).
 * Resolves when the entry is gone, with a note when the delete reported a problem all the same;
 * otherwise throws with the reason what is left stays for.
 */
export async function purgeEntry(home: string, entry: string, deleter?: Deleter): Promise<{ note?: string }> {
  const root = await realPathOrNull(quarantineRoot(home));
  const real = await realPathOrNull(entry);
  if (root === null || real === null) {
    throw new NothingDeleted('Refused to purge: the entry or the quarantine folder does not exist');
  }
  if (real !== path.resolve(entry) || !isStrictlyInside(real, root) || deniedReason(real, home) === null) {
    // Inside the quarantine the deny-list always matches (it protects the quarantine from rules),
    // so a null here means the path is somewhere else.
    throw new NothingDeleted('Refused to purge: not inside the quarantine');
  }
  // The deleting process walks down from the home folder by name, checking every folder on the
  // way, so no path lookup here decides where it deletes; the identities below only have to match.
  const components = path.relative(home, real).split(path.sep);
  if (components.length < 2 || !components.every(isPlainName)) {
    throw new NothingDeleted('Refused to purge: not inside the home folder');
  }
  const [anchor, stored] = await Promise.all([stat(home), lstat(real)]);
  if (stored.isSymbolicLink()) {
    throw new NothingDeleted('Refused to purge a symbolic link');
  }
  const own = deleter ?? openDeleter();
  let outcome: DeleteOutcome;
  try {
    outcome = await own.deleteEntry({
      home,
      homeDevice: anchor.dev,
      homeInode: anchor.ino,
      steps: components.slice(0, -1),
      name: components.at(-1) ?? '',
      device: stored.dev,
      inode: stored.ino,
    });
  } finally {
    if (deleter === undefined) {
      own.close();
    }
  }
  const gone = await lstat(real).then(() => false, (error: unknown) => (error as NodeJS.ErrnoException).code === 'ENOENT');
  if (gone) {
    // Gone, but the delete did not finish as asked (a folder changed, the time limit, the process
    // stopped): the purge records the reason, since that is what an attempt to misuse it looks like.
    return outcome.ok ? {} : { note: outcome.reason };
  }
  if (!outcome.ok && outcome.nothingDeleted === true) {
    throw new NothingDeleted(outcome.reason);
  }
  throw new Error(outcome.ok ? 'Could not delete it completely' : outcome.reason);
}
