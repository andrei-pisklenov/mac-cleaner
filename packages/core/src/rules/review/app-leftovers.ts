// Leftovers of uninstalled apps: folders in ~/Library named after a bundle ID that no installed
// app, helper or extension has. Evidence and the false positives found on real Macs are in
// docs/rules-evidence.md, section 24. Everything here only reads.
import { readdir } from 'node:fs/promises';
import path from 'node:path';

import { DOCKER_DESKTOP_HOLDS, DOCKER_DESKTOP_ID } from '../../docker-desktop.ts';
import { formatNumber } from '../../format.ts';
import { formatBytes } from '../../measure/size.ts';
import { daysSince, isRealFolder, measureFor, perScan } from '../helpers.ts';
import { looksLikeAppBundleId, relatedInstalledApp, vendorOf } from '../shared/bundle-ids.ts';
import { APPLE_LIBRARY_CACHES, EVIDENCE } from '../sources.ts';
import type { Candidate, Rule, RuleOutcome, ScanContext, Source } from '../types.ts';

/** Leftovers changed more recently than this are not offered (the app may be reinstalled soon). */
const MIN_AGE_DAYS = 30;

const EVIDENCE_LINK = `${EVIDENCE}#24-leftovers-of-uninstalled-apps-caches-application-support-containers`;

/** The places this rule looks in, each named after the bundle ID by Apple's rules or by macOS. */
type LeftoverPlace = 'caches' | 'app-support' | 'containers';

const PLACES: Record<LeftoverPlace, { folder: string; label: string }> = {
  'caches': { folder: 'Library/Caches', label: 'Cache' },
  'app-support': { folder: 'Library/Application Support', label: 'App data' },
  'containers': { folder: 'Library/Containers', label: 'Sandbox container' },
};

interface Leftover {
  place: LeftoverPlace;
  bundleId: string;
  path: string;
  bytes: number;
  ageDays: number;
}

type Survey =
  | {
    status: 'ok';
    leftovers: Leftover[];
    runningKnown: boolean;
    skipped: Record<LeftoverPlace, number>;
    /** Places whose folder could not be listed (Containers without Full Disk Access). */
    unreadable: Set<LeftoverPlace>;
  }
  | { status: 'not-checked'; reason: string };

/**
 * Looks at all three places once per scan, so every rule sees the same installed apps and can
 * name the other leftovers of the same bundle ID. The removal guard runs find() again with a
 * fresh context, so this is asked again (fresh probe) right before anything moves.
 */
const survey = perScan(async (ctx: ScanContext): Promise<Survey> => {
  const installed = await ctx.system.installedBundleIds();
  if (installed === null) {
    return { status: 'not-checked', reason: 'Could not list the installed apps (Spotlight or LaunchServices did not answer)' };
  }
  const running = await ctx.system.runningBundleIds();
  const known = new Set(installed);
  for (const id of running ?? []) {
    known.add(id.toLowerCase());
  }
  const leftovers: Leftover[] = [];
  const skipped: Record<LeftoverPlace, number> = { 'caches': 0, 'app-support': 0, 'containers': 0 };
  const unreadable = new Set<LeftoverPlace>();
  for (const place of Object.keys(PLACES) as LeftoverPlace[]) {
    const folder = path.join(ctx.home, PLACES[place].folder);
    let names: string[];
    try {
      names = await readdir(folder);
    } catch (error: unknown) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
        unreadable.add(place);
      }
      continue;
    }
    for (const name of names.sort()) {
      ctx.signal?.throwIfAborted();
      if (!looksLikeAppBundleId(name) || relatedInstalledApp(name, known) !== null) {
        continue;
      }
      const full = path.join(folder, name);
      if (!await isRealFolder(full)) {
        continue;
      }
      // A library's shared folder keeps one subfolder per app that uses it (crash reporters do
      // this): if any of them belongs to an installed app, the folder is still in use.
      const children = await readdir(full).catch(() => [] as string[]);
      if (children.some((child) => looksLikeAppBundleId(child) && relatedInstalledApp(child, known) !== null)) {
        skipped[place] += 1;
        continue;
      }
      // Spotlight once more, by exact ID; unknown means nothing is offered for it.
      const apps = await ctx.system.appsWithBundleId(name);
      if (apps === null || apps.length > 0) {
        skipped[place] += 1;
        continue;
      }
      const size = await measureFor(ctx, full).catch(() => null);
      // Only what the scan could read completely: its age and size must be known.
      if (size === null || size.unreadable > 0 || size.otherDisks > 0) {
        skipped[place] += 1;
        continue;
      }
      const ageDays = daysSince(ctx, size.newestChangeMs);
      if (ageDays < MIN_AGE_DAYS) {
        skipped[place] += 1;
        continue;
      }
      leftovers.push({ place, bundleId: name, path: full, bytes: size.bytes, ageDays });
    }
  }
  return { status: 'ok', leftovers, runningKnown: running !== null, skipped, unreadable };
});

function candidatesFor(ctx: ScanContext, place: LeftoverPlace, all: Leftover[], runningKnown: boolean): Candidate[] {
  return all.filter((l) => l.place === place).map((leftover) => {
    const same = all.filter((l) => l.bundleId.toLowerCase() === leftover.bundleId.toLowerCase());
    const others = same.filter((l) => l !== leftover);
    const facts = [
      `Named after the bundle ID ${leftover.bundleId}`,
      'No installed app, helper or extension has this bundle ID (checked Spotlight, LaunchServices, '
      + `the apps in Applications with what is inside them${runningKnown ? ', and running apps' : ''})`,
      `No other app from ${vendorOf(leftover.bundleId)} is installed`,
      `Unchanged for ${formatNumber(leftover.ageDays)} days`,
    ];
    if (others.length > 0) {
      const list = others.map((l) => `~/${path.relative(ctx.home, l.path)} (${formatBytes(l.bytes)})`).join(', ');
      const total = same.reduce((sum, l) => sum + l.bytes, 0);
      facts.push(`Other leftovers of ${leftover.bundleId}: ${list}; ${formatBytes(total)} together`);
    }
    return {
      key: path.relative(ctx.home, leftover.path),
      title: `${PLACES[place].label} of ${leftover.bundleId}`,
      path: leftover.path,
      facts,
      blockedBy: runningKnown ? [] : ['Could not check which apps are running'],
      ...(place === 'containers' && leftover.bundleId.toLowerCase() === DOCKER_DESKTOP_ID
        ? { warnings: [`This is Docker Desktop's disk. ${DOCKER_DESKTOP_HOLDS}`] }
        : {}),
    };
  });
}

function leftoverRule(options: {
  place: LeftoverPlace;
  id: string;
  version: number;
  title: string;
  why: string;
  after: string;
  risk: string;
  sources: readonly Source[];
}): Rule {
  const { place } = options;
  return {
    id: options.id,
    version: options.version,
    list: 'review',
    title: options.title,
    why: options.why,
    after: options.after,
    risk: options.risk,
    action: { kind: 'quarantine' },
    sources: options.sources,
    evidence: EVIDENCE_LINK,
    roots: (ctx) => [path.join(ctx.home, PLACES[place].folder)],
    find: async (ctx): Promise<RuleOutcome> => {
      const result = await survey(ctx);
      if (result.status !== 'ok') {
        return result;
      }
      if (result.unreadable.has(place)) {
        return { status: 'not-checked', reason: `~/${PLACES[place].folder} could not be read (Full Disk Access may help)` };
      }
      const candidates = candidatesFor(ctx, place, result.leftovers, result.runningKnown);
      if (candidates.length > 0) {
        return { status: 'found', candidates };
      }
      const skipped = result.skipped[place];
      return {
        status: 'none',
        reason: `No leftovers of uninstalled apps unchanged for ${formatNumber(MIN_AGE_DAYS)} days`
          + (skipped > 0 ? ` (${formatNumber(skipped)} more not offered: too recent, unreadable or found by Spotlight)` : ''),
      };
    },
  };
}

const APPLE_UNINSTALL: Source = {
  kind: 'official',
  title: 'Delete or uninstall apps on Mac | Apple Support',
  url: 'https://support.apple.com/en-us/102610',
};

const APPLE_CONTAINER: Source = {
  kind: 'official',
  title: 'Migrating your app’s files to its App Sandbox container | Apple Developer',
  url: 'https://developer.apple.com/documentation/security/migrating-your-app-s-files-to-its-app-sandbox-container',
};

export const leftoverCaches = leftoverRule({
  place: 'caches',
  id: 'app-leftovers/caches',
  version: 2,
  title: 'Cache of an uninstalled app',
  why: 'Apple tells apps to keep their cache in a folder named after their bundle ID, and no installed app '
    + 'has this one. Apple describes cache data as data that can be regenerated.',
  after: 'The cache is gone. If you install the app again, it builds a new one.',
  risk: 'The scan found no app with this bundle ID, but an app on a disk that is not connected, or a '
    + 'command line tool using the same name, would lose its cache.',
  sources: [APPLE_LIBRARY_CACHES, APPLE_UNINSTALL],
});

export const leftoverAppSupport = leftoverRule({
  place: 'app-support',
  id: 'app-leftovers/app-support',
  version: 2,
  title: 'Data of an uninstalled app',
  why: 'Apple tells apps to keep their data in Application Support, in a folder named after their bundle ID, '
    + 'and no installed app has this one.',
  after: 'The app’s data is gone. If you install the app again, it starts fresh.',
  risk: 'This can hold the app’s own documents, databases, settings or sign-in data, which are lost for good '
    + 'once purged. Apple notes this folder can contain user data. A command line tool that uses the same name '
    + 'would lose its data too. Export anything you need first.',
  sources: [APPLE_LIBRARY_CACHES, APPLE_UNINSTALL],
});

export const leftoverContainers = leftoverRule({
  place: 'containers',
  id: 'app-leftovers/containers',
  // 3: Docker Desktop's folder says that it holds images, containers and volumes.
  version: 3,
  title: 'Sandbox container of an uninstalled app',
  why: 'macOS creates a container named after a sandboxed app’s bundle ID, and only that app uses it. No '
    + 'installed app has this bundle ID.',
  after: 'The container is gone. If you install the app again, macOS creates a new, empty one.',
  risk: 'The container holds everything the app kept: its settings, caches, databases and any documents '
    + 'saved inside the app. They are lost for good once purged. macOS may refuse the move; the container then '
    + 'stays where it is and the result says why.',
  sources: [APPLE_CONTAINER, APPLE_UNINSTALL],
});
