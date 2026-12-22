import path from 'node:path';

import { dockerCountText, dockerDfRow, dockerSizeText } from '../shared/docker-df.ts';
import { EVIDENCE } from '../sources.ts';
import type { Rule } from '../types.ts';

export const dockerBuildCache: Rule = {
  id: 'docker/build-cache',
  // 2: only a Docker on this Mac (a unix:// socket) is asked and pruned, never a remote context.
  version: 2,
  list: 'safe',
  title: 'Docker build cache',
  why: 'Layers Docker kept to speed up builds that no image or container uses. Docker removes them '
    + 'itself with "docker builder prune".',
  after: 'The next builds run every step again and are slower until the cache is warm. Docker cannot move '
    + 'these to quarantine, so they are deleted for good.',
  action: { kind: 'command', tool: ['docker'], args: ['builder', 'prune', '--all', '--force'], permanent: true },
  sources: [
    { kind: 'official', title: 'docker builder prune | Docker Docs', url: 'https://docs.docker.com/reference/cli/docker/builder/prune/' },
    { kind: 'official', title: 'Garbage collection | Docker Docs', url: 'https://docs.docker.com/build/cache/garbage-collection/' },
  ],
  evidence: `${EVIDENCE}#9-docker-build-cache-docker-builder-prune`,
  roots: () => [],
  // The build cache lives in the virtual disk of the Docker engine (Docker Desktop's container,
  // Colima's folder) and in ~/.docker (buildx). Only Docker may change them: a custom rule must not move them.
  claims: (ctx) => [
    path.join(ctx.home, 'Library', 'Containers', 'com.docker.docker'),
    path.join(ctx.home, '.docker'),
    path.join(ctx.home, '.colima'),
  ],
  find: async (ctx) => {
    const found = await dockerDfRow(ctx, 'Build Cache', 'build cache');
    if (found.status !== 'ok') {
      return found;
    }
    const { row, bytes, host } = found;
    if (bytes === 0) {
      return { status: 'none', reason: 'Docker reports no unused build cache' };
    }
    return {
      status: 'found',
      candidates: [{
        key: 'build-cache',
        bytes,
        dockerHost: host,
        facts: [
          `Reported by docker system df: ${dockerCountText(row.TotalCount)} cache entries, ${dockerCountText(row.Active)} in use`,
          `${dockerSizeText(row.Reclaimable)} of ${dockerSizeText(row.Size)} can be reclaimed`,
        ],
        blockedBy: [],
      }],
    };
  },
};
