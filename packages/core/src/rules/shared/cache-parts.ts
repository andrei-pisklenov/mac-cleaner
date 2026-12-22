import { readdir } from 'node:fs/promises';
import path from 'node:path';

import { expandHome, tildify } from '../../paths.ts';
import type { ProcessInfo } from '../../system/probe.ts';
import { blockWhileRunning, hasAnyMarker, isRealFolder, perScan, resolveToolLocation } from '../helpers.ts';
import type { Candidate, Rule, RuleOutcome, ScanContext } from '../types.ts';

/** One cache part of a tool folder, by its path inside that folder (`cache/repositories`). */
export interface CachePart {
  name: string;
  title: string;
}

/**
 * A rule for a tool folder in `~/Library/Caches` that holds more than a cache (Poetry's
 * environments, Deno's web storage): it offers only the named cache parts, and it claims the
 * whole folder, at the default place and at a configured one, so `app-caches/unnamed` never
 * offers it whole.
 */
export function cachePartsRule(options: {
  id: string;
  /** Bumped when what the rule matches or does changes. */
  version: number;
  title: string;
  why: string;
  after: string;
  risk: string;
  sources: Rule['sources'];
  evidence: string;
  /** The documented default, for example `~/Library/Caches/pypoetry`. */
  defaultFolder: string;
  /** Where the user may have moved it (environment variable, config file). */
  configured: (ctx: ScanContext) => Promise<{ value: string | null; origin: string }[]>;
  /** Entries of which at least one must be present for the folder to count as the tool's. */
  markers: readonly string[];
  parts: readonly CachePart[];
  /** What is never offered, shown as a fact ("Your environments in virtualenvs are left alone"). */
  keeps: string;
  toolLabel: string;
  isTool: (proc: ProcessInfo) => boolean;
}): Rule {
  const location = perScan(async (ctx: ScanContext) => resolveToolLocation(ctx, {
    configured: await options.configured(ctx),
    fallback: options.defaultFolder,
    markers: options.markers,
  }));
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
    evidence: options.evidence,
    roots: async (ctx) => [(await location(ctx)).path],
    // The default folder too: with the cache moved elsewhere, the old folder still holds user data.
    claims: async (ctx) => [...new Set([expandHome(options.defaultFolder, ctx.home), (await location(ctx)).path])],
    find: async (ctx): Promise<RuleOutcome> => {
      const { path: base, facts } = await location(ctx);
      if (!(await isRealFolder(base))) {
        return { status: 'none', reason: `No ${options.toolLabel} folder` };
      }
      if (!(await hasAnyMarker(base, options.markers))) {
        return { status: 'none', reason: `The folder does not look like ${options.toolLabel}'s, so it was left alone` };
      }
      const blockedBy = await blockWhileRunning(ctx, options.toolLabel, options.isTool);
      const group = { key: path.relative(ctx.home, base) || base, title: options.title, path: base };
      const candidates: Candidate[] = [];
      for (const part of options.parts) {
        const target = await realPart(base, part.name);
        if (target === null) {
          continue;
        }
        candidates.push({
          key: path.relative(ctx.home, target) || target,
          title: part.title,
          path: target,
          facts: [...facts, `${part.name} in ${tildify(base, ctx.home)}`, options.keeps],
          blockedBy,
          group,
        });
      }
      return candidates.length > 0
        ? { status: 'found', candidates }
        : { status: 'none', reason: `${options.toolLabel}'s folder holds no cache parts with files` };
    },
  };
}

/**
 * The part's path when every folder on the way is a real folder (no symbolic link) and the part
 * is not empty; otherwise null.
 */
async function realPart(base: string, name: string): Promise<string | null> {
  let current = base;
  for (const segment of name.split('/')) {
    current = path.join(current, segment);
    if (!(await isRealFolder(current))) {
      return null;
    }
  }
  try {
    return (await readdir(current)).length > 0 ? current : null;
  } catch {
    return null;
  }
}
