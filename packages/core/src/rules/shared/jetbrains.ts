// Which JetBrains IDE versions are installed, read from each app's product-info.json, and which
// copies the JetBrains Toolbox only keeps for rollback. Both JetBrains cache rules and the app
// inventory use it.
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';

import { findApps } from '../../apps/folders.ts';
import { appFolders, isRealFolder, perScan } from '../helpers.ts';
import type { ScanContext } from '../types.ts';

/** Where JetBrains IDEs are installed by hand or by the Toolbox (findApps also looks one folder down). */
function ideFolders(ctx: ScanContext): string[] {
  const roots = appFolders(ctx);
  return [...roots, ...roots.map((root) => path.join(root, 'JetBrains Toolbox'))];
}

/** The Toolbox's own data folder; Toolbox 1.x installed its IDEs in apps/ below it. */
function toolboxDataFolder(home: string): string {
  return path.join(home, 'Library', 'Application Support', 'JetBrains', 'Toolbox');
}

/**
 * The Toolbox's cache folder. Toolbox 2.0 and later keep the previous build of each tool there
 * for instant rollback (its `backup` folder), next to the download cache.
 */
function toolboxCacheFolder(home: string): string {
  return path.join(home, 'Library', 'Caches', 'JetBrains', 'Toolbox');
}

/** App bundles in a folder, looking `maxDepth` folders down; never inside a bundle or a hidden folder. */
async function appsUnder(root: string, maxDepth: number): Promise<string[]> {
  const found: string[] = [];
  const visit = async (folder: string, depth: number): Promise<void> => {
    const names = await readdir(folder).catch(() => [] as string[]);
    for (const name of names) {
      const full = path.join(folder, name);
      if (name.endsWith('.app')) {
        found.push(full);
      } else if (depth < maxDepth && !name.startsWith('.') && await isRealFolder(full)) {
        await visit(full, depth + 1);
      }
    }
  };
  await visit(root, 1);
  return found;
}

/** True unless the app's Info.plist names a bundle ID outside com.jetbrains (unknown counts as JetBrains). */
async function isJetBrainsApp(ctx: ScanContext, app: string): Promise<boolean> {
  const out = await ctx.system.runTool(
    ['/usr/bin/plutil'],
    ['-extract', 'CFBundleIdentifier', 'raw', '-o', '-', path.join(app, 'Contents', 'Info.plist')],
    5_000,
  );
  return out?.exitCode !== 0 || out.stdout.trim().startsWith('com.jetbrains.');
}

/** JetBrains IDEs Spotlight knows anywhere on this Mac, or null when Spotlight could not be asked. */
async function spotlightApps(ctx: ScanContext): Promise<string[] | null> {
  const out = await ctx.system.runTool(['/usr/bin/mdfind'], ['kMDItemCFBundleIdentifier == "com.jetbrains.*"'], 10_000);
  if (out?.exitCode !== 0) {
    return null;
  }
  return out.stdout.split('\n').filter((line) => line.endsWith('.app'));
}

/** Compares two build numbers such as 251.23774.435 by their numbers; a missing one is the oldest. */
export function compareBuilds(a: string, b: string): number {
  const pa = a.match(/\d+/g)?.map(Number) ?? [];
  const pb = b.match(/\d+/g)?.map(Number) ?? [];
  for (let i = 0; i < Math.max(pa.length, pb.length); i += 1) {
    const diff = (pa[i] ?? -1) - (pb[i] ?? -1);
    if (diff !== 0) {
      return diff;
    }
  }
  return 0;
}

/** One JetBrains app bundle on this Mac. */
export interface JetBrainsBuild {
  app: string;
  /** Its build number from product-info.json, such as 251.23774.435, or '' when it has none. */
  build: string;
  /**
   * A previous build the JetBrains Toolbox keeps for instant rollback (in its cache folder, or an
   * older build next to the current one in a Toolbox 1.x channel folder): not the installed IDE.
   */
  rollback: boolean;
}

interface InstalledJetBrains {
  /**
   * Every JetBrains app per cache folder name ("dataDirectoryName"): installed builds first, newest
   * first. Several apps share a name when the Toolbox keeps a rollback copy of the same version or
   * two builds of one version are installed side by side.
   */
  versions: Map<string, JetBrainsBuild[]>;
  /**
   * False when Spotlight could not be asked or missed an installed IDE the folders show: an IDE
   * outside the usual folders may be missed.
   */
  complete: boolean;
}

/** The installed (not rollback) build of a cache folder, newest first, or undefined. */
export function installedBuild(builds: readonly JetBrainsBuild[]): JetBrainsBuild | undefined {
  return builds.find((b) => !b.rollback);
}

/**
 * Marks rollback copies: everything in the Toolbox's cache folder (Toolbox 2.0 and later), and in
 * a Toolbox 1.x channel folder (apps/<product>/<channel>/<build>/) every build but the newest.
 */
function markRollback(home: string, builds: JetBrainsBuild[]): void {
  const cache = toolboxCacheFolder(home);
  const apps = path.join(toolboxDataFolder(home), 'apps');
  const newestPerChannel = new Map<string, string>();
  const channelOf = (app: string): string | null => {
    if (!app.startsWith(`${apps}${path.sep}`)) {
      return null;
    }
    const [product, channel, ...rest] = path.relative(apps, app).split(path.sep);
    return rest.length >= 2 ? `${product ?? ''}/${channel ?? ''}` : null;
  };
  for (const b of builds) {
    const channel = channelOf(b.app);
    if (channel !== null) {
      const newest = newestPerChannel.get(channel);
      if (newest === undefined || compareBuilds(b.build, newest) > 0) {
        newestPerChannel.set(channel, b.build);
      }
    }
  }
  for (const b of builds) {
    const channel = channelOf(b.app);
    const newest = channel === null ? undefined : newestPerChannel.get(channel);
    b.rollback = b.app.startsWith(`${cache}${path.sep}`) || (newest !== undefined && compareBuilds(b.build, newest) < 0);
  }
}

/**
 * Every JetBrains app with its cache folder name, read from the app's own product-info.json, for
 * apps in the usual folders (and one folder down), the Toolbox's folders and every JetBrains app
 * Spotlight knows.
 */
async function findInstalledJetBrains(ctx: ScanContext): Promise<InstalledJetBrains> {
  const [inFolders, inToolbox, inToolboxCache, inSpotlight] = await Promise.all([
    findApps(ideFolders(ctx)),
    // Toolbox 1.x: apps/<product>/<channel>/<build>/<IDE>.app.
    appsUnder(path.join(toolboxDataFolder(ctx.home), 'apps'), 4),
    // Toolbox 2.0 and later: rollback copies somewhere in its cache folder.
    appsUnder(toolboxCacheFolder(ctx.home), 5),
    spotlightApps(ctx),
  ]);
  const fromSpotlight = new Set(inSpotlight ?? []);
  const found: (JetBrainsBuild & { name: string })[] = [];
  for (const app of new Set([...inFolders, ...inToolbox, ...inToolboxCache, ...fromSpotlight])) {
    try {
      const info = JSON.parse(
        await readFile(path.join(app, 'Contents', 'Resources', 'product-info.json'), 'utf8'),
      ) as { dataDirectoryName?: unknown; buildNumber?: unknown };
      if (typeof info.dataDirectoryName === 'string') {
        // A Toolbox 1.x build without a build number falls back to its folder's name.
        const inToolboxApps = app.startsWith(`${path.join(toolboxDataFolder(ctx.home), 'apps')}${path.sep}`);
        const build = typeof info.buildNumber === 'string'
          ? info.buildNumber
          : inToolboxApps ? path.basename(path.dirname(app)) : '';
        found.push({ name: info.dataDirectoryName, app, build, rollback: false });
      }
    } catch {
      // Not a JetBrains app.
    }
  }
  markRollback(ctx.home, found);

  const versions = new Map<string, JetBrainsBuild[]>();
  let missedBySpotlight = 0;
  for (const { name, ...build } of found) {
    versions.set(name, [...(versions.get(name) ?? []), build]);
    // Spotlight is asked for com.jetbrains.* only: other IntelliJ-platform IDEs (Android Studio)
    // are never in its answer, so only an installed JetBrains app it missed is the canary. A
    // rollback copy in the Toolbox's cache folder may well be outside its index.
    if (!build.rollback && !fromSpotlight.has(build.app) && await isJetBrainsApp(ctx, build.app)) {
      missedBySpotlight += 1;
    }
  }
  for (const builds of versions.values()) {
    builds.sort((a, b) => Number(a.rollback) - Number(b.rollback)
      || compareBuilds(b.build, a.build)
      || a.app.localeCompare(b.app));
  }
  // Spotlight answers "nothing" when its index is off or incomplete. An IDE found in the folders
  // but not by Spotlight is that canary: then an IDE elsewhere could be missed too.
  return { versions, complete: inSpotlight !== null && missedBySpotlight === 0 };
}

/** Asked once per scan context: both JetBrains rules use it, and it starts mdfind. */
export const installedJetBrainsVersions = perScan(findInstalledJetBrains);
