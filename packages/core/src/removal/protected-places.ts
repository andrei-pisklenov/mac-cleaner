// The places in the home folder that macOS privacy protection (TCC) keeps from programs without
// the user's consent or Full Disk Access, and the shapes in which restore may put an item back
// there (specs/20261221-125240-restore-protected-places/). A quarantine run's record is a file any
// program running as the user can write, so restore must not become a way for such a program to
// write into these places with Mac Cleaner's Full Disk Access. The list itself is in
// privacy-places.ts, shared with the protected-place warning; the sources are in that spec's
// research.md. The list only makes restore refuse more; a place missing from it is protected by
// the deny-list alone.
import path from 'node:path';

import { PRIVACY_PLACES } from '../privacy-places.ts';
import { APP_REMOVAL_RULE_ID } from './journal.ts';

/** `data`: app and system data; `own`: the user's own protected folders (Files & Folders). */
export interface ProtectedPlace {
  /** Relative to the home folder. */
  folder: string;
  kind: 'data' | 'own';
}

/** Every place of the one list (privacy-places.ts), the warning's marks aside. */
export const PROTECTED_PLACES: readonly ProtectedPlace[] = PRIVACY_PLACES.map(({ folder, kind }) => ({ folder, kind }));

/** Where a rule (or Remove app) takes items from inside a protected data place: directly in `folder`. */
export interface RestoreShape {
  ruleIds: readonly string[];
  /** Relative to the home folder. */
  folder: string;
}

export const RESTORE_SHAPES: readonly RestoreShape[] = [
  { ruleIds: ['app-leftovers/containers', APP_REMOVAL_RULE_ID], folder: 'Library/Containers' },
  { ruleIds: ['backups/ios-old'], folder: 'Library/Application Support/MobileSync/Backup' },
];

/**
 * A name as the home volume compares it: APFS ignores case with Unicode case folding and ignores
 * normalization, so `Documentſ` (long s) and `DesKtop` (Kelvin sign) reach `Documents` and
 * `Desktop`. Upper then lower case folds those (ſ to s, K to k, ß to ss); NFD evens out
 * normalization (review NIT-2).
 */
export function foldName(name: string): string {
  return name.normalize('NFD').toUpperCase().toLowerCase().normalize('NFD');
}

/**
 * The components of `p` below `home`, compared as the volume compares names, so
 * `~/library/containers` reaches `~/Library/Containers`. Null when `p` is not inside `home`.
 */
function componentsBelow(home: string, p: string): string[] | null {
  const relative = path.relative(home, p);
  if (relative === '' || relative.startsWith('..') || path.isAbsolute(relative)) {
    return null;
  }
  return relative.split(path.sep).map(foldName);
}

function startsWith(components: readonly string[], folder: string): boolean {
  const prefix = folder.split('/').map(foldName);
  return prefix.length <= components.length && prefix.every((c, i) => components[i] === c);
}

/** The protected place `p` is or lies in, or null. No place in the list lies inside another. */
export function protectedPlaceOf(home: string, p: string): ProtectedPlace | null {
  const components = componentsBelow(home, p);
  return components === null ? null : PROTECTED_PLACES.find((place) => startsWith(components, place.folder)) ?? null;
}

/**
 * Why an item may not go back to its original place because that place is protected, or null
 * (FR-002, FR-003). `knownRuleIds` are the rules of this copy of Mac Cleaner, custom ones
 * included: in the user's own folders an item of any of them goes back, since many rules take
 * their folder from the tool's settings (a cache or models folder set to a place in Documents).
 */
export function protectedPlaceProblem(
  home: string,
  item: { originalPath: string; ruleId: string },
  knownRuleIds: readonly string[],
): string | null {
  const place = protectedPlaceOf(home, item.originalPath);
  if (place === null) {
    return null;
  }
  const refused = `Its original place is in a folder macOS protects (~/${place.folder}); `
    + 'Mac Cleaner restores there only what one of its rules takes from there';
  if (place.kind === 'own') {
    return knownRuleIds.includes(item.ruleId) ? null : refused;
  }
  const parent = componentsBelow(home, path.dirname(item.originalPath));
  const fits = RESTORE_SHAPES.some((shape) => shape.ruleIds.includes(item.ruleId)
    && parent !== null && parent.length === shape.folder.split('/').length && startsWith(parent, shape.folder));
  return fits ? null : refused;
}

/**
 * Why the `missing` deepest folders of `dir` may not be created, or null (FR-004): none of them
 * may lie in, or be, a protected place.
 */
export function creationProblem(home: string, dir: string, missing: number): string | null {
  let folder = dir;
  for (let i = 0; i < missing; i++) {
    const place = protectedPlaceOf(home, folder);
    if (place !== null) {
      return `The folder it belongs in is gone from a folder macOS protects (~/${place.folder}); Mac Cleaner does not create folders there`;
    }
    folder = path.dirname(folder);
  }
  return null;
}
