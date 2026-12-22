// Mac Cleaner's own data files and folders, and the only way into them
// (specs/20261221-122204-data-files-no-links/). The quarantine, the plans, the action log and the
// settings live in folders any program running as the user can change, while Mac Cleaner may hold
// Full Disk Access. A link planted there in place of a file or a folder must never send a write or
// a read somewhere else, where that program could not reach on its own.
//
// Every operation walks down from the home folder one name at a time. A folder, once checked, is
// named only by what it is: `/.vol/<device>/<inode>/<name>`, which macOS resolves from the folder
// itself, not from a path, so swapping a folder on the path for a link afterwards cannot redirect
// the next step (a path-based rename lost that race in research R1). A name is looked at with
// lstat and a file is opened with O_NOFOLLOW (never through a link at its own name) and O_NONBLOCK
// (never waiting on a named pipe), then checked on the open file: a plain file of the user's with a
// single name. Whole files are written under a new random name and renamed over the old one in the
// same checked folder; the action log is only appended to.
import { randomBytes } from 'node:crypto';
import { closeSync, constants, fstatSync, lstatSync, mkdirSync, openSync, readdirSync, renameSync, rmdirSync, statSync, unlinkSync, writeSync } from 'node:fs';
import type { BigIntStats } from 'node:fs';
import { open } from 'node:fs/promises';
import path from 'node:path';

import { APP_DATA_FOLDER, APP_LOG_FOLDER, APP_USER_DATA_FOLDER } from '../app-data.ts';
import { tildify } from '../paths.ts';

/** The three folders below the home folder that hold Mac Cleaner's own data. */
const DATA_FOLDERS = [APP_DATA_FOLDER, APP_LOG_FOLDER, APP_USER_DATA_FOLDER];

/**
 * For tests only, so each check can be shown to matter; production code never sets them.
 * - uid: the owner the folder checks expect instead of this process's user.
 * - fileUid: the owner the file checks expect instead of this process's user.
 * - afterLook: runs right after a folder on the way was checked, before the next step uses it.
 * - volRoot: replaces `/.vol`, so a test can stand for a disk that cannot be reached by identity.
 * - tempSuffix: replaces the random part of a temporary file's name, so a test can plant something there.
 * - beforeRename: runs right before a whole-file write renames its new file over the old name.
 */
export const dataFileHooks: {
  uid?: number;
  fileUid?: number;
  afterLook?: (folder: string) => void;
  volRoot?: string;
  tempSuffix?: string;
  beforeRename?: () => void;
} = {};

/** A place in the data folders that is a link, or not a plain file or folder of the user's. */
export class DataPlaceRefused extends Error {
  /** The place, written with ~. */
  readonly place: string;

  constructor(place: string, message: string) {
    super(message);
    this.name = 'DataPlaceRefused';
    this.place = place;
  }
}

export function isDataPlaceRefused(error: unknown): error is DataPlaceRefused {
  return error instanceof DataPlaceRefused;
}

/** A path below a data folder, split into the home folder in front of it and the names after it. */
interface Place {
  home: string;
  names: string[];
  /** The index in `names` of the data folder itself: from there on, folders must be the user's. */
  ownFrom: number;
}

/** A folder as the walk checked it, named from here on only by device and inode. */
interface FolderId {
  dev: bigint;
  ino: bigint;
}

function isPlainName(name: string): boolean {
  return name !== '' && name !== '.' && name !== '..' && !name.includes('\0');
}

/** Finds the data folder in `target`; anything else is refused before the disk is touched. */
function locate(target: string): Place {
  let found: { index: number; folder: string } | null = null;
  if (path.isAbsolute(target) && path.resolve(target) === target) {
    for (const folder of DATA_FOLDERS) {
      const marker = `/${folder}`;
      for (let index = target.indexOf(marker); index !== -1; index = target.indexOf(marker, index + 1)) {
        const end = index + marker.length;
        if (end === target.length || target[end] === '/') {
          if (found === null || index < found.index) {
            found = { index, folder };
          }
          break;
        }
      }
    }
  }
  if (found === null) {
    throw new Error(`Not a Mac Cleaner data path: ${target}`);
  }
  const names = target.slice(found.index + 1).split('/');
  if (!names.every(isPlainName)) {
    throw new Error(`Not a Mac Cleaner data path: ${target}`);
  }
  return { home: found.index === 0 ? '/' : target.slice(0, found.index), names, ownFrom: found.folder.split('/').length - 1 };
}

function uid(): bigint {
  return BigInt(dataFileHooks.uid ?? process.getuid?.() ?? -1);
}

function fileUid(): bigint {
  return BigInt(dataFileHooks.fileUid ?? process.getuid?.() ?? -1);
}

function vol(folder: FolderId, name?: string): string {
  const base = `${dataFileHooks.volRoot ?? '/.vol'}/${String(folder.dev)}/${String(folder.ino)}`;
  return name === undefined ? base : `${base}/${name}`;
}

/** The place up to `names[upTo]`, with ~. */
function shown(place: Place, upTo: number): string {
  return tildify(path.join(place.home, ...place.names.slice(0, upTo + 1)), place.home);
}

function refused(place: Place, upTo: number, what: 'file' | 'folder'): DataPlaceRefused {
  const where = shown(place, upTo);
  return new DataPlaceRefused(where, `${where} is a link, or not a plain ${what} of yours. Mac Cleaner never follows `
    + 'links in its own data folders. Move it away in Finder, then try again.');
}

function code(error: unknown): string | undefined {
  return (error as NodeJS.ErrnoException | null)?.code;
}

function missing(place: Place, upTo: number): NodeJS.ErrnoException {
  return Object.assign(new Error(`ENOENT: ${shown(place, upTo)} does not exist`), { code: 'ENOENT' });
}

function lstatOrNull(at: string): BigIntStats | null {
  try {
    return lstatSync(at, { bigint: true });
  } catch (error: unknown) {
    if (code(error) === 'ENOENT') {
      return null;
    }
    throw error;
  }
}

/** The home folder, as the walk's start; refused when this disk cannot name it by identity. */
function homeFolder(place: Place): FolderId {
  const home = statSync(place.home, { bigint: true });
  let same: boolean;
  try {
    const byIdentity = statSync(vol(home), { bigint: true });
    same = home.isDirectory() && byIdentity.dev === home.dev && byIdentity.ino === home.ino;
  } catch {
    same = false;
  }
  if (!same) {
    const where = tildify(place.home, place.home);
    throw new DataPlaceRefused(where, 'Mac Cleaner cannot reach its data folders by their identity on this disk, so it '
      + 'does not write or read them there.');
  }
  return { dev: home.dev, ino: home.ino };
}

/**
 * Walks from the home folder down the first `count` names, each a plain folder (from the data
 * folder on, the user's), creating a missing one (0700) when `create`. Returns the last folder.
 */
function walk(place: Place, count: number, create: boolean): FolderId {
  let current = homeFolder(place);
  for (let index = 0; index < count; index += 1) {
    const at = vol(current, place.names[index]);
    let stats = lstatOrNull(at);
    if (stats === null) {
      if (!create) {
        throw missing(place, index);
      }
      try {
        mkdirSync(at, { mode: 0o700 });
      } catch (error: unknown) {
        if (code(error) !== 'EEXIST') {
          throw error;
        }
      }
      stats = lstatSync(at, { bigint: true });
    }
    if (stats.isSymbolicLink() || !stats.isDirectory() || (index >= place.ownFrom && stats.uid !== uid())) {
      throw refused(place, index, 'folder');
    }
    dataFileHooks.afterLook?.(path.join(place.home, ...place.names.slice(0, index + 1)));
    current = { dev: stats.dev, ino: stats.ino };
  }
  return current;
}

/** The folder that holds the file, and the file's name in it. */
function fileIn(file: string, create: boolean): { place: Place; folder: FolderId; name: string } {
  const place = locate(file);
  const folder = walk(place, place.names.length - 1, create);
  return { place, folder, name: place.names[place.names.length - 1] ?? '' };
}

/** Never through a link at the file's own name, never waiting on a named pipe. */
const NO_FOLLOW = constants.O_NOFOLLOW | constants.O_NONBLOCK;

function isOwnPlainFile(stats: BigIntStats): boolean {
  return stats.isFile() && !stats.isSymbolicLink() && stats.uid === fileUid() && stats.nlink === 1n;
}

/**
 * What an open gives for something that is not a plain file at the file's name: a link (ELOOP), a
 * pipe without a reader (ENXIO), a folder (EISDIR), a socket (EOPNOTSUPP, -102 on macOS, which
 * Node shows as an unknown error), or another special file. Refused with the place, not an error.
 */
const NOT_A_PLAIN_FILE: ReadonlySet<string> = new Set(['ELOOP', 'ENXIO', 'EISDIR', 'EOPNOTSUPP', 'ENOTSUP', 'EFTYPE', 'ENODEV']);

function openError(error: unknown, place: Place): unknown {
  const errno = (error as NodeJS.ErrnoException | null)?.errno;
  return NOT_A_PLAIN_FILE.has(code(error) ?? '') || errno === -102 || errno === -45
    ? refused(place, place.names.length - 1, 'file')
    : error;
}

function checkOpenFile(fd: number, place: Place): void {
  if (!isOwnPlainFile(fstatSync(fd, { bigint: true }))) {
    throw refused(place, place.names.length - 1, 'file');
  }
}

function writeAll(fd: number, text: string): void {
  const data = Buffer.from(text, 'utf8');
  for (let offset = 0; offset < data.length;) {
    offset += writeSync(fd, data, offset, data.length - offset);
  }
}

/**
 * Creates the folder and every missing folder above it inside its data folder, one level at a
 * time, and checks them all. Returns the folder's device (moves into it must stay on that disk).
 */
export function ensureDataFolderSync(folder: string): { dev: number } {
  const place = locate(folder);
  return { dev: Number(walk(place, place.names.length, true).dev) };
}

export function ensureDataFolder(folder: string): Promise<{ dev: number }> {
  return Promise.resolve().then(() => ensureDataFolderSync(folder));
}

/** Creates a new folder (it must not exist yet), after creating and checking the folders above it. */
export async function createDataFolder(folder: string): Promise<void> {
  await Promise.resolve();
  const { place, folder: parent, name } = fileIn(folder, true);
  const at = vol(parent, name);
  mkdirSync(at, { mode: 0o700 });
  const stats = lstatSync(at, { bigint: true });
  if (stats.isSymbolicLink() || !stats.isDirectory() || stats.uid !== uid()) {
    throw refused(place, place.names.length - 1, 'folder');
  }
}

/**
 * Replaces a data file as a whole: a new file under a random name, created only if nothing has
 * that name, then renamed over the old name in the same checked folder. A crash or a full disk
 * leaves the old file or the new one; a failed write takes its new file back.
 */
export async function writeDataFile(file: string, text: string): Promise<void> {
  await Promise.resolve();
  const { place, folder, name } = fileIn(file, true);
  const old = lstatOrNull(vol(folder, name));
  if (old !== null && !isOwnPlainFile(old)) {
    throw refused(place, place.names.length - 1, 'file');
  }
  const temp = vol(folder, `${name}.${dataFileHooks.tempSuffix ?? randomBytes(8).toString('hex')}.tmp`);
  const fd = openSync(temp, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | NO_FOLLOW, 0o600);
  try {
    try {
      writeAll(fd, text);
    } finally {
      closeSync(fd);
    }
    dataFileHooks.beforeRename?.();
    renameSync(temp, vol(folder, name));
  } catch (error: unknown) {
    try {
      unlinkSync(temp);
    } catch {
      // Renamed already, or never written: nothing of this write is left behind.
    }
    throw error;
  }
}

/** Appends to a data file (created only as a new file), after checking the open file. */
export async function appendDataFile(file: string, text: string): Promise<void> {
  await Promise.resolve();
  const { place, folder, name } = fileIn(file, true);
  const at = vol(folder, name);
  const append = constants.O_WRONLY | constants.O_APPEND | NO_FOLLOW;
  let fd: number;
  try {
    fd = openSync(at, append);
  } catch (error: unknown) {
    if (code(error) !== 'ENOENT') {
      throw openError(error, place);
    }
    try {
      fd = openSync(at, append | constants.O_CREAT | constants.O_EXCL, 0o600);
    } catch (again: unknown) {
      if (code(again) !== 'EEXIST') {
        throw openError(again, place);
      }
      try {
        fd = openSync(at, append);
      } catch (third: unknown) {
        throw openError(third, place);
      }
    }
  }
  try {
    checkOpenFile(fd, place);
    writeAll(fd, text);
  } finally {
    closeSync(fd);
  }
}

/**
 * Creates a new data file with `text`; false when something already has its name (a link
 * included). The folders above are created only with `makeFolders`; otherwise a missing one is
 * an ENOENT error.
 */
export async function createDataFile(
  file: string,
  text: string,
  options: { makeFolders?: boolean } = {},
): Promise<boolean> {
  await Promise.resolve();
  const { place, folder, name } = fileIn(file, options.makeFolders === true);
  const at = vol(folder, name);
  let fd: number;
  try {
    fd = openSync(at, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | NO_FOLLOW, 0o600);
  } catch (error: unknown) {
    if (code(error) === 'EEXIST') {
      return false;
    }
    throw openError(error, place);
  }
  try {
    try {
      writeAll(fd, text);
    } finally {
      closeSync(fd);
    }
  } catch (error: unknown) {
    // Created but not written (a full disk): take it back, so nobody reads half of it.
    try {
      unlinkSync(at);
    } catch {
      // Gone already.
    }
    throw error;
  }
  return true;
}

/** The text of a data file; null when it or a folder on the way does not exist. */
export async function readDataFile(file: string): Promise<string | null> {
  let place: Place;
  let at: string;
  try {
    const found = fileIn(file, false);
    place = found.place;
    at = vol(found.folder, found.name);
  } catch (error: unknown) {
    if (code(error) === 'ENOENT') {
      return null;
    }
    throw error;
  }
  let handle;
  try {
    handle = await open(at, constants.O_RDONLY | NO_FOLLOW);
  } catch (error: unknown) {
    if (code(error) === 'ENOENT') {
      return null;
    }
    throw openError(error, place);
  }
  try {
    if (!isOwnPlainFile(await handle.stat({ bigint: true }))) {
      throw refused(place, place.names.length - 1, 'file');
    }
    return await handle.readFile('utf8');
  } finally {
    await handle.close();
  }
}

/** Removes a data file's name (a link as a link, never followed); false when it was not there. */
export async function removeDataFile(file: string): Promise<boolean> {
  await Promise.resolve();
  let at: string;
  try {
    const found = fileIn(file, false);
    at = vol(found.folder, found.name);
  } catch (error: unknown) {
    if (code(error) === 'ENOENT') {
      return false;
    }
    throw error;
  }
  try {
    unlinkSync(at);
    return true;
  } catch (error: unknown) {
    if (code(error) === 'ENOENT') {
      return false;
    }
    throw error;
  }
}

/** Removes an empty data folder (never a link: rmdir refuses one). */
export async function removeDataFolder(folder: string): Promise<void> {
  await Promise.resolve();
  const found = fileIn(folder, false);
  rmdirSync(vol(found.folder, found.name));
}

/** The names in a data folder; null when it or a folder on the way does not exist. */
export async function listDataFolder(folder: string): Promise<string[] | null> {
  await Promise.resolve();
  let id: FolderId;
  try {
    const place = locate(folder);
    id = walk(place, place.names.length, false);
  } catch (error: unknown) {
    if (code(error) === 'ENOENT') {
      return null;
    }
    throw error;
  }
  return readdirSync(vol(id));
}
