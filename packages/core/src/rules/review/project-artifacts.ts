// Build output and virtual environments of inactive projects, beyond node_modules: Python's
// .venv, Cargo's and Maven's target, Gradle's build, and dist/build next to package.json or a
// Python manifest. Same walk, thresholds, waits and one row per project as node_modules
// (stale-node-modules.ts); see rules-evidence.md section 30.
import path from 'node:path';

import { isStrictlyInside } from '../../paths.ts';
import { formatNumber } from '../../format.ts';
import { noticingSkipped, readdir, rememberReads } from '../../reads.ts';
import { daysBefore, daysSince, perScan, shallowNewestChange } from '../helpers.ts';
import { mtimeOf, newestGitChange, newestOwnChange } from '../shared/projects/activity.ts';
import { gitFact, inactivityFact, projectUse, syncedFolderWarnings, unreadableFoldersWarnings } from '../shared/projects/candidate.ts';
import type { Activity } from '../shared/projects/activity.ts';
import { gitignoreNames, gitInfoOf, tracksFolderStrict, tracksModules } from '../shared/projects/git.ts';
import type { GitInfo } from '../shared/projects/git.ts';
import { hasEntry, lockRootOf } from '../shared/projects/lockfiles.ts';
import { isToolOutput, projectDiscovery, PYTHON_MANIFESTS, REQUIREMENTS } from '../shared/projects/walk.ts';
import type { FoundArtifact } from '../shared/projects/walk.ts';
import { EVIDENCE } from '../sources.ts';
import { staleProjectDays, staleWorktreeDays } from '../thresholds.ts';
import type { Candidate, Rule, RuleOutcome, ScanContext, Source } from '../types.ts';

/** What made a folder, how to tell, and how it comes back. */
interface Kind {
  rule: 'venv' | 'build';
  /** Shown in the facts: "Cargo", "Maven", ... */
  tool: string;
  names: readonly string[];
  /** Any of these beside the folder makes it this kind. */
  manifests: readonly string[];
  /** Entries inside the folder the tool writes; at least one must exist. Empty: no marker. */
  markers: readonly string[];
  /** Has no marker of its own, so a .gitignore must name it and git must track nothing in it. */
  needsGitignore: boolean;
  /** Folders above that belong to the same project (a Maven reactor, a Gradle build). */
  projectFiles: readonly string[];
  remake: string;
}

const PYTHON_LOCKS = ['uv.lock', 'poetry.lock', 'pdm.lock', 'Pipfile.lock', 'pylock.toml'];

const KINDS: readonly Kind[] = [
  {
    rule: 'venv',
    tool: 'Python (venv)',
    names: ['.venv'],
    // A lockfile alone does not make a Python project (it is required in refusal()); a
    // requirements file does (kindOf).
    manifests: PYTHON_MANIFESTS,
    markers: ['pyvenv.cfg'],
    needsGitignore: false,
    projectFiles: [],
    remake: 'uv sync, poetry install, pdm install, pipenv install, or python -m venv .venv and pip install -r',
  },
  {
    rule: 'build',
    tool: 'Cargo',
    names: ['target'],
    manifests: ['Cargo.toml'],
    markers: ['CACHEDIR.TAG', '.rustc_info.json'],
    needsGitignore: false,
    projectFiles: ['Cargo.toml'],
    remake: 'cargo build',
  },
  {
    rule: 'build',
    tool: 'Maven',
    names: ['target'],
    manifests: ['pom.xml'],
    markers: ['maven-status', 'maven-archiver', 'classes'],
    needsGitignore: false,
    projectFiles: ['pom.xml'],
    remake: 'mvn package',
  },
  {
    rule: 'build',
    tool: 'Gradle',
    names: ['build'],
    manifests: ['build.gradle', 'build.gradle.kts'],
    markers: [],
    needsGitignore: true,
    projectFiles: ['build.gradle', 'build.gradle.kts', 'settings.gradle', 'settings.gradle.kts'],
    remake: 'gradle build',
  },
  {
    rule: 'build',
    tool: 'JavaScript (package.json)',
    names: ['dist', 'build'],
    manifests: ['package.json'],
    markers: [],
    needsGitignore: true,
    projectFiles: [],
    remake: 'the project’s build script (npm run build or similar)',
  },
  {
    rule: 'build',
    tool: 'Python packaging',
    names: ['dist', 'build'],
    manifests: ['pyproject.toml', 'setup.py'],
    markers: [],
    needsGitignore: true,
    projectFiles: [],
    remake: 'python -m build (or the project’s own build command)',
  },
];

/** Files beside the folder that the facts name: its manifests, and for a venv what pins its packages. */
function shownBeside(kind: Kind, file: string): boolean {
  return kind.manifests.includes(file) || REQUIREMENTS.test(file) || (kind.rule === 'venv' && PYTHON_LOCKS.includes(file));
}

function kindOf(found: FoundArtifact): Kind | null {
  const name = path.basename(found.path);
  return KINDS.find((k) => k.names.includes(name) && (k.manifests.some((m) => found.beside.includes(m))
    || (k.rule === 'venv' && found.beside.some((f) => REQUIREMENTS.test(f))))) ?? null;
}

/**
 * Newest change of the folder itself and what lies directly in it (a build writes there; an
 * install changes site-packages). Cheap: never walks the whole folder.
 */
async function newestShallow(folder: string): Promise<number> {
  let newest = await shallowNewestChange(folder);
  // A virtual environment's packages: lib/python3.x/site-packages.
  try {
    for (const lib of await readdir(path.join(folder, 'lib'))) {
      newest = Math.max(newest, await mtimeOf(path.join(folder, 'lib', lib, 'site-packages')));
    }
  } catch {
    // Not a virtual environment.
  }
  return newest;
}

/**
 * The project's top folder: the lockfile root for JavaScript, else the highest folder above with
 * the same build files (a Maven reactor, a Gradle build), not above the git root.
 */
async function projectRootOf(found: FoundArtifact, kind: Kind, stop: string): Promise<string> {
  if (kind.manifests.includes('package.json')) {
    return (await lockRootOf(found.project, stop))?.root ?? found.project;
  }
  let root = found.project;
  while (kind.projectFiles.length > 0 && root !== stop && isStrictlyInside(root, stop)) {
    const parent = path.dirname(root);
    if (await hasEntry(root, '.git')) {
      break;
    }
    let has = false;
    for (const file of kind.projectFiles) {
      if (await hasEntry(parent, file)) {
        has = true;
        break;
      }
    }
    if (!has) {
      break;
    }
    root = parent;
  }
  return root;
}

/** The own-files activity per project root and cutoff, shared by both rules in one scan. */
const ownActivity = perScan(() => Promise.resolve(new Map<string, () => Promise<Activity>>()));

async function ownChange(ctx: ScanContext, root: string, cutoffMs: number): Promise<Activity> {
  const cache = await ownActivity(ctx);
  const key = `${String(cutoffMs)}:${root}`;
  let value = cache.get(key);
  if (value === undefined) {
    // Tool output with its own markers is left out of the walk; newestShallow reads it below.
    value = rememberReads(newestOwnChange(root, cutoffMs, ctx.signal, isToolOutput));
    cache.set(key, value);
  }
  return value();
}

interface Skipped {
  notIgnored: number;
  active: number;
  unsure: number;
}

/** Why a found folder is not offered, or null to go on. */
async function refusal(found: FoundArtifact, kind: Kind, git: GitInfo | null): Promise<keyof Skipped | 'skip' | null> {
  if (kind.markers.length > 0) {
    let marked = false;
    for (const marker of kind.markers) {
      if (await hasEntry(found.path, marker)) {
        marked = true;
        break;
      }
    }
    if (!marked) {
      return 'skip';
    }
  }
  if (kind.rule === 'venv' && !found.beside.some((f) => PYTHON_LOCKS.includes(f) || REQUIREMENTS.test(f))) {
    return 'unsure'; // Nothing pins what to install again.
  }
  if (kind.needsGitignore) {
    if (git === null || await tracksFolderStrict(git, found.path) !== false) {
      return 'unsure';
    }
    if (!(await gitignoreNames(git.root, found.path))) {
      return 'notIgnored';
    }
  } else if (await tracksModules(git, found.path) !== false) {
    return 'skip'; // Committed to git (or not checkable): part of the project's files.
  }
  return null;
}

const outcomes = perScan(async (ctx: ScanContext): Promise<Record<Kind['rule'], RuleOutcome>> => {
  const projectDays = staleProjectDays(ctx);
  const worktreeDays = staleWorktreeDays(ctx);
  const { roots, artifacts, linkTargets, truncated, unreadable } = await projectDiscovery(ctx);
  if (truncated) {
    const outcome: RuleOutcome = { status: 'not-checked', reason: 'The search for projects stopped early (too many folders)' };
    return { venv: outcome, build: outcome };
  }
  const candidates: Record<Kind['rule'], Candidate[]> = { venv: [], build: [] };
  const skipped: Record<Kind['rule'], Skipped> = {
    venv: { notIgnored: 0, active: 0, unsure: 0 },
    build: { notIgnored: 0, active: 0, unsure: 0 },
  };

  const consider = async (found: FoundArtifact): Promise<void> => {
    const kind = kindOf(found);
    const root = roots.find((r) => isStrictlyInside(found.path, r));
    if (kind === null || root === undefined
      || linkTargets.some((t) => t === found.path || isStrictlyInside(t, found.path))
      || artifacts.some((other) => isStrictlyInside(found.path, other.path))) {
      return; // Unknown kind, outside the roots, a link points into it, or inside other build output.
    }
    const git = await gitInfoOf(found.project, root);
    const why = await refusal(found, kind, git);
    if (why === 'skip') {
      return;
    }
    if (why !== null) {
      skipped[kind.rule][why] += 1;
      return;
    }
    const projectRoot = await projectRootOf(found, kind, git?.root ?? root);
    const days = git?.worktree === true ? worktreeDays : projectDays;
    const cutoffMs = daysBefore(ctx, days);
    const own = await ownChange(ctx, projectRoot, cutoffMs);
    const signals: [number, string][] = [
      [own.newestMs, 'a project file'],
      [await newestShallow(found.path), kind.rule === 'venv' ? 'the environment’s packages' : 'the last build'],
      [await newestGitChange(git), git?.worktree === true ? 'the git worktree' : 'git (index or HEAD reflog)'],
    ];
    const [newestMs, newestWhat] = signals.reduce((a, b) => (b[0] > a[0] ? b : a));
    if (own.incomplete || newestMs > cutoffMs) {
      skipped[kind.rule].active += 1;
      return;
    }
    const ageDays = daysSince(ctx, newestMs);
    const name = path.basename(found.path);
    const use = await projectUse(ctx, [git?.root ?? projectRoot, projectRoot]);
    const facts = [
      inactivityFact(newestMs, newestWhat, ageDays, days, git),
      `Made by ${kind.tool}, next to ${found.beside.filter((f) => shownBeside(kind, f)).join(', ')}; `
      + `made again by ${kind.remake}`,
      gitFact(git),
      ...(kind.needsGitignore ? ['Git tracks nothing in it, and the project’s .gitignore names it'] : []),
      ...use.facts,
    ];
    const warnings: string[] = [];
    if (kind.rule === 'venv') {
      warnings.push('Packages installed into it by hand, not listed in the project’s lock or requirements file, '
        + 'are not installed again');
    }
    warnings.push(...syncedFolderWarnings(ctx, root));
    // A link named like this folder in a folder the walk could not read was not seen (see walk.ts).
    warnings.push(...unreadableFoldersWarnings(ctx, unreadable));
    const inner = path.relative(projectRoot, found.path);
    const label = kind.rule === 'venv' ? 'Python environment' : 'Build output';
    candidates[kind.rule].push({
      key: path.relative(ctx.home, found.path),
      title: `${name} of ${path.basename(projectRoot)}${path.dirname(inner) === '.' ? '' : `/${path.dirname(inner)}`}`,
      path: found.path,
      facts,
      blockedBy: use.blockedBy,
      warnings,
      group: { key: path.relative(ctx.home, projectRoot), title: `${label} of ${path.basename(projectRoot)}`, path: projectRoot },
    });
  };

  for (const found of artifacts) {
    ctx.signal?.throwIfAborted();
    // A project that holds or needs a folder macOS did not answer for is left out; the others stay.
    const offered = { venv: candidates.venv.length, build: candidates.build.length };
    if ((await noticingSkipped(() => consider(found))).skipped) {
      candidates.venv.length = offered.venv;
      candidates.build.length = offered.build;
    }
  }

  const none = (rule: Kind['rule'], what: string): RuleOutcome => {
    const s = skipped[rule];
    const notes = [`${formatNumber(s.active)} in use`];
    if (s.notIgnored > 0) {
      notes.push(`${formatNumber(s.notIgnored)} not named in a .gitignore left alone`);
    }
    if (s.unsure > 0) {
      notes.push(`${formatNumber(s.unsure)} left alone because ${rule === 'venv' ? 'no lock or requirements file pins them' : 'git could not confirm them'}`);
    }
    return {
      status: 'none',
      reason: `No ${what} in a project untouched for ${formatNumber(projectDays)} days, or git worktree for `
        + `${formatNumber(worktreeDays)} days (${notes.join('; ')})`,
    };
  };
  return {
    venv: candidates.venv.length > 0 ? { status: 'found', candidates: candidates.venv } : none('venv', '.venv'),
    build: candidates.build.length > 0 ? { status: 'found', candidates: candidates.build } : none('build', 'build output'),
  };
});

const SHARED_RISK = 'Whether the project is still in use is a guess from change dates: a project that is only run, '
  + 'never edited (scripts, launch agents, tools that point at it), looks inactive too.';

const PYTHON_SOURCES: Source[] = [
  { kind: 'official', title: 'venv | Python documentation', url: 'https://docs.python.org/3/library/venv.html' },
  { kind: 'official', title: 'Project structure and files | uv', url: 'https://docs.astral.sh/uv/concepts/projects/layout/' },
];

export const staleVenvs: Rule = {
  id: 'project-artifacts/python-venv',
  // 2: a project whose git index or .git file cannot be read is left alone, not taken as untracked.
  // 3: a .venv beside only a lockfile (no manifest or requirements file) is not offered, and every
  // item names the folders the project search could not read.
  version: 3,
  list: 'review',
  title: 'Python environments of inactive projects',
  why: 'A .venv folder (with its pyvenv.cfg) next to a Python project that has not changed for a long time (or a git '
    + 'worktree left for a shorter time), and only when a lock or requirements file pins what to install again. '
    + 'Python’s documentation calls a virtual environment disposable: simple to delete and create again.',
  after: 'Create it again before you work on the project (uv sync, poetry install, pdm install, pipenv install, or '
    + 'python -m venv .venv and pip install -r requirements.txt). It downloads the packages again.',
  risk: `${SHARED_RISK} Scripts and tools that run this environment’s python stop working until it is created again. `
    + 'Reinstalling needs the network and every package index the project uses.',
  action: { kind: 'quarantine' },
  sources: PYTHON_SOURCES,
  evidence: `${EVIDENCE}#30-stale-project-build-output-node_modules-venv-distbuildtarget`,
  roots: async (ctx) => (await projectDiscovery(ctx)).roots,
  find: async (ctx) => (await outcomes(ctx)).venv,
};

export const staleBuildOutput: Rule = {
  id: 'project-artifacts/build-output',
  // 2: a project whose git index or .git file cannot be read is left alone, not taken as untracked.
  // 3: every item names the folders the project search could not read.
  version: 3,
  list: 'review',
  title: 'Build output of inactive projects',
  why: 'What a build wrote into a project that has not changed for a long time (or a git worktree left for a shorter '
    + 'time): Cargo’s and Maven’s target (with the tool’s own files inside), Gradle’s build, and dist or build next '
    + 'to package.json or a Python project when git tracks nothing in it and the project’s .gitignore names it. '
    + 'The clean commands of Cargo, Maven and Gradle delete the same folders.',
  after: 'Build the project again before you use what it builds (cargo build, mvn package, gradle build, or the '
    + 'project’s build script).',
  risk: `${SHARED_RISK} Built programs, packages and reports in the folder are gone until the next build, and the `
    + 'next build takes longer. A dist or build folder has no file that says which tool made it: the rule relies on '
    + 'the .gitignore.',
  action: { kind: 'quarantine' },
  sources: [
    { kind: 'official', title: 'cargo clean | The Cargo Book', url: 'https://doc.rust-lang.org/cargo/commands/cargo-clean.html' },
    { kind: 'official', title: 'Build cache | The Cargo Book', url: 'https://doc.rust-lang.org/cargo/reference/build-cache.html' },
    { kind: 'official', title: 'clean mojo | Apache Maven Clean Plugin', url: 'https://maven.apache.org/plugins/maven-clean-plugin/clean-mojo.html' },
    { kind: 'official', title: 'The Base Plugin | Gradle User Manual', url: 'https://docs.gradle.org/current/userguide/base_plugin.html' },
    { kind: 'official', title: 'build | PyPA', url: 'https://build.pypa.io/en/stable/' },
  ],
  evidence: `${EVIDENCE}#30-stale-project-build-output-node_modules-venv-distbuildtarget`,
  roots: async (ctx) => (await projectDiscovery(ctx)).roots,
  find: async (ctx) => (await outcomes(ctx)).build,
};
