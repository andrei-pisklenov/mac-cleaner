// What every command gets: everything the CLI touches comes in through CliEnv, so tests run every
// command on a fake home with a fake removal module. main.ts builds the real environment.
import type { AppEntry, ExclusionsRead, Rule, ScanContext, ScanRunner } from '@mac-cleaner/core';

import type { RemovalPort } from './removal-port.ts';
import type { Thresholds } from './thresholds.ts';

export interface CliEnv {
  home: string;
  uid: number;
  now: () => Date;
  /**
   * A new scan context for this home, with a new system probe: called once per scan and once per
   * removal. Commands that scan pass the inactivity thresholds; the others (quarantine, restore,
   * stats) need only the home folder and the probe, and leave them out.
   */
  scanContext: (thresholds?: Thresholds) => ScanContext;
  rules: readonly Rule[];
  rulesVersion: number;
  /**
   * Scans, and runs the rules again before a removal, in a process of its own (main.ts), which a folder
   * macOS never answers for cannot hold up for good. Tests leave it out: they scan in this process.
   */
  runner?: ScanRunner;
  /** The installed apps, when there is no runner. */
  listApps: (ctx: ScanContext) => Promise<AppEntry[]>;
  /** "Never suggest this" from the app's settings file; they hide findings everywhere here. */
  exclusions: () => Promise<ExclusionsRead>;
  removal: RemovalPort;
  /** How a person runs the CLI, for hints: `yarn mac-cleaner`. */
  cli: string;
  out: (text: string) => void;
  err: (text: string) => void;
}

export const EXIT = { ok: 0, scanErrors: 1, usage: 2, refused: 3, root: 4, internal: 5 } as const;
