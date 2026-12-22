// The deny-list: places the app never offers to remove, whatever a rule says. Checked on real
// paths (see realPath) and compared without regard to case, which only ever denies more.
import path from 'node:path';

import { APP_DATA_FOLDER, APP_LOG_FOLDER, APP_USER_DATA_FOLDER } from './app-data.ts';
import { isStrictlyInside } from './paths.ts';

/** Never touched, including everything inside. */
const DENIED_TREES_SYSTEM = [
  '/System',
  '/bin',
  '/sbin',
  '/usr',
  '/private/var/db',
  '/private/etc',
  '/Library/Keychains',
  '/Library/Apple', // System Integrity Protection
  '/Library/Updates', // System Integrity Protection; softwareupdate manages it
  '/Volumes', // other disks are out of scope in this version
];

/** Never touched inside the home folder, including everything inside. */
const DENIED_TREES_HOME = [
  'Library/Keychains',
  'Library/Mail',
  'Library/Messages',
  'Library/Mobile Documents', // iCloud Drive: deletions sync to every device
  'Library/CloudStorage', // Dropbox, Google Drive, OneDrive: deletions sync
  'Library/Application Support/com.apple.TCC',
  APP_DATA_FOLDER, // our own quarantine and command line plans
  APP_USER_DATA_FOLDER, // our own settings (Electron's userData)
  APP_LOG_FOLDER, // our own action log
  'Library/Containers/com.apple.mail',
];

/** Folders that may contain candidates but must never be a candidate themselves. */
const DENIED_EXACT_HOME = [
  '',
  'Applications',
  'Desktop',
  'Documents',
  'Downloads',
  'Movies',
  'Music',
  'Pictures',
  'Public',
  'Library',
  'Library/Caches',
  'Library/Application Support',
  'Library/Containers',
  'Library/Group Containers',
  'Library/Logs',
  'Library/Preferences',
  '.Trash',
  '.cache',
];

const DENIED_EXACT_SYSTEM = [
  '/',
  '/Applications',
  '/Library',
  '/Users',
  '/private',
  '/private/var',
  // The System list's roots: what is inside may be listed, the folders themselves never.
  '/Library/Caches',
  '/Library/Logs',
  '/Library/Application Support',
  '/Library/LaunchAgents',
  '/Library/LaunchDaemons',
  '/private/var/log',
];

/** Any path with one of these names in it is denied. */
const DENIED_NAME_SUFFIXES = ['.photoslibrary', '.musiclibrary', '.tvlibrary', '.photolibrary', '.aplibrary'];
const DENIED_NAMES = ['.git', '.ssh', '.gnupg'];

/**
 * Folders synced by a cloud service at the top of the home folder (~/Dropbox, ~/Google Drive,
 * ~/OneDrive - Acme): deletions sync to every device. They and everything inside them are on the
 * deny-list like ~/Library/CloudStorage, where newer versions of the same services keep them. The
 * project walk skips them, and the Large folders view shows them as `synced` without entering them.
 * Matching a name such as ~/Box or ~/Mega that is not synced only denies more.
 */
const SYNCED_NAMES = ['dropbox', 'onedrive', 'google drive', 'box', 'box sync', 'icloud drive', 'pcloud drive', 'nextcloud', 'owncloud', 'mega'];
export const SYNCED_TOP = new RegExp(`^(${SYNCED_NAMES.join('|')})( |-|$)`, 'i');
const lower = (value: string): string => value.toLowerCase();

function sameOrInside(candidate: string, root: string): boolean {
  return lower(candidate) === lower(root) || isStrictlyInside(lower(candidate), lower(root));
}

/** The name of the synced folder at the top of the home folder that `candidate` is or lies in, or null. */
function syncedTopFolder(candidate: string, home: string): string | null {
  if (!isStrictlyInside(lower(candidate), lower(home))) {
    return null;
  }
  const top = candidate.split(path.sep)[path.resolve(home).split(path.sep).length] ?? '';
  return SYNCED_TOP.test(top) ? top : null;
}

/**
 * Returns why `realPath` must not be offered for removal, or null when it is not on the
 * deny-list. The reason follows "it" in messages ("Refused ~/x: it is inside ..."). `realPath`
 * must already be resolved with realPath(); `home` too.
 */
export function deniedReason(realPath: string, home: string): string | null {
  if (!path.isAbsolute(realPath)) {
    return 'is not an absolute path';
  }
  const candidate = path.resolve(realPath);

  for (const exact of DENIED_EXACT_SYSTEM) {
    if (lower(candidate) === lower(exact)) {
      return `is ${exact} itself, which is never removed`;
    }
  }
  for (const exact of DENIED_EXACT_HOME) {
    if (lower(candidate) === lower(path.join(home, exact))) {
      return `is ${exact === '' ? 'the home folder' : `~/${exact}`} itself, which is never removed`;
    }
  }
  // Before the system trees, which hold it (/usr), only for its own message.
  if (sameOrInside(candidate, '/usr/local')) {
    return 'is inside /usr/local, which this version does not clean';
  }
  for (const tree of DENIED_TREES_SYSTEM) {
    if (sameOrInside(candidate, tree)) {
      return `is inside ${tree}, which is protected`;
    }
  }
  for (const tree of DENIED_TREES_HOME) {
    if (sameOrInside(candidate, path.join(home, tree))) {
      return `is inside ~/${tree}, which is protected`;
    }
  }
  const synced = syncedTopFolder(candidate, home);
  if (synced !== null) {
    return `is inside ~/${synced}, which a cloud service syncs`;
  }
  if (sameOrInside(candidate, '/Users') && !sameOrInside(candidate, home) && !sameOrInside(candidate, '/Users/Shared')) {
    return 'is inside another user\'s home folder';
  }

  const parts = candidate.split(path.sep).map(lower);
  for (const name of DENIED_NAMES) {
    if (parts.includes(name)) {
      return `is or is inside a ${name} folder, which is protected`;
    }
  }
  for (const suffix of DENIED_NAME_SUFFIXES) {
    if (parts.some((part) => part.endsWith(suffix))) {
      return `is or is inside a ${suffix} library, which is protected`;
    }
  }
  return null;
}

/**
 * True when anything inside `folder` is protected. Asked with an invented child, because exact
 * entries such as ~/Library protect only the folder itself, not what is inside it.
 */
export function contentsDenied(folder: string, home: string): boolean {
  return deniedReason(path.join(folder, 'x'), home) !== null;
}

/** Protected folders whose size the Large folders view may show (metadata only, never their contents). */
const SIZE_ONLY_NAMES = ['.git'];

/**
 * How the Large folders walk may treat a folder (specs/20261204-165329-large-folders/research.md):
 * - `enter`: an ordinary folder; listed level by level.
 * - `size-only`: a Photos, Music or similar library, or a `.git` folder. Its total size is
 *   measured from metadata (lstat, readdir; never a file opened), but its contents are never shown.
 * - `closed`: every other protected tree (Mail, Messages, Keychains, iCloud Drive, CloudStorage,
 *   the synced folders at the top of the home folder, .ssh, the app's own data, other users):
 *   never entered, size not measured.
 * Anything the deny-list protects that is not explicitly size-only is closed, so a new entry is
 * closed until someone decides otherwise. `realPath` must be resolved with realPath(), `home` too.
 */
export function walkAccess(realPath: string, home: string): 'enter' | 'size-only' | 'closed' {
  if (!contentsDenied(realPath, home)) {
    return 'enter';
  }
  const name = lower(path.basename(realPath));
  const sizeOnly = SIZE_ONLY_NAMES.includes(name) || DENIED_NAME_SUFFIXES.some((suffix) => name.endsWith(suffix));
  // Only when the folder holding it is open: a library inside a closed tree stays closed.
  if (sizeOnly && !contentsDenied(path.dirname(realPath), home)) {
    return 'size-only';
  }
  return 'closed';
}

/** Every protected tree and name, for tests that check each one is classified. */
export const DENY_ENTRIES = {
  systemTrees: DENIED_TREES_SYSTEM,
  homeTrees: DENIED_TREES_HOME,
  names: DENIED_NAMES,
  nameSuffixes: DENIED_NAME_SUFFIXES,
} as const;

/** The most path segments of a protected tree in the home folder; deeper down only names can be protected. */
export const HOME_TREE_DEPTH = Math.max(...DENIED_TREES_HOME.map((tree) => tree.split('/').length));

/** True when a folder of this name may be protected wherever it is (.git, .ssh, a Photos library). */
export function nameMayBeDenied(name: string): boolean {
  const lowered = lower(name);
  return DENIED_NAMES.includes(lowered) || DENIED_NAME_SUFFIXES.some((suffix) => lowered.endsWith(suffix));
}
