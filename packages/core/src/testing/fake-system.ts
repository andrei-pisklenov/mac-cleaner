import type { ProcessInfo, SystemProbe, ToolResult } from '../system/probe.ts';

export interface FakeSystemOptions {
  /** null simulates "processes could not be listed". */
  processes?: ProcessInfo[] | null;
  bundleIds?: string[] | null;
  /** Result per tool invocation; null simulates "tool not installed". */
  tool?: (candidates: readonly string[], args: readonly string[]) => ToolResult | null;
  /** Installed apps per bundle ID; missing IDs have none. null simulates "Spotlight unavailable". */
  apps?: Record<string, string[]> | null;
  /** Bundle IDs of installed apps, helpers and extensions; null simulates "could not be listed". */
  installed?: string[] | null;
  /** Open files; null simulates "lsof failed". Defaults to none open. */
  openFiles?: string[] | null;
  /** Time Machine local snapshot dates; null simulates "could not be listed". Defaults to none. */
  snapshots?: Date[] | null;
}

export function fakeSystem(options: FakeSystemOptions = {}): SystemProbe {
  return {
    processes: () => Promise.resolve(options.processes === undefined ? [] : options.processes),
    runningBundleIds: () => {
      if (options.bundleIds === null) {
        return Promise.resolve(null);
      }
      return Promise.resolve(new Set(options.bundleIds ?? []));
    },
    runTool: (candidates, args) => Promise.resolve(options.tool ? options.tool(candidates, args) : null),
    openFiles: () => Promise.resolve(options.openFiles === undefined ? [] : options.openFiles),
    localSnapshotDates: () => Promise.resolve(options.snapshots === undefined ? [] : options.snapshots),
    installedBundleIds: () => Promise.resolve(
      options.installed === null ? null : new Set((options.installed ?? []).map((id) => id.toLowerCase())),
    ),
    appsWithBundleId: (bundleId) => Promise.resolve(
      options.apps === null ? null : options.apps?.[bundleId] ?? [],
    ),
  };
}

/** A process as `ps` would list it. */
export function proc(commandLine: string, pid = 1000): ProcessInfo {
  return { pid, executable: commandLine.split(' ')[0] ?? commandLine, commandLine };
}
