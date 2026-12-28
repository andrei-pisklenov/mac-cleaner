import path from 'node:path';

import { isStrictlyInside, tildify } from '../../paths.ts';
import { formatNumber } from '../../format.ts';
import { noticingSkipped, rememberReads } from '../../reads.ts';
import { daysBefore, daysSince, perScan, shortList } from '../helpers.ts';
import { newestGitChange, newestInstall, newestOwnChange } from '../shared/projects/activity.ts';
import { gitFact, inactivityFact, projectUse, syncedFolderWarnings, unreadableFoldersWarnings } from '../shared/projects/candidate.ts';
import type { Activity } from '../shared/projects/activity.ts';
import { gitInfoOf, tracksModules } from '../shared/projects/git.ts';
import type { GitInfo } from '../shared/projects/git.ts';
import { lockRootOf } from '../shared/projects/lockfiles.ts';
import {
  inspectModules,
  localDependencies,
  privateDependencies,
  readPackageJson,
  registryConfig,
  remoteDependencies,
} from '../shared/projects/project-risks.ts';
import { projectDiscovery } from '../shared/projects/walk.ts';
import { EVIDENCE } from '../sources.ts';
import { staleProjectDays, staleWorktreeDays } from '../thresholds.ts';
import type { Candidate, Rule, RuleOutcome, ScanContext } from '../types.ts';

/** Registry settings in the home folder (~/.npmrc, ~/.yarnrc.yml), read once per scan. */
const homeRegistries = perScan((ctx) => registryConfig([ctx.home]));

/** A project's newest activity signal, what it was (for the facts), and whether it is known completely. */
interface Verdict {
  newestMs: number;
  newestWhat: string;
  incomplete: boolean;
  /** When node_modules was last installed into (one of the signals), for the facts. */
  installMs: number;
}

async function activityOf(
  lockRoot: string,
  modules: string,
  git: GitInfo | null,
  cutoffMs: number,
  ownCache: Map<string, () => Promise<Activity>>,
  signal?: AbortSignal,
): Promise<Verdict> {
  // The walk stops early at the first file newer than the cutoff, so its answer holds for one cutoff only.
  const cacheKey = `${String(cutoffMs)}:${lockRoot}`;
  let own = ownCache.get(cacheKey);
  if (own === undefined) {
    own = rememberReads(newestOwnChange(lockRoot, cutoffMs, signal));
    ownCache.set(cacheKey, own);
  }
  const ownActivity = await own();
  const installMs = await newestInstall(modules);
  const signals: [number, string][] = [
    [ownActivity.newestMs, 'a project file'],
    [installMs, 'the last install'],
    [await newestGitChange(git), git?.worktree === true ? 'the git worktree' : 'git (index or HEAD reflog)'],
  ];
  const [newestMs, newestWhat] = signals.reduce((a, b) => (b[0] > a[0] ? b : a));
  return { newestMs, newestWhat, incomplete: ownActivity.incomplete, installMs };
}

function titleFor(modules: string, lockRoot: string): string {
  const project = path.dirname(modules);
  const base = path.basename(lockRoot);
  const inner = path.relative(lockRoot, project);
  return `node_modules of ${inner === '' ? base : `${base}/${inner}`}`;
}

/**
 * The rule's whole answer, computed once per scan context. The removal guard runs find() again
 * for every selected item with one fresh context, so this keeps a removal run to one pass.
 */
const outcomeFor = perScan(async (ctx: ScanContext): Promise<RuleOutcome> => {
  const projectDays = staleProjectDays(ctx);
  const worktreeDays = staleWorktreeDays(ctx);
  const { roots, found, linkTargets, truncated, unreadable } = await projectDiscovery(ctx);
  if (truncated) {
    return { status: 'not-checked', reason: 'The search for projects stopped early (too many folders)' };
  }
  if (found.length === 0) {
    return { status: 'none', reason: 'No project with node_modules in your home folder' };
  }
  const home = await homeRegistries(ctx);
  const ownCache = new Map<string, () => Promise<Activity>>();
  const candidates: Candidate[] = [];
  let withoutLockfile = 0;
  let active = 0;

  const consider = async ({ modules, project }: (typeof found)[number]): Promise<void> => {
    const root = roots.find((r) => isStrictlyInside(modules, r));
    if (root === undefined || linkTargets.some((t) => t === modules || isStrictlyInside(t, modules))) {
      return; // Outside the roots, or a symbolic link elsewhere points into it.
    }
    const lock = await lockRootOf(project, root);
    if (lock === null) {
      withoutLockfile += 1;
      return;
    }
    const git = await gitInfoOf(project, root);
    const tracked = await tracksModules(git, modules);
    if (tracked !== false) {
      return; // Committed to git (or not checkable): it is part of the project's files.
    }
    const days = git?.worktree === true ? worktreeDays : projectDays;
    const cutoffMs = daysBefore(ctx, days);
    const verdict = await activityOf(lock.root, modules, git, cutoffMs, ownCache, ctx.signal);
    if (verdict.incomplete || verdict.newestMs > cutoffMs) {
      active += 1;
      return;
    }
    const ageDays = daysSince(ctx, verdict.newestMs);
    const manifest = await readPackageJson(project);
    const registries = await registryConfig([...new Set([lock.root, project])]);
    const scopes = new Set([...home.privateScopes, ...registries.privateScopes]);
    const config = { privateScopes: scopes, customDefault: home.customDefault || registries.customDefault };
    const modulesFacts = await inspectModules(modules, verdict.installMs);
    const use = await projectUse(ctx, [git?.root ?? lock.root, lock.root]);

    const facts = [
      inactivityFact(verdict.newestMs, verdict.newestWhat, ageDays, days, git),
      `Lockfile: ${lock.lockfiles.join(', ')}${lock.root === project ? '' : ` in ${tildify(lock.root, ctx.home)}`}`,
      gitFact(git),
      ...use.facts,
    ];
    const warnings: string[] = [];
    if (manifest === null) {
      warnings.push('Its package.json could not be read, so its dependencies were not checked');
    } else {
      const privates = privateDependencies(manifest, config);
      if (privates.length > 0) {
        warnings.push(`Installs from a private registry (${shortList(privates)}): reinstalling needs its login`);
      } else if (config.customDefault) {
        warnings.push('Installs from a registry other than npm’s: reinstalling needs it to be reachable');
      }
      const locals = localDependencies(manifest);
      if (locals.length > 0) {
        warnings.push(`Depends on local folders (${shortList(locals)}): they must still exist to reinstall`);
      }
      const remotes = remoteDependencies(manifest);
      if (remotes.length > 0) {
        warnings.push(`Depends on git or URL packages (${shortList(remotes)}): they must still be reachable`);
      }
      if (manifest.hasPatches) {
        facts.push('Patched dependencies are listed in package.json and applied again on install');
      }
    }
    if (modulesFacts.nativeAddons.length > 0) {
      warnings.push(`Has native add-ons (${shortList(modulesFacts.nativeAddons)}): reinstalling compiles them `
        + 'and needs Xcode’s command line tools');
    }
    if (modulesFacts.changedAfterInstall.length > 0) {
      warnings.push(`Packages changed after the last install (${shortList(modulesFacts.changedAfterInstall)}): `
        + 'hand edits there are lost');
    }
    if (modulesFacts.pnpm) {
      warnings.push('pnpm links these files to its store: little space comes back until "pnpm store prune"');
    }
    warnings.push(...syncedFolderWarnings(ctx, root));
    // A node_modules link in a folder the walk could not read was not seen (see walk.ts).
    warnings.push(...unreadableFoldersWarnings(ctx, unreadable));

    candidates.push({
      key: path.relative(ctx.home, modules),
      title: titleFor(modules, lock.root),
      path: modules,
      facts,
      blockedBy: use.blockedBy,
      warnings,
      ...(modulesFacts.pnpm ? { sharedWarningGiven: true as const } : {}),
      // One row per project: a workspace's (or worktree's) folders all install from its lockfile.
      group: { key: path.relative(ctx.home, lock.root), title: `node_modules of ${path.basename(lock.root)}`, path: lock.root },
    });
  };

  for (const item of found) {
    ctx.signal?.throwIfAborted();
    // A project that holds or needs a folder macOS did not answer for is left out; the others stay.
    const offered = candidates.length;
    if ((await noticingSkipped(() => consider(item))).skipped) {
      candidates.length = offered;
    }
  }

  if (candidates.length === 0) {
    const skipped = withoutLockfile > 0 ? `; ${formatNumber(withoutLockfile)} without a lockfile left alone` : '';
    return {
      status: 'none',
      reason: `No project untouched for ${formatNumber(projectDays)} days, or git worktree for ${formatNumber(worktreeDays)} `
        + `days (${formatNumber(active)} in use${skipped})`,
    };
  }
  return { status: 'found', candidates };
});

export const staleNodeModules: Rule = {
  id: 'project-artifacts/node-modules',
  // 4: a project whose git index or .git file cannot be read is left alone, not taken as untracked.
  // 5: every item names the folders the project search could not read.
  version: 5,
  list: 'review',
  title: 'node_modules of inactive projects',
  why: 'Packages a JavaScript project installed from its lockfile, in a project that has not changed for a long '
    + 'time (or a git worktree left for a shorter time). npm, Yarn, pnpm and Bun install the same versions again '
    + 'from the lockfile. A worktree itself stays; only its packages go.',
  after: 'Run the project’s install again before you work on it (npm ci, yarn install, pnpm install or bun '
    + 'install). It downloads the packages again.',
  risk: 'Whether the project is still in use is a guess from change dates. Reinstalling needs the network and '
    + 'every registry the project uses (logins, VPN). Packages removed from a registry since then, and hand '
    + 'edits inside node_modules, come back only from quarantine.',
  action: { kind: 'quarantine' },
  sources: [
    { kind: 'official', title: 'npm-ci | npm Docs', url: 'https://docs.npmjs.com/cli/v11/commands/npm-ci' },
    {
      kind: 'official',
      title: 'package-lock.json | npm Docs',
      url: 'https://docs.npmjs.com/cli/v11/configuring-npm/package-lock-json',
    },
    { kind: 'official', title: 'yarn install | Yarn', url: 'https://yarnpkg.com/cli/install' },
    { kind: 'official', title: 'pnpm install | pnpm', url: 'https://pnpm.io/cli/install' },
    { kind: 'official', title: 'bun install | Bun', url: 'https://bun.com/docs/cli/install' },
  ],
  evidence: `${EVIDENCE}#30-stale-project-build-output-node_modules-venv-distbuildtarget`,
  roots: async (ctx) => (await projectDiscovery(ctx)).roots,
  find: (ctx) => outcomeFor(ctx),
};
