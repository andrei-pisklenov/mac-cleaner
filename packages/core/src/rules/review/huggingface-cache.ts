import { readdir } from 'node:fs/promises';
import path from 'node:path';

import { formatNumber } from '../../format.ts';
import { blockWhileRunning, isRealFolder, perScan, resolveToolLocation, shortList } from '../helpers.ts';
import { EVIDENCE } from '../sources.ts';
import type { Candidate, Rule } from '../types.ts';

const MANAGE_CACHE = {
  kind: 'official' as const,
  title: 'Manage huggingface_hub cache-system | Hugging Face',
  url: 'https://huggingface.co/docs/huggingface_hub/guides/manage-cache',
};

// HF_HOME also holds the user's access token, so the rule may only use these subfolders.
const location = perScan((ctx) => resolveToolLocation(ctx, {
  configured: [{ value: ctx.env['HF_HOME'] ?? null, origin: 'HF_HOME' }],
  fallback: '~/.cache/huggingface',
  markers: ['hub', 'xet', 'token', 'assets'],
}));

/** "models--BAAI--bge-m3" → "BAAI/bge-m3". */
export function repoName(folder: string): string | null {
  const match = /^(models|datasets|spaces)--(.+)$/.exec(folder);
  return match?.[2]?.replace(/--/g, '/') ?? null;
}

export const huggingfaceCache: Rule = {
  id: 'ml-models/huggingface',
  // 2: a hub or xet folder that cannot be listed is "not checked", not an error.
  version: 2,
  list: 'review',
  title: 'Hugging Face cache',
  why: 'Models and files that tools downloaded from Hugging Face. They can be downloaded again; Hugging Face '
    + 'never deletes them by itself.',
  after: 'A tool that needs a model downloads it again, which can be many GB.',
  risk: 'Getting large models back takes time, and tools that work offline fail until then. Your Hugging Face '
    + 'login token is in the same folder and is never touched.',
  action: { kind: 'quarantine' },
  sources: [
    MANAGE_CACHE,
    {
      kind: 'official',
      title: 'Environment variables | Hugging Face',
      url: 'https://huggingface.co/docs/huggingface_hub/package_reference/environment_variables',
    },
  ],
  evidence: `${EVIDENCE}#18-hugging-face-hub-cache-cachehuggingface`,
  roots: async (ctx) => [(await location(ctx)).path],
  find: async (ctx) => {
    const { path: home, facts } = await location(ctx);
    if (!(await isRealFolder(home))) {
      return { status: 'none', reason: 'No Hugging Face folder' };
    }
    const blockedBy = await blockWhileRunning(ctx, 'a Hugging Face download', (p) => /huggingface|(^|\/)hf\s+download/.test(p.commandLine));
    const candidates: Candidate[] = [];

    const hub = path.join(home, 'hub');
    if (await isRealFolder(hub)) {
      let entries: string[];
      try {
        entries = await readdir(hub);
      } catch {
        return { status: 'not-checked', reason: 'The Hugging Face hub folder could not be read' };
      }
      const repos = entries.map(repoName).filter((name): name is string => name !== null);
      if (repos.length > 0) {
        candidates.push({
          key: path.relative(ctx.home, hub),
          title: 'Hugging Face models',
          path: hub,
          facts: [...facts, `${formatNumber(repos.length)} cached: ${shortList(repos, 5)}`],
          blockedBy,
        });
      }
    }
    const xet = path.join(home, 'xet');
    let xetEntries: string[] = [];
    if (await isRealFolder(xet)) {
      try {
        xetEntries = await readdir(xet);
      } catch {
        return { status: 'not-checked', reason: 'The Hugging Face xet folder could not be read' };
      }
    }
    if (xetEntries.length > 0) {
      candidates.push({
        key: path.relative(ctx.home, xet),
        title: 'Hugging Face download cache (xet)',
        path: xet,
        facts: [...facts, 'Hugging Face’s docs say to remove this folder entirely if space is needed'],
        blockedBy,
      });
    }
    return candidates.length === 0
      ? { status: 'none', reason: 'No cached Hugging Face models' }
      : { status: 'found', candidates };
  },
};
