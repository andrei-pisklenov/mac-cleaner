// Simulator devices whose runtime is no longer installed. Report only, with Apple's own command:
// no source documents the data as safe to delete, and CoreSimulator should only be changed
// through Xcode or simctl. Evidence: docs/rules-evidence.md, section 17.
import path from 'node:path';

import { formatNumber } from '../../format.ts';
import { isStrictlyInside } from '../../paths.ts';
import { firstPathLine, measureFor, plural, toolFolderInHome } from '../helpers.ts';
import { EVIDENCE } from '../sources.ts';
import type { Rule, RuleOutcome, ScanContext } from '../types.ts';

/** Xcode's usual place; the developer folder `xcode-select -p` names is tried first. */
const DEFAULT_SIMCTL = '/Applications/Xcode.app/Contents/Developer/usr/bin/simctl';

/**
 * Where to run simctl from: fixed paths only. The developer folder xcode-select reports (the one
 * xcrun would use) counts only when it is an app's Contents/Developer, never the Command Line Tools.
 */
export function simctlCandidates(xcodeSelect: string | null): string[] {
  const selected = xcodeSelect === null ? null : firstPathLine(xcodeSelect);
  const fromSelect = selected?.endsWith('.app/Contents/Developer') === true
    ? [path.join(selected, 'usr', 'bin', 'simctl')]
    : [];
  return [...new Set([...fromSelect, DEFAULT_SIMCTL])];
}

interface UnavailableDevice {
  name: string;
  runtime: string;
  udid: string;
  dataPath: string | null;
}

/** Devices `simctl list devices -j` marks as not available (newer Xcode: false; older: "NO"). */
export function unavailableDevices(json: string): UnavailableDevice[] | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    return null;
  }
  const devices = (parsed as { devices?: unknown }).devices;
  if (typeof devices !== 'object' || devices === null) {
    return null;
  }
  const found: UnavailableDevice[] = [];
  for (const [runtime, list] of Object.entries(devices as Record<string, unknown>)) {
    if (!Array.isArray(list)) {
      continue;
    }
    for (const item of list as Record<string, unknown>[]) {
      const available = item['isAvailable'];
      if (available !== false && available !== 'NO' && available !== '(unavailable)') {
        continue;
      }
      const name = typeof item['name'] === 'string' ? item['name'] : 'Unnamed device';
      const udid = typeof item['udid'] === 'string' ? item['udid'] : '';
      const dataPath = typeof item['dataPath'] === 'string' ? item['dataPath'] : null;
      found.push({ name, runtime: runtimeLabel(runtime), udid, dataPath });
    }
  }
  return found;
}

/** "com.apple.CoreSimulator.SimRuntime.iOS-17-0" → "iOS 17.0". */
export function runtimeLabel(id: string): string {
  const match = /SimRuntime\.([A-Za-z]+)-(\d+(?:-\d+)*)$/.exec(id);
  return match?.[1] === undefined || match[2] === undefined ? id : `${match[1]} ${match[2].replace(/-/g, '.')}`;
}

/** Bytes of a device's folder, only when it lies in the home folder's CoreSimulator folder. */
async function deviceBytes(ctx: ScanContext, dataPath: string | null): Promise<number | null> {
  if (dataPath === null) {
    return null;
  }
  // simctl's output is untrusted: measure only a real folder inside ~/Library/Developer/CoreSimulator.
  const folder = await toolFolderInHome(ctx, path.dirname(dataPath));
  const allowed = path.join(ctx.home, 'Library', 'Developer', 'CoreSimulator');
  if (folder.status !== 'ok' || !isStrictlyInside(folder.path, allowed)) {
    return null;
  }
  const size = await measureFor(ctx, folder.path).catch(() => null);
  return size?.bytes ?? null;
}

export const xcodeUnavailableSimulators: Rule = {
  id: 'developer/xcode-unavailable-simulators',
  // 2: the total is unknown when no device could be measured, and a lower bound when some could not.
  version: 2,
  list: 'review',
  title: 'Unavailable simulators',
  why: 'Simulator devices whose iOS, watchOS, tvOS or visionOS version is no longer installed. Xcode cannot start '
    + 'them any more.',
  after: 'The devices and the app data inside them are gone. Xcode creates new devices for the versions you have '
    + 'installed.',
  risk: 'Apps and test data you kept inside these devices are deleted for good; the command cannot be undone. '
    + 'The large simulator runtimes are not part of this: Xcode › Settings › Components manages them.',
  reasoning: 'Apple documents no cleanup for these devices; `xcrun simctl delete unavailable` is described only '
    + 'in simctl’s own help. A device without its runtime cannot be started, so nothing uses it.',
  action: { kind: 'report', command: 'xcrun simctl delete unavailable' },
  sources: [],
  evidence: `${EVIDENCE}#17-unavailable-simulators-xcrun-simctl-delete-unavailable`,
  roots: () => [],
  find: async (ctx): Promise<RuleOutcome> => {
    // Never /usr/bin/xcrun: without developer tools it asks to install them. simctl from Xcode itself.
    const selected = await ctx.system.runTool(['/usr/bin/xcode-select'], ['-p'], 5_000);
    const candidates = simctlCandidates(selected?.exitCode === 0 ? selected.stdout : null);
    const out = await ctx.system.runTool(candidates, ['list', 'devices', '-j'], 30_000);
    if (out === null) {
      return { status: 'none', reason: 'Xcode is not installed (no simctl in the selected developer folder or /Applications/Xcode.app)' };
    }
    const devices = out.exitCode === 0 ? unavailableDevices(out.stdout) : null;
    if (devices === null) {
      return { status: 'not-checked', reason: 'simctl did not list the simulators' };
    }
    if (devices.length === 0) {
      return { status: 'none', reason: 'Every simulator device has its runtime installed' };
    }
    let bytes = 0;
    let unmeasured = 0;
    for (const device of devices) {
      const size = await deviceBytes(ctx, device.dataPath);
      if (size === null) {
        unmeasured += 1;
      } else {
        bytes += size;
      }
    }
    const shown = devices.slice(0, 10).map((d) => `${d.name} (${d.runtime})`).join(', ');
    return {
      status: 'found',
      candidates: [{
        key: 'unavailable',
        title: plural(devices.length, 'unavailable simulator', 'unavailable simulators'),
        // Unknown when no device could be measured; a lower bound when only some could.
        ...(unmeasured === devices.length ? {} : { bytes }),
        ...(unmeasured > 0 && unmeasured < devices.length ? { bytesPartial: true as const } : {}),
        facts: [
          `simctl lists ${plural(devices.length, 'device', 'devices')} whose runtime is not installed: ${shown}`
          + (devices.length > 10 ? `, and ${formatNumber(devices.length - 10)} more` : ''),
          ...(unmeasured > 0 ? [`The size of ${formatNumber(unmeasured)} could not be measured, so the total may be larger`] : []),
        ],
        blockedBy: [],
      }],
    };
  },
};
