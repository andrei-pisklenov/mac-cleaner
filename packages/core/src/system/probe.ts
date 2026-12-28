import { constants } from 'node:fs/promises';
import path from 'node:path';

import { isBundleId } from '../apps/bundle-id.ts';
import { listInstalledBundleIds } from '../apps/installed.ts';
import { createLimiter } from '../limit.ts';
import { access, rememberReads } from '../reads.ts';
import { appBundleOf, ownProcessTree, parseLsofNames, parsePidColumn, parseSnapshotDates } from './parse.ts';
import { runProgram as run } from './run-program.ts';
import type { ToolResult } from './run-program.ts';

export type { ToolResult } from './run-program.ts';

export interface ProcessInfo {
  pid: number;
  /** Full path of the executable. */
  executable: string;
  /**
   * The full command line. Can contain secrets (tokens passed as arguments): use it only to
   * match, never store it, log it or put it in a report.
   */
  commandLine: string;
}

/** Everything a rule may ask about the running system. Replaced by a fake in tests. */
export interface SystemProbe {
  /** Running processes, or null when they could not be listed (treat as "unknown"). */
  processes: () => Promise<ProcessInfo[] | null>;
  /**
   * Bundle IDs of running apps (from processes inside .app bundles), or null when unknown. Unlike
   * `installedBundleIds`, they keep the spelling of the app's Info.plist: compare without case
   * unless the ID was read from the same Info.plist.
   */
  runningBundleIds: () => Promise<ReadonlySet<string> | null>;
  /**
   * Runs the first candidate executable that exists, without a shell, with a timeout.
   * Returns null when none of the candidates exists.
   */
  runTool: (candidates: readonly string[], args: readonly string[], timeoutMs?: number) => Promise<ToolResult | null>;
  /**
   * Paths of installed apps with this bundle ID, found with Spotlight. Empty when none is found,
   * null when Spotlight could not be asked (treat as "unknown").
   */
  appsWithBundleId: (bundleId: string) => Promise<string[] | null>;
  /**
   * Lower-case bundle IDs of every installed app, helper and extension this Mac knows (Spotlight,
   * LaunchServices, the apps in Applications and what is inside them). Null when a source could
   * not be asked (treat as "unknown"). See apps/installed.ts.
   */
  installedBundleIds: () => Promise<ReadonlySet<string> | null>;
  /**
   * Paths every process has open right now, working folders included (from lsof). Null when the
   * list could not be taken: callers must then treat everything as possibly in use.
   */
  openFiles: () => Promise<string[] | null>;
  /**
   * Dates of the Time Machine local snapshots of the start-up disk (`tmutil listlocalsnapshotdates
   * /`, no admin rights needed), oldest first. Null when they could not be listed.
   */
  localSnapshotDates: () => Promise<Date[] | null>;
}

export interface MacSystemProbeOptions {
  /** The scanner's own process ID: it and the processes that started it are not listed. */
  ownPid?: number;
  /**
   * For a fake home in the temporary folder (the smoke and end-to-end tests). Tools run only from
   * inside the fake home, apart from a few that only read the path they are given or a system fact
   * (READ_ONLY_TOOLS). It sees no processes, no Spotlight matches for a bundle ID and no Time
   * Machine snapshots of this Mac. Otherwise the tests would list (and could act on) this Mac's
   * Docker, uv and pnpm caches, simulators and snapshots.
   *
   * Two answers still come from this Mac, read only: `installedBundleIds` (Spotlight,
   * LaunchServices and the apps in /Applications) and `openFiles` (lsof over every process the
   * user can see). Both can only make the app offer less: an app that counts as installed keeps
   * its leftovers off the list, and an open file holds its item back. So a test may see fewer
   * findings on a busy Mac, never more, and nothing it acts on comes from these answers.
   */
  isolated?: boolean;
  /**
   * Only with `isolated`: whether a tool inside the fake home may run (default false; a run from
   * source sets it, so the end-to-end tests' stand-in uv runs). The packaged app never sets it. It
   * may hold Full Disk Access, and a program anyone can write into a temporary folder must never
   * run with it, so its isolated probe runs only READ_ONLY_TOOLS.
   */
  homeTools?: boolean;
}

/**
 * Tools an isolated probe may still run: they change nothing and read only the file they are
 * given (plutil, mdls), the disk images mounted now (hdiutil info, matched against the fake
 * home's paths) or the macOS version (sw_vers).
 */
const READ_ONLY_TOOLS = new Set(['/usr/bin/plutil', '/usr/bin/mdls', '/usr/bin/hdiutil', '/usr/bin/sw_vers']);

/**
 * The Spotlight query for apps with this bundle ID. Bundle IDs compare without case (Launch
 * Services treats them so), and `c` makes Spotlight do the same, so a copy whose Info.plist spells
 * the ID in other letters is found too. The caller allows only bundle-ID characters (no quotes).
 */
export function bundleIdQuery(bundleId: string): string {
  return `kMDItemCFBundleIdentifier == "${bundleId}"c`;
}

/**
 * The real system probe for macOS. `home` is the user's home folder; tools run with a fixed,
 * minimal environment so results do not depend on how the app was started.
 *
 * A probe remembers some answers for as long as it lives: `processes`, `runningBundleIds`,
 * `appsWithBundleId` and `installedBundleIds` are asked once. `openFiles`, `localSnapshotDates`
 * and `runTool` ask again on every call. The removal guard decides with `processes` whether an
 * item's owner is running, so callers create a new probe for each scan and each removal, never
 * one for both.
 */
export function createMacSystemProbe(home: string, options: MacSystemProbeOptions = {}): SystemProbe {
  // LANG: a UTF-8 locale, so tools print names with non-ASCII characters as they are. Checked for
  // lsof: without it, every non-ASCII byte of a name comes out as `\xNN`, which parseLsofNames
  // decodes too (probe.test.ts has both forms), so the open-files check does not depend on it.
  // The other tools' output without it was not checked.
  const env: NodeJS.ProcessEnv = { PATH: '/usr/bin:/bin:/usr/sbin:/sbin', HOME: home, LANG: 'en_US.UTF-8' };
  let processCache: Promise<ProcessInfo[] | null> | undefined;
  let bundleCache: Promise<ReadonlySet<string> | null> | undefined;

  const processes = (): Promise<ProcessInfo[] | null> => {
    processCache ??= (async () => {
      // One column per ps call: executable paths and command lines can both contain spaces, so a
      // line with comm and args together could not be split back into the two.
      const [execs, commands, parents] = await Promise.all([
        run('/bin/ps', ['-axww', '-o', 'pid=,comm='], { env, timeoutMs: 10_000 }),
        run('/bin/ps', ['-axww', '-o', 'pid=,args='], { env, timeoutMs: 10_000 }),
        run('/bin/ps', ['-ax', '-o', 'pid=,ppid='], { env, timeoutMs: 10_000 }),
      ]);
      if (execs.exitCode !== 0 || commands.exitCode !== 0 || parents.exitCode !== 0) {
        return null;
      }
      const executables = parsePidColumn(execs.stdout);
      const commandLines = parsePidColumn(commands.stdout);
      const own = options.ownPid === undefined ? new Set<number>() : ownProcessTree(parents.stdout, options.ownPid);
      return [...executables].filter(([pid]) => !own.has(pid)).map(([pid, executable]) => ({
        pid,
        executable,
        commandLine: commandLines.get(pid) ?? executable,
      }));
    })();
    return processCache;
  };

  const runningBundleIds = (): Promise<ReadonlySet<string> | null> => {
    bundleCache ??= (async () => {
      const list = await processes();
      if (list === null) {
        return null;
      }
      const bundles = new Set<string>();
      for (const proc of list) {
        const bundle = appBundleOf(proc.executable);
        if (bundle !== null) {
          bundles.add(bundle);
        }
      }
      const limit = createLimiter(8);
      const ids = await Promise.all([...bundles].map((bundle) => limit(async () => {
        const out = await run('/usr/bin/plutil', ['-extract', 'CFBundleIdentifier', 'raw', '-o', '-', path.join(bundle, 'Contents', 'Info.plist')], { env, timeoutMs: 5_000 });
        return out.exitCode === 0 ? out.stdout.trim() : null;
      })));
      return new Set(ids.filter((id): id is string => id !== null && id !== ''));
    })();
    return bundleCache;
  };

  const runTool: SystemProbe['runTool'] = async (candidates, args, timeoutMs = 20_000) => {
    for (const candidate of candidates) {
      try {
        await access(candidate, constants.X_OK);
      } catch {
        continue;
      }
      // Corepack shims (pnpm from nvm's Node) must never download anything during a scan.
      const toolEnv = { ...env, PATH: `${path.dirname(candidate)}:${env['PATH'] ?? ''}`, COREPACK_ENABLE_NETWORK: '0' };
      // In the home folder, so a project's settings where the app was started (a packageManager
      // field, a uv.toml) do not change what the tool reports or does.
      return run(candidate, args, { env: toolEnv, timeoutMs, cwd: home });
    }
    return null;
  };

  const appCache = new Map<string, Promise<string[] | null>>();
  const appsWithBundleId = (bundleId: string): Promise<string[] | null> => {
    // The ID goes into a Spotlight query: allow only the characters bundle IDs use.
    if (!isBundleId(bundleId)) {
      return Promise.resolve(null);
    }
    let cached = appCache.get(bundleId);
    if (cached === undefined) {
      cached = run('/usr/bin/mdfind', [bundleIdQuery(bundleId)], { env, timeoutMs: 10_000 }).then((out) => (
        out.exitCode === 0 ? out.stdout.split('\n').filter((line) => line.endsWith('.app')) : null
      ));
      appCache.set(bundleId, cached);
    }
    return cached;
  };

  let installedCache: (() => Promise<ReadonlySet<string> | null>) | undefined;
  const installedBundleIds = (): Promise<ReadonlySet<string> | null> => {
    installedCache ??= rememberReads(listInstalledBundleIds({
      home,
      run: (file, args, timeoutMs, maxBuffer) => run(file, args, { env, timeoutMs, maxBuffer }),
    }).catch(() => null));
    return installedCache();
  };

  const openFiles = async (): Promise<string[] | null> => {
    // Lists every process the user can see; exit code 1 only means some entries were unreadable.
    const out = await run('/usr/sbin/lsof', ['-nP', '-Fn'], { env, timeoutMs: 60_000, maxBuffer: 512 * 1024 * 1024 });
    if (out.stdout.trim() === '' || (out.exitCode !== 0 && out.exitCode !== 1)) {
      return null;
    }
    return parseLsofNames(out.stdout);
  };

  const localSnapshotDates = async (): Promise<Date[] | null> => {
    const out = await run('/usr/bin/tmutil', ['listlocalsnapshotdates', '/'], { env, timeoutMs: 10_000 });
    return out.exitCode === 0 ? parseSnapshotDates(out.stdout) : null;
  };

  if (options.isolated === true) {
    const homeTools = options.homeTools === true;
    const inside = (candidate: string): boolean => READ_ONLY_TOOLS.has(candidate) || (homeTools && candidate.startsWith(`${home}/`));
    return {
      processes: () => Promise.resolve([]),
      runningBundleIds: () => Promise.resolve(new Set<string>()),
      runTool: (candidates, args, timeoutMs) => runTool(candidates.filter(inside), args, timeoutMs),
      appsWithBundleId: () => Promise.resolve([]),
      // From this Mac, read only; they can only make the app offer less (see the option's doc).
      installedBundleIds,
      openFiles,
      localSnapshotDates: () => Promise.resolve([]),
    };
  }
  return { processes, runningBundleIds, runTool, appsWithBundleId, installedBundleIds, openFiles, localSnapshotDates };
}
