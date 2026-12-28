// The app inventory: each installed app with the data it keeps in the home folder, and how sure each
// match is. Only reads; removing an app is in removal/apps.ts (specs/20261127-152045-app-inventory/).
import path from 'node:path';

import { deniedReason } from '../deny.ts';
import { DOCKER_DESKTOP_FOLDER, DOCKER_DESKTOP_HOLDS } from '../docker-desktop.ts';
import { formatNumber } from '../format.ts';
import { createLimiter } from '../limit.ts';
import { measure } from '../measure/measure.ts';
import { isStrictlyInside, tildify } from '../paths.ts';
import { privacyProtectedPlace } from '../privacy-places.ts';
import { access, lstat, readdir, readFile } from '../reads.ts';
import { realPathOrNull } from '../realpath.ts';
import { installedJetBrainsVersions } from '../rules/shared/jetbrains.ts';
import type { ScanContext } from '../rules/types.ts';
import { appId } from './app-id.ts';
import { isBundleId, isReverseDnsBundleId } from './bundle-id.ts';
import { defaultAppFolders, findApps } from './folders.ts';
import { caskIndex, CASKROOMS } from './homebrew.ts';
import type { CaskIndex } from './homebrew.ts';

/** A time from a measurement as an ISO date, or null when it is unknown (0). */
function isoOrNull(ms: number): string | null {
  return ms > 0 ? new Date(ms).toISOString() : null;
}

/**
 * How a folder or file was matched to an app.
 * app: the app itself. bundle-id: named after the app's exact bundle ID. known: a data folder this
 * app is known to use (see KNOWN_DATA). jetbrains: from the IDE's own product-info.json.
 * name: a guess, never removed with the app: only the app's name matches, or a place named after a
 * bundle ID that cannot be trusted for it (not in reverse-DNS form, or another case on disk).
 */
export type MatchKind = 'app' | 'bundle-id' | 'known' | 'jetbrains' | 'name';

export interface AppPart {
  path: string;
  displayPath: string;
  label: string;
  match: MatchKind;
  /** Strong matches belong to the app for sure; name matches are only shown. */
  strong: boolean;
  bytes: number;
  newestChange: string | null;
  /** When the folder (or the app) itself was created, ISO date; null when unknown. */
  created: string | null;
  /**
   * Set when another app uses the same folder (two JetBrains builds with one dataDirectoryName,
   * such as a rollback copy the Toolbox keeps), or when that could not be ruled out. Such a part
   * is not strong: it is not counted for the app and never removed with it.
   */
  sharedWith?: string;
  /**
   * The folder lies in a place macOS privacy protection guards (privacy-places.ts), such as the
   * app's sandbox container: in quarantine, other programs could read it. Only for a warning.
   */
  privacyProtected?: true;
  /**
   * What the folder holds that may exist nowhere else (Docker's volumes). Remove app leaves such a
   * folder unticked and says this while it is ticked.
   */
  holds?: string;
}

/**
 * Whether another JetBrains build than `appPath` uses this cache folder name, as the JetBrains
 * rules find them (folders, the Toolbox, Spotlight). A note for the window, or null when it is the
 * only one. Unknown counts as shared.
 */
async function jetbrainsSharing(ctx: ScanContext, appPath: string, dir: string): Promise<string | null> {
  const installed = await installedJetBrainsVersions(ctx).catch(() => null);
  if (installed === null) {
    return 'Other JetBrains builds could not be listed, so it stays with them';
  }
  const own = (await realPathOrNull(appPath)) ?? appPath;
  // A copy in the Trash is not installed (as for other copies of an app in removal/apps.ts).
  const trash = path.join(ctx.home, '.Trash');
  const others: string[] = [];
  for (const build of installed.versions.get(dir) ?? []) {
    const real = (await realPathOrNull(build.app)) ?? build.app;
    if (real !== own && !isStrictlyInside(real, trash)) {
      others.push(tildify(real, ctx.home));
    }
  }
  if (others.length > 0) {
    const who = others.length === 1 ? 'Another JetBrains build uses it' : `${formatNumber(others.length)} other JetBrains builds use it`;
    return `${who}: ${others.join(', ')}`;
  }
  return installed.complete ? null : 'Spotlight could not confirm that no other JetBrains build uses it';
}

export interface AppEntry {
  /** Stable ID: "app:" plus the bundle ID, or the ~ path when there is none (never the absolute path). */
  id: string;
  name: string;
  bundleId: string | null;
  version: string | null;
  path: string;
  displayPath: string;
  origin: 'app-store' | 'homebrew' | 'macos' | 'other';
  homebrewCask: string | null;
  /** From Spotlight. Null means Spotlight has no date, which does not mean "unused". */
  lastUsed: string | null;
  useCount: number | null;
  /** Null when running apps could not be checked, or the app has no valid bundle ID to check by. */
  running: boolean | null;
  /** App extensions (Safari, Finder, Share...) work without opening the app. */
  hasExtensions: boolean;
  /** Ships with macOS and cannot be removed. */
  partOfMacOS: boolean;
  appBytes: number;
  /** Strong data matches only. */
  dataBytes: number;
  /** Name-only matches, not counted in the total. */
  possibleBytes: number;
  totalBytes: number;
  /** Newest change in the app's data (strong matches), ISO date. */
  dataNewestChange: string | null;
  parts: AppPart[];
}

/**
 * Data folders some apps keep under a name that is not their bundle ID or app name. Each was
 * checked against the vendor's docs or the app's own settings where possible.
 */
const KNOWN_DATA: Record<string, readonly { path: string; label: string }[]> = {
  'ai.elementlabs.lmstudio': [{ path: '.lmstudio', label: 'Models, chats and settings' }],
  'com.electron.ollama': [{ path: '.ollama', label: 'Models, keys and history' }],
  'com.microsoft.VSCode': [
    { path: 'Library/Application Support/Code', label: 'Settings, extensions data and caches' },
    { path: '.vscode', label: 'Extensions' },
  ],
  'com.todesktop.230313mzl4w4u92': [{ path: '.cursor', label: 'Extensions and settings' }],
  'com.docker.docker': [{ path: 'Library/Application Support/Docker Desktop', label: 'Docker Desktop data' }],
};

/** Folders that hold data which may exist nowhere else: a label that says so, and what they hold. */
const HOLDS_DATA: Readonly<Record<string, { label: string; holds: string }>> = {
  [DOCKER_DESKTOP_FOLDER]: { label: 'Disk with images, containers and volumes', holds: DOCKER_DESKTOP_HOLDS },
};

/** Places named after the bundle ID, with a label for each. */
function bundleIdPlaces(id: string): { path: string; label: string }[] {
  return [
    { path: `Library/Application Support/${id}`, label: 'App data' },
    { path: `Library/Containers/${id}`, label: 'Sandbox container' },
    { path: `Library/Caches/${id}`, label: 'Cache' },
    { path: `Library/Caches/${id}.ShipIt`, label: 'Update downloads' },
    { path: `Library/HTTPStorages/${id}`, label: 'Web storage' },
    { path: `Library/HTTPStorages/${id}.binarycookies`, label: 'Cookies' },
    { path: `Library/WebKit/${id}`, label: 'Web data' },
    { path: `Library/Logs/${id}`, label: 'Logs' },
    { path: `Library/Preferences/${id}.plist`, label: 'Preferences' },
    { path: `Library/Saved Application State/${id}.savedState`, label: 'Saved window state' },
    { path: `Library/Application Scripts/${id}`, label: 'App scripts' },
  ];
}

/** Places named after the app; only a guess, so never selected for removal. */
function namePlaces(name: string): { path: string; label: string }[] {
  return [
    { path: `Library/Application Support/${name}`, label: 'App data (by name)' },
    { path: `Library/Caches/${name}`, label: 'Cache (by name)' },
    { path: `Library/Logs/${name}`, label: 'Logs (by name)' },
  ];
}

/** A single folder or file name: no separator, not "." or "..". */
function isPlainName(name: string): boolean {
  return name !== '' && name !== '.' && name !== '..' && !name.includes('/') && !name.includes('\0');
}

/** A relative path that only goes down: no empty, "." or ".." segment. */
function isRelativeDown(relative: string): boolean {
  return !path.isAbsolute(relative) && relative.split('/').every(isPlainName);
}

async function exists(p: string): Promise<boolean> {
  try {
    await access(p);
    return true;
  } catch {
    return false;
  }
}

/** Parses `mdls -raw -name kMDItemLastUsedDate -name kMDItemUseCount` output. */
export function parseSpotlight(output: string): { lastUsed: string | null; useCount: number | null } {
  const [dateText = '', countText = ''] = output.split('\0');
  const date = dateText === '(null)' || dateText.trim() === '' ? null : new Date(dateText.replace(' +0000', 'Z').replace(' ', 'T'));
  const count = Number(countText);
  return {
    lastUsed: date !== null && !Number.isNaN(date.getTime()) ? date.toISOString() : null,
    useCount: countText === '(null)' || countText.trim() === '' || Number.isNaN(count) ? null : count,
  };
}

async function readPlist(ctx: ScanContext, file: string): Promise<Record<string, unknown> | null> {
  const out = await ctx.system.runTool(['/usr/bin/plutil'], ['-convert', 'json', '-o', '-', file], 5_000);
  if (out?.exitCode !== 0) {
    return null;
  }
  try {
    return JSON.parse(out.stdout) as Record<string, unknown>;
  } catch {
    return null;
  }
}

/**
 * Decides whether a place may be counted as the app's data: real (not a link), resolved inside
 * the home folder, not on the deny-list, and owned by the user.
 */
async function acceptPart(ctx: ScanContext, candidate: string): Promise<string | null> {
  const stats = await lstat(candidate).catch(() => null);
  if (stats === null || stats.isSymbolicLink() || stats.uid !== ctx.uid) {
    return null;
  }
  const real = await realPathOrNull(candidate);
  if (real === null || !isStrictlyInside(real, ctx.home) || deniedReason(real, ctx.home) !== null) {
    return null;
  }
  return real;
}

/** Homebrew casks and running apps, asked once per inventory. */
interface InventoryFacts {
  running: ReadonlySet<string> | null;
  /** Homebrew's casks: the cask that installed each bundle, and every bundle of each cask. */
  casks: CaskIndex;
}

export async function inventoryFacts(
  ctx: ScanContext,
  caskroomRoots: readonly string[] = CASKROOMS,
): Promise<InventoryFacts> {
  const [running, casks] = await Promise.all([ctx.system.runningBundleIds(), caskIndex(caskroomRoots)]);
  return { running, casks };
}

/** One app with everything it keeps in the home folder. Only reads. */
export async function inventoryApp(ctx: ScanContext, appPath: string, facts: InventoryFacts): Promise<AppEntry> {
  const { running, casks } = facts;
  const info = await readPlist(ctx, path.join(appPath, 'Contents', 'Info.plist'));
  // The app's own Info.plist decides its bundle ID, so it is untrusted: it becomes part of paths.
  const rawId = info?.['CFBundleIdentifier'];
  const bundleId = typeof rawId === 'string' && isBundleId(rawId) ? rawId : null;
  const name = path.basename(appPath, '.app');
  const version = typeof info?.['CFBundleShortVersionString'] === 'string' ? info['CFBundleShortVersionString'] : null;
  const fromAppStore = await exists(path.join(appPath, 'Contents', '_MASReceipt', 'receipt'));
  const partOfMacOS = bundleId?.startsWith('com.apple.') === true && !fromAppStore;
  const cask = casks.owners.get(appPath) ?? null;
  const plugins = await readdir(path.join(appPath, 'Contents', 'PlugIns')).catch(() => [] as string[]);

  const spotlight = await ctx.system.runTool(
    ['/usr/bin/mdls'],
    ['-raw', '-name', 'kMDItemLastUsedDate', '-name', 'kMDItemUseCount', appPath],
    5_000,
  );
  const { lastUsed, useCount } = spotlight?.exitCode === 0
    ? parseSpotlight(spotlight.stdout)
    : { lastUsed: null, useCount: null };

  // Candidate places, strongest first; the first match of a real path wins.
  const places: { path: string; label: string; match: MatchKind; sharedWith?: string }[] = [];
  if (bundleId !== null) {
    // Only an ID in reverse-DNS form names the app's own places. Any other (`Google`) could name
    // another vendor's folders, so they are only shown, like name matches.
    const match = isReverseDnsBundleId(bundleId) ? 'bundle-id' as const : 'name' as const;
    places.push(...bundleIdPlaces(bundleId).map((p) => ({ ...p, match })));
    places.push(...(KNOWN_DATA[bundleId] ?? []).map((p) => ({ ...p, match: 'known' as const })));
  }
  try {
    const product = JSON.parse(await readFile(path.join(appPath, 'Contents', 'Resources', 'product-info.json'), 'utf8')) as {
      dataDirectoryName?: unknown;
    };
    if (typeof product.dataDirectoryName === 'string' && isPlainName(product.dataDirectoryName)) {
      const dir = product.dataDirectoryName;
      // Two builds with one dataDirectoryName share these folders: removing one must not take the other's.
      const sharing = await jetbrainsSharing(ctx, appPath, dir);
      const shared = sharing === null ? {} : { sharedWith: sharing };
      places.push(
        { path: `Library/Caches/JetBrains/${dir}`, label: 'Caches and indexes', match: 'jetbrains', ...shared },
        { path: `Library/Application Support/JetBrains/${dir}`, label: 'Settings and plugins', match: 'jetbrains', ...shared },
        { path: `Library/Logs/JetBrains/${dir}`, label: 'Logs', match: 'jetbrains', ...shared },
      );
    }
  } catch {
    // Not a JetBrains IDE.
  }
  if (isPlainName(name)) {
    places.push(...namePlaces(name).map((p) => ({ ...p, match: 'name' as const })));
  }

  const parts: AppPart[] = [];
  const seen = new Set<string>();
  const appSize = await measure(appPath, ctx.signal ? { signal: ctx.signal } : {}).catch(() => null);
  parts.push({
    path: appPath,
    displayPath: tildify(appPath, ctx.home),
    label: 'The app',
    match: 'app',
    strong: true,
    bytes: appSize?.bytes ?? 0,
    newestChange: null,
    created: isoOrNull(appSize?.createdMs ?? 0),
  });
  for (const place of places) {
    if (!isRelativeDown(place.path)) {
      continue;
    }
    const candidate = path.join(ctx.home, place.path);
    const real = await acceptPart(ctx, candidate);
    if (real === null || seen.has(real)) {
      continue;
    }
    seen.add(real);
    // The volume ignores case, so `Containers/com.Vendor.app` can reach another app's
    // `com.vendor.app`: named after this exact ID only when the name on disk matches exactly.
    const match = place.match === 'bundle-id' && path.basename(real) !== path.basename(candidate) ? 'name' : place.match;
    const size = await measure(real, ctx.signal ? { signal: ctx.signal } : {}).catch(() => null);
    if (size === null) {
      continue;
    }
    const holdsData = match === 'name' ? undefined : HOLDS_DATA[place.path];
    parts.push({
      path: real,
      displayPath: tildify(real, ctx.home),
      label: holdsData?.label ?? place.label,
      match,
      strong: match !== 'name' && place.sharedWith === undefined,
      bytes: size.bytes,
      newestChange: isoOrNull(size.newestChangeMs),
      created: isoOrNull(size.createdMs),
      ...(place.sharedWith === undefined ? {} : { sharedWith: place.sharedWith }),
      ...(privacyProtectedPlace(real, ctx.home) === null ? {} : { privacyProtected: true as const }),
      ...(holdsData === undefined ? {} : { holds: holdsData.holds }),
    });
  }

  const data = parts.filter((p) => p.match !== 'app' && p.strong);
  const dataBytes = data.reduce((sum, p) => sum + p.bytes, 0);
  const newest = Math.max(0, ...data.map((p) => (p.newestChange === null ? 0 : Date.parse(p.newestChange))));
  return {
    // Never the absolute path: IDs travel to the app window.
    id: appId(bundleId ?? tildify(appPath, ctx.home)),
    name,
    bundleId,
    version,
    path: appPath,
    displayPath: tildify(appPath, ctx.home),
    origin: fromAppStore ? 'app-store' : partOfMacOS ? 'macos' : cask !== null ? 'homebrew' : 'other',
    homebrewCask: cask,
    lastUsed,
    useCount,
    // Running apps are known by bundle ID only: without one, whether it runs is unknown (FR-011).
    running: running === null || bundleId === null ? null : running.has(bundleId),
    hasExtensions: plugins.some((p) => p.endsWith('.appex')),
    partOfMacOS,
    appBytes: appSize?.bytes ?? 0,
    dataBytes,
    // Name-only matches; folders shared with another app are counted for neither.
    possibleBytes: parts.filter((p) => !p.strong && p.sharedWith === undefined).reduce((sum, p) => sum + p.bytes, 0),
    totalBytes: (appSize?.bytes ?? 0) + dataBytes,
    dataNewestChange: newest > 0 ? new Date(newest).toISOString() : null,
    parts,
  };
}

/** What the removal of an app looks at again, right before anything moves. */
export interface FreshApp {
  entry: AppEntry;
  /** False when the running apps could not be listed. */
  runningKnown: boolean;
  /** Every bundle the app's cask links to, this one included. */
  caskBundles: string[];
}

export async function freshApp(
  ctx: ScanContext,
  appPath: string,
  caskroomRoots?: readonly string[],
): Promise<FreshApp> {
  const facts = await inventoryFacts(ctx, caskroomRoots);
  const entry = await inventoryApp(ctx, appPath, facts);
  const caskBundles = entry.homebrewCask === null ? [] : [...facts.casks.bundles.get(entry.homebrewCask) ?? []];
  return { entry, runningKnown: facts.running !== null, caskBundles };
}

export interface InventoryOptions {
  /** Defaults to the scan context's appFolders, then /Applications and ~/Applications. */
  appFolders?: readonly string[];
  /** Homebrew's Caskroom folders (CASKROOMS by default); a fake home passes its own or none. */
  caskroomRoots?: readonly string[];
  onProgress?: (done: number, total: number, appName: string) => void;
}

/** Lists installed apps with everything they keep in the home folder. Only reads. */
export async function scanApps(ctx: ScanContext, options: InventoryOptions = {}): Promise<AppEntry[]> {
  const folders = options.appFolders ?? ctx.appFolders ?? defaultAppFolders(ctx.home);
  const appPaths = await findApps(folders);
  const facts = await inventoryFacts(ctx, options.caskroomRoots);
  const limit = createLimiter(4);
  let done = 0;

  const entries = await Promise.all(appPaths.map((appPath) => limit(async (): Promise<AppEntry> => {
    ctx.signal?.throwIfAborted();
    options.onProgress?.(done, appPaths.length, path.basename(appPath, '.app'));
    const entry = await inventoryApp(ctx, appPath, facts);
    done += 1;
    return entry;
  })));

  // The same bundle ID twice (copies of an app): keep both, but give the second its own ID.
  const ids = new Set<string>();
  const result: AppEntry[] = [];
  for (const entry of entries) {
    const id = ids.has(entry.id) ? appId(entry.displayPath) : entry.id;
    ids.add(id);
    result.push({ ...entry, id });
  }
  return result.sort((a, b) => b.totalBytes - a.totalBytes);
}
