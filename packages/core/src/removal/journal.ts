// The quarantine journal: where removed items go, and the manifest that records each of them.
// This module and its siblings are the only code allowed to move or delete files
// (see specs/20261127-160314-guarded-removal/ and the ESLint rules).
import { lstat } from 'node:fs/promises';
import path from 'node:path';

import { ACTION_LOG_FILE, QUARANTINE_FOLDER } from '../app-data.ts';
import { deniedReason } from '../deny.ts';
import { isStrictlyInside } from '../paths.ts';
import type { ListName } from '../rules/types.ts';
import { appendDataFile, listDataFolder, readDataFile, writeDataFile } from './data-files.ts';

export function quarantineRoot(home: string): string {
  return path.join(home, QUARANTINE_FOLDER);
}

export function actionLogFile(home: string): string {
  return path.join(home, ACTION_LOG_FILE);
}

export type RemovalMode = 'quarantine' | 'permanent';

/** The rule ID recorded for an app's data folders, which removing a whole app quarantines. */
export const APP_REMOVAL_RULE_ID = 'apps/remove-app';

/**
 * True for the IDs older restores gave what stood at an item's original place when they moved it
 * aside (`<findingId>#replaced-<n>`): nobody chose to remove those items. Restore no longer makes
 * them (specs/20261219-235718-restore-safety/).
 */
export function isReplacedFindingId(findingId: string): boolean {
  return findingId.includes('#replaced-');
}

/**
 * Why a quarantined item was deleted for good (specs/20261128-130511-cleanup-statistics/):
 * - retention: its retention period was over (the app at start, or `quarantine purge --expired`);
 * - chosen: the user chose "Delete for good" for it in Quarantine;
 * - permanent: it was removed in permanent mode, deleted right after the move.
 */
export type PurgeReason = 'retention' | 'chosen' | 'permanent';

/** Findings that belong together (a project's node_modules folders), as the scan grouped them. */
export interface ItemGroup {
  id: string;
  title: string;
  /** The group's folder, with ~. */
  displayPath: string;
}

export type ItemState = 'pending' | 'moved' | 'restored' | 'purged' | 'purge-incomplete' | 'failed';

export interface ManifestItem {
  /** Position in the run; also the stored entry's name under items/. */
  n: number;
  findingId: string;
  ruleId: string;
  ruleVersion: number;
  list: ListName;
  title: string;
  originalPath: string;
  kind: 'folder' | 'file';
  bytes: number;
  device: number;
  inode: number;
  state: ItemState;
  /**
   * removal: moved by the user's request. replaced-on-restore: what stood at the path when an
   * older version restored the item; only read now, restored only when named by itself.
   */
  origin: 'removal' | 'replaced-on-restore';
  movedAt?: string;
  restoredAt?: string;
  purgedAt?: string;
  /** Why it was purged; may be absent (the statistics then count the purge as "unknown"). */
  purgedBy?: PurgeReason;
  reason?: string;
  /** Lets the app show a project's folders as one entry; absent for items without a group. */
  group?: ItemGroup;
  /**
   * The stored entry's name in the run's `items` folder when it is not `n`: a fresh name a move
   * back from a protected place used because `items/<n>` was taken
   * (specs/20261221-125240-restore-protected-places/, re-review 2 RR2-1).
   */
  storedName?: string;
}

export interface Manifest {
  version: 1;
  runId: string;
  createdAt: string;
  /** After this date, Safe items are purged automatically; Review items wait for the user. */
  purgeAfter: string;
  mode: RemovalMode;
  items: ManifestItem[];
}

function isItemGroup(value: unknown): value is ItemGroup {
  const g = value as Partial<ItemGroup> | null;
  return typeof g === 'object' && g !== null
    && typeof g.id === 'string' && typeof g.title === 'string' && typeof g.displayPath === 'string';
}

const ITEM_STATES: ReadonlySet<string> = new Set<ItemState>(['pending', 'moved', 'restored', 'purged', 'purge-incomplete', 'failed']);
const REMOVAL_MODES: ReadonlySet<string> = new Set<RemovalMode>(['quarantine', 'permanent']);

function isDate(value: unknown): value is string {
  return typeof value === 'string' && !Number.isNaN(Date.parse(value));
}

/**
 * An absolute path already in its plain form: no `.` or `..` segment, no double or trailing slash.
 * The journal only ever writes real paths, so anything else was edited by hand. It matters because
 * the deny-list and the containment checks read `<home>/a/../b` as `<home>/b`, while the kernel
 * follows `a` first when it is a link and may end up somewhere else entirely.
 */
export function isPlainAbsolute(p: string): boolean {
  return path.isAbsolute(p) && path.resolve(p) === p;
}

/**
 * Every field the journal acts on has the right type. A manifest is a file in the user's home
 * folder, so it is checked like any other input: an invalid purge date would otherwise read as
 * "expired" and purge at once.
 */
function isManifestItem(value: unknown): value is ManifestItem {
  const item = value as Partial<ManifestItem> | null;
  return typeof item === 'object' && item !== null
    && Number.isInteger(item.n) && (item.n ?? 0) >= 1
    && typeof item.findingId === 'string' && typeof item.ruleId === 'string' && typeof item.title === 'string'
    && Number.isInteger(item.ruleVersion)
    && (item.list === 'safe' || item.list === 'review')
    && typeof item.originalPath === 'string' && isPlainAbsolute(item.originalPath)
    && (item.kind === 'folder' || item.kind === 'file')
    && Number.isFinite(item.bytes) && Number.isInteger(item.device) && Number.isInteger(item.inode)
    && typeof item.state === 'string' && ITEM_STATES.has(item.state)
    && (item.origin === 'removal' || item.origin === 'replaced-on-restore')
    && (item.storedName === undefined || (typeof item.storedName === 'string' && HELD_NAME.test(item.storedName)));
}

/** A stored name other than the number: only the form a move back gives it, never a path. */
const HELD_NAME = /^\.MacCleaner-held-[0-9a-f]{16}$/;

/** A fresh stored name for an item whose number's name is taken (RR2-1). */
export function heldName(random: string): string {
  return `.MacCleaner-held-${random}`;
}

/** How many days quarantine keeps items when the caller does not say (the app's default setting, the command line). */
export const DEFAULT_RETENTION_DAYS = 30;

const RUN_ID = /^[A-Za-z0-9][A-Za-z0-9-]{0,80}$/;

/** True for a run ID as newRunId makes it: safe as a folder name below the quarantine root. */
export function isRunId(runId: string): boolean {
  return RUN_ID.test(runId);
}

export function newRunId(now: Date): string {
  const stamp = now.toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z').replace('T', '-');
  return `${stamp}-${Math.random().toString(36).slice(2, 8)}`;
}

export function runDir(home: string, runId: string): string {
  if (!isRunId(runId)) {
    throw new Error(`Invalid quarantine run ID: ${runId}`);
  }
  return path.join(quarantineRoot(home), runId);
}

/** The run's manifest, which writeManifest writes and readManifest checks. */
export function manifestFile(home: string, runId: string): string {
  return path.join(runDir(home, runId), 'manifest.json');
}

export function storedPath(home: string, runId: string, n: number): string {
  return path.join(runDir(home, runId), 'items', String(n));
}

/** Where an item's stored entry is: `items/<n>`, or `items/<storedName>` after a move back used a fresh name. */
export function itemStoredPath(
  home: string,
  runId: string,
  item: { n: number; storedName?: string | undefined },
): string {
  return item.storedName === undefined ? storedPath(home, runId, item.n) : path.join(runDir(home, runId), 'items', item.storedName);
}

/** File writes the journal needs. Replaced in tests to simulate a full disk. */
export interface JournalIo {
  writeFileAtomic: (file: string, data: string) => Promise<void>;
  appendLine: (file: string, line: string) => Promise<void>;
}

/**
 * The real writes, through data-files.ts: the folder is reached by identity and a link in it is
 * never followed (specs/20261221-122204-data-files-no-links/). The manifest is written under a new
 * random name and renamed over the old one; the log is only appended to.
 */
export const realIo: JournalIo = {
  writeFileAtomic: (file, data) => writeDataFile(file, data),
  appendLine: (file, line) => appendDataFile(file, `${line}\n`),
};

export async function writeManifest(home: string, manifest: Manifest, io: JournalIo): Promise<void> {
  await io.writeFileAtomic(manifestFile(home, manifest.runId), JSON.stringify(manifest, null, 2));
}

/**
 * Reads a manifest and checks everything in it before trusting it: plain run ID, numbered
 * items, original paths absolute and plain, inside the home folder and not on the deny-list.
 * Returns null for anything that does not pass.
 */
export async function readManifest(home: string, runId: string): Promise<Manifest | null> {
  if (!isRunId(runId)) {
    return null;
  }
  let parsed: unknown;
  try {
    // A link at the manifest or in place of a folder on the way is refused: the run is unrecorded.
    const text = await readDataFile(manifestFile(home, runId));
    if (text === null) {
      return null;
    }
    parsed = JSON.parse(text);
  } catch {
    return null;
  }
  if (typeof parsed !== 'object' || parsed === null) {
    return null;
  }
  const m = parsed as Partial<Manifest>;
  if (m.version !== 1 || m.runId !== runId || !Array.isArray(m.items) || !isDate(m.purgeAfter) || !isDate(m.createdAt)
    || typeof m.mode !== 'string' || !REMOVAL_MODES.has(m.mode)) {
    return null;
  }
  const seen = new Set<number>();
  for (const item of m.items as unknown[]) {
    if (!isManifestItem(item) || seen.has(item.n)
      || !isStrictlyInside(item.originalPath, home) || deniedReason(item.originalPath, home) !== null) {
      return null;
    }
    seen.add(item.n);
    if (item.group !== undefined && !isItemGroup(item.group)) {
      delete item.group; // Only shown, never trusted: a damaged group is dropped, the item stays.
    }
  }
  const manifest = m as Manifest;
  // A move may have happened without its journal update (for example on a full disk): a stored
  // entry that is the recorded object (same device and inode) counts as moved.
  for (const item of manifest.items) {
    if (item.state === 'pending' || item.state === 'failed') {
      const stored = await lstat(itemStoredPath(home, runId, item)).catch(() => null);
      if (stored !== null && !stored.isSymbolicLink() && stored.dev === item.device && stored.ino === item.inode) {
        item.state = 'moved';
      }
    }
  }
  return manifest;
}

export interface RunListing {
  manifests: Manifest[];
  /** Folders in the quarantine without a valid manifest: shown, never purged automatically. */
  unrecorded: string[];
}

export async function listRuns(home: string): Promise<RunListing> {
  const result: RunListing = { manifests: [], unrecorded: [] };
  let names: string[] | null;
  try {
    // A linked quarantine folder (or a folder above it) lists no run.
    names = await listDataFolder(quarantineRoot(home));
  } catch {
    return result;
  }
  if (names === null) {
    return result;
  }
  for (const name of names.sort()) {
    if (name.startsWith('.')) {
      continue;
    }
    const manifest = await readManifest(home, name);
    if (manifest === null) {
      result.unrecorded.push(name);
    } else {
      result.manifests.push(manifest);
    }
  }
  return result;
}
