import { readdir } from 'node:fs/promises';
import path from 'node:path';

import { formatNumber } from '../../format.ts';
import type { ProcessInfo } from '../../system/probe.ts';
import { blockWhileRunning, folderState, perScan } from '../helpers.ts';

import type { ResolvedLocation } from '../helpers.ts';
import type { ListName, Rule, RuleOutcome, ScanContext } from '../types.ts';

/**
 * What makes a folder this tool's cache: fixed entry names (`markers`), or a test on the entry
 * names (`markerTest`, for example `*.zip`).
 */
type MarkerCheck =
  | { markers: readonly string[]; markerTest?: never }
  | { markerTest: (name: string) => boolean; markers?: never };

/**
 * A rule for one tool-owned cache folder, moved to quarantine as a whole.
 */
export function cacheFolderRule(options: MarkerCheck & {
  id: string;
  /** The rule's own version (see Rule.version): each rule built here is bumped on its own. */
  version: number;
  title: string;
  why: string;
  after: string;
  sources: Rule['sources'];
  evidence: string;
  /** Where the tool keeps its data (the folder the rule may use). */
  location: (ctx: ScanContext) => Promise<ResolvedLocation>;
  /** The candidate inside that location; '' for the location itself. */
  subfolder: string;
  /** What the markers are, in words, for the facts ("npm's index"). */
  markerLabel: string;
  toolLabel: string;
  isTool: (proc: ProcessInfo) => boolean;
  /** Defaults to the Safe list. */
  list?: ListName;
  /** For Review rules: what the user accepts by removing it. */
  risk?: string;
}): Rule {
  const location = perScan(options.location);
  return {
    id: options.id,
    version: options.version,
    list: options.list ?? 'safe',
    title: options.title,
    ...(options.risk === undefined ? {} : { risk: options.risk }),
    why: options.why,
    after: options.after,
    action: { kind: 'quarantine' },
    sources: options.sources,
    evidence: options.evidence,
    // The candidate must lie strictly inside a root: for a whole-folder cache that is its parent.
    roots: async (ctx) => {
      const base = (await location(ctx)).path;
      return [options.subfolder === '' ? path.dirname(base) : base];
    },
    claims: async (ctx) => {
      const base = (await location(ctx)).path;
      return [options.subfolder === '' ? base : path.join(base, options.subfolder)];
    },
    find: async (ctx): Promise<RuleOutcome> => {
      const { path: base, facts } = await location(ctx);
      const target = options.subfolder === '' ? base : path.join(base, options.subfolder);
      const state = await folderState(target);
      if (state === 'unreadable') {
        return { status: 'not-checked', reason: `The ${options.title} folder could not be read` };
      }
      if (state !== 'folder') {
        return { status: 'none', reason: `No ${options.title} folder` };
      }
      let names: string[];
      try {
        names = await readdir(target);
      } catch {
        return { status: 'not-checked', reason: `The ${options.title} folder could not be read` };
      }
      const markerTest = options.markerTest;
      const markers = markerTest === undefined
        ? options.markers.filter((marker) => names.includes(marker))
        : names.filter((name) => markerTest(name));
      if (markers.length === 0) {
        return { status: 'none', reason: `The folder does not contain ${options.markerLabel}, so it was left alone` };
      }
      return {
        status: 'found',
        candidates: [{
          key: path.relative(ctx.home, target) || target,
          path: target,
          facts: [...facts, markerTest === undefined
            ? `Contains ${options.markerLabel} (${markers.join(', ')})`
            : `Contains ${options.markerLabel} (${formatNumber(markers.length)})`],
          blockedBy: await blockWhileRunning(ctx, options.toolLabel, options.isTool),
        }],
      };
    },
  };
}
