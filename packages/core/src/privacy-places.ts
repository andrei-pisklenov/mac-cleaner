// Places in the home folder that macOS privacy protection guards: a program without Full Disk
// Access (or, for an app's container, without the user's consent) cannot read them there. Mac
// Cleaner's quarantine is not such a place, so an item moved there from one of these becomes
// readable by any program running as the user; the window says so (spec
// specs/20261221-121023-protected-place-warning/). The list is closed: every entry has an Apple
// source or a recorded test; places a program without Full Disk Access can read are not on it.
// privacyProtectedPlace uses it only to show a warning; restore's refusals (removal/protected-places.ts)
// read the whole list.
import path from 'node:path';

import { isStrictlyInside } from './paths.ts';

/**
 * One place macOS privacy protection guards, relative to the home folder. `kind`: app and system
 * data, or the user's own protected folders (Files & Folders). `warning`: the place is on the
 * warning's closed list (every entry with an Apple source or a recorded test); `itself`: the folder
 * itself counts too, not only what lies inside it. Restore uses every place, the warning only the
 * marked ones (specs/20261221-125240-restore-protected-places/ FR-016).
 */
export interface PrivacyPlace {
  folder: string;
  kind: 'data' | 'own';
  warning?: { itself: boolean };
}

/** The one list of protected places (restore's sources: specs/20261221-125240-restore-protected-places/research.md). */
export const PRIVACY_PLACES: readonly PrivacyPlace[] = [
  // App containers, macOS 14 and later: another developer's app needs the user's consent (WWDC23
  // "What's new in privacy"; Apple Developer, "Protecting local app data using containers on macOS").
  { folder: 'Library/Containers', kind: 'data', warning: { itself: false } },
  // App group containers, macOS 15 and later (the same Apple page; WWDC24 "What's new in privacy").
  { folder: 'Library/Group Containers', kind: 'data', warning: { itself: false } },
  // iPhone and iPad backups: "Operation not permitted" without Full Disk Access (tested on macOS
  // 27.3; the backups rule needs Full Disk Access to list them, rules-evidence.md section 27).
  { folder: 'Library/Application Support/MobileSync', kind: 'data', warning: { itself: true } },
  // Not on the warning's list; restore refuses to write there unless a rule's shape allows it.
  ...[
    'Library/Daemon Containers',
    'Library/Mail',
    'Library/Messages',
    'Library/Safari',
    'Library/Cookies',
    'Library/Calendars',
    'Library/Reminders',
    'Library/HomeKit',
    'Library/IdentityServices',
    'Library/Suggestions',
    'Library/PersonalizationPortrait',
    'Library/Biome',
    'Library/Accounts',
    'Library/Sharing',
    'Library/Metadata/CoreSpotlight',
    'Library/Mobile Documents',
    'Library/CloudStorage',
    'Library/Application Support/AddressBook',
    'Library/Application Support/CallHistoryDB',
    'Library/Application Support/CallHistoryTransactions',
    'Library/Application Support/com.apple.TCC',
    'Library/Application Support/Knowledge',
    'Library/Application Support/FaceTime',
    'Library/Application Support/com.apple.sharedfilelist',
    '.Trash',
  ].map((folder) => ({ folder, kind: 'data' as const })),
  ...['Desktop', 'Documents', 'Downloads'].map((folder) => ({ folder, kind: 'own' as const })),
];

const lower = (value: string): string => value.toLowerCase();

/**
 * The protected place `realPath` lies in, with `~` (for example `~/Library/Containers`), or null.
 * Compared without regard to letter case, as the volume does; matching more only warns more.
 */
export function privacyProtectedPlace(realPath: string, home: string): string | null {
  if (!path.isAbsolute(realPath) || !path.isAbsolute(home)) {
    return null;
  }
  const candidate = lower(path.resolve(realPath));
  for (const place of PRIVACY_PLACES) {
    if (place.warning === undefined) {
      continue;
    }
    const root = lower(path.join(path.resolve(home), place.folder));
    if (isStrictlyInside(candidate, root) || (place.warning.itself && candidate === root)) {
      return `~/${place.folder}`;
    }
  }
  return null;
}
