// Cache folders in ~/Library/Caches that no named rule speaks for. Needs review: Apple describes
// the Caches folder as data an app can regenerate, but nobody checked what this app keeps there.
// Evidence: docs/rules-evidence.md, section 35.
import { lstat, readdir } from 'node:fs/promises';
import path from 'node:path';

import { deniedReason } from '../../deny.ts';
import { formatNumber } from '../../format.ts';
import { isSameOrNested } from '../../paths.ts';
import { appFolders, appNameFor, daysSince, isRealFolder, measureFor, plural } from '../helpers.ts';
import { APPLE_PREFIXES, looksLikeAppBundleId, relatedInstalledApp } from '../shared/bundle-ids.ts';
import { APPLE_LIBRARY_CACHES, EVIDENCE } from '../sources.ts';
import type { Candidate, Rule, RuleOutcome, ScanContext } from '../types.ts';

/** A cache whose owner cannot be told is offered only when nothing inside changed for this long. */
const UNKNOWN_OWNER_MIN_AGE_DAYS = 30;

/**
 * Apple's own caches are left out: macOS manages them and clears them itself when space runs low,
 * and background services such as iCloud use them. Most start with `com.apple.`; these are Apple
 * folders without the prefix (seen on macOS 15 and 26). The list only narrows what is offered; an
 * Apple folder it misses still needs 30 unchanged days.
 */
const APPLE_FOLDERS = new Set([
  'amsdatamigratortool',
  'animoji',
  'askpermissiond',
  'cloudkit',
  'familycircle',
  'familycircled',
  'gamekit',
  'geoservices',
  'icloudmailagent',
  'jetpackcache',
  'mbuseragent',
  'passkit',
  'siritts',
  'softwareupdate',
]);

/** Our own folders, whatever Electron or a future version keeps there. */
const OWN_FOLDERS = new Set(['maccleaner', 'mac cleaner', 'mac-cleaner']);

function isApple(name: string): boolean {
  const lower = name.toLowerCase();
  return APPLE_PREFIXES.some((prefix) => lower.startsWith(prefix)) || APPLE_FOLDERS.has(lower);
}

/** The folders other rules speak for, each with the rule's ID. */
async function claimedFolders(ctx: ScanContext, rules: readonly Rule[]): Promise<{ path: string; ruleId: string }[]> {
  const claimed: { path: string; ruleId: string }[] = [];
  for (const rule of rules) {
    if (rule.claims === undefined) {
      continue;
    }
    for (const folder of await rule.claims(ctx)) {
      claimed.push({ path: folder, ruleId: rule.id });
    }
  }
  return claimed;
}

/** True when `a` and `b` are the same folder or one lies inside the other (case-insensitive). */
function overlaps(a: string, b: string): boolean {
  return isSameOrNested(a.toLowerCase(), b.toLowerCase());
}

/** An installed app named like the folder ("Claude" for ~/Library/Caches/Claude), or null. */
async function appNamed(ctx: ScanContext, name: string): Promise<string | null> {
  for (const folder of appFolders(ctx)) {
    const app = path.join(folder, `${name}.app`);
    if (await isRealFolder(app)) {
      return app;
    }
  }
  return null;
}

type Owner =
  /** `relation`: why the folder still belongs to an installed app (relatedInstalledApp). */
  | { kind: 'bundle-id'; bundleId: string; label: string; relation: string }
  | { kind: 'app'; appPath: string; label: string }
  | { kind: 'unknown' };

async function ownerBlocks(ctx: ScanContext, owner: Owner): Promise<string[]> {
  if (owner.kind === 'unknown') {
    return [];
  }
  if (owner.kind === 'bundle-id') {
    const running = await ctx.system.runningBundleIds();
    if (running === null) {
      return [`Could not check whether ${owner.label} is running`];
    }
    const runningIds = new Set([...running].map((id) => id.toLowerCase()));
    return relatedInstalledApp(owner.bundleId, runningIds) === null ? [] : [`${owner.label} is running; quit it first`];
  }
  const processes = await ctx.system.processes();
  if (processes === null) {
    return [`Could not check whether ${owner.label} is running`];
  }
  const inside = `${owner.appPath.toLowerCase()}/`;
  const count = processes.filter((p) => p.executable.toLowerCase().startsWith(inside)).length;
  return count === 0 ? [] : [`${owner.label} is running (${plural(count, 'process', 'processes')}); quit it first`];
}

/**
 * Builds the rule. It gets the other rules lazily (the registry includes this rule), so it can
 * leave every folder another rule speaks for to that rule.
 */
export function unnamedCachesRule(otherRules: () => readonly Rule[]): Rule {
  return {
    id: 'app-caches/unnamed',
    version: 2,
    list: 'review',
    title: 'App cache',
    why: 'A folder in your Caches folder. Apple tells apps to keep only data they can download or create '
      + 'again there, but no rule in Mac Cleaner names this app’s cache, so nobody checked what it keeps.',
    after: 'The app builds the cache again when it needs it. Until then it may start slower or download '
      + 'things again.',
    risk: 'No rule names this cache. Some apps keep downloads, offline content or other data there that takes '
      + 'long to get back, and an app that does not follow Apple’s rule could lose data.',
    action: { kind: 'quarantine' },
    sources: [APPLE_LIBRARY_CACHES],
    evidence: `${EVIDENCE}#35-caches-without-a-named-rule-librarycachesfolder`,
    roots: (ctx) => [path.join(ctx.home, 'Library', 'Caches')],
    find: async (ctx): Promise<RuleOutcome> => {
      const caches = path.join(ctx.home, 'Library', 'Caches');
      let names: string[];
      try {
        names = await readdir(caches);
      } catch (error: unknown) {
        return (error as NodeJS.ErrnoException).code === 'ENOENT'
          ? { status: 'none', reason: 'There is no Caches folder' }
          : { status: 'not-checked', reason: '~/Library/Caches could not be read' };
      }
      const installed = await ctx.system.installedBundleIds();
      if (installed === null) {
        return { status: 'not-checked', reason: 'Could not list the installed apps (Spotlight or LaunchServices did not answer)' };
      }
      const known = new Set(installed);
      for (const id of (await ctx.system.runningBundleIds()) ?? []) {
        known.add(id.toLowerCase());
      }
      const others = otherRules().filter((rule) => rule.id !== 'app-caches/unnamed');
      const claimed = await claimedFolders(ctx, others);
      const candidates: Candidate[] = [];
      let recent = 0;
      for (const name of names.sort()) {
        ctx.signal?.throwIfAborted();
        const lower = name.toLowerCase();
        if (name.startsWith('.') || isApple(name) || OWN_FOLDERS.has(lower)) {
          continue;
        }
        const full = path.join(caches, name);
        const stats = await lstat(full).catch(() => null);
        if (stats === null || !stats.isDirectory() || stats.isSymbolicLink() || stats.uid !== ctx.uid) {
          continue;
        }
        if (deniedReason(full, ctx.home) !== null || claimed.some((c) => overlaps(full, c.path))) {
          continue;
        }
        // Bundle IDs no installed app relates to are app-leftovers/caches' to judge.
        const bundleLike = looksLikeAppBundleId(name);
        const relation = bundleLike ? relatedInstalledApp(name, known) : null;
        if (bundleLike && relation === null) {
          continue;
        }
        let owner: Owner = { kind: 'unknown' };
        if (relation !== null) {
          owner = { kind: 'bundle-id', bundleId: name, label: (await appNameFor(ctx, name)) ?? name, relation };
        } else {
          const app = await appNamed(ctx, name);
          if (app !== null) {
            owner = { kind: 'app', appPath: app, label: name };
          }
        }
        const facts: string[] = [];
        const warnings: string[] = [];
        if (owner.kind === 'unknown') {
          const size = await measureFor(ctx, full).catch(() => null);
          if (size === null || size.unreadable > 0 || size.otherDisks > 0) {
            continue; // Its age is not known.
          }
          const ageDays = daysSince(ctx, size.newestChangeMs);
          if (ageDays < UNKNOWN_OWNER_MIN_AGE_DAYS) {
            recent += 1;
            continue;
          }
          facts.push('No installed app is named like this folder', `Nothing inside changed for ${formatNumber(ageDays)} days`);
          warnings.push('Mac Cleaner cannot tell which app or tool owns this folder, so it cannot wait while it runs.');
        } else if (owner.kind === 'bundle-id') {
          facts.push(`Named after the bundle ID ${name}: ${owner.relation}`);
        } else {
          facts.push(`Named like the installed app ${path.basename(owner.appPath)}`);
        }
        facts.push('No other rule in Mac Cleaner names this folder');
        candidates.push({
          key: path.relative(ctx.home, full),
          title: owner.kind === 'unknown' ? `Cache folder ${name}` : `Cache of ${owner.label}`,
          path: full,
          facts,
          blockedBy: await ownerBlocks(ctx, owner),
          ...(warnings.length > 0 ? { warnings } : {}),
        });
      }
      return candidates.length > 0
        ? { status: 'found', candidates }
        : {
            status: 'none',
            reason: 'No cache folders without a rule'
              + (recent > 0 ? ` (${formatNumber(recent)} of unknown apps changed within ${formatNumber(UNKNOWN_OWNER_MIN_AGE_DAYS)} days)` : ''),
          };
    },
  };
}
