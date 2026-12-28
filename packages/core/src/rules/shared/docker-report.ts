import { formatNumber } from '../../format.ts';
import { EVIDENCE } from '../sources.ts';
import type { CleanupOption, Rule, Source } from '../types.ts';
import { dockerCountText, dockerDfRow, dockerSizeText } from './docker-df.ts';

export const PRUNING: Source = {
  kind: 'official',
  title: 'Prune unused Docker objects | Docker Docs',
  url: 'https://docs.docker.com/engine/manage-resources/pruning/',
};

/**
 * One report-only rule per kind of Docker object. The app never runs these commands: Docker
 * cannot quarantine anything, and images you built or volumes with data cannot be brought back.
 */
export function dockerReportRule(options: {
  id: string;
  version: number;
  title: string;
  dfType: string;
  noun: string;
  cleanup: readonly CleanupOption[];
  /** A warning shown before the commands. */
  cleanupNote?: string;
  why: string;
  after: string;
  risk: string;
  sources: Source[];
}): Rule {
  return {
    id: options.id,
    version: options.version,
    list: 'review',
    title: options.title,
    why: options.why,
    after: options.after,
    risk: options.risk,
    action: { kind: 'report' },
    cleanup: options.cleanup,
    sources: options.sources,
    evidence: `${EVIDENCE}#25-docker-unused-images-stopped-containers-unused-volumes`,
    roots: () => [],
    find: async (ctx) => {
      const found = await dockerDfRow(ctx, options.dfType, options.noun);
      if (found.status !== 'ok') {
        return found;
      }
      const { row, bytes } = found;
      if (bytes === 0) {
        return { status: 'none', reason: `Docker reports nothing to reclaim from ${options.noun}` };
      }
      const total = Number(row.TotalCount ?? Number.NaN);
      const active = Number(row.Active ?? Number.NaN);
      const unused = Number.isNaN(total) || Number.isNaN(active) ? '?' : formatNumber(total - active);
      return {
        status: 'found',
        candidates: [{
          key: options.dfType.toLowerCase().replace(/\s+/g, '-'),
          bytes,
          facts: [
            `Reported by docker system df: ${unused} of ${dockerCountText(row.TotalCount)} ${options.noun} not in use`,
            `${dockerSizeText(row.Reclaimable)} of ${dockerSizeText(row.Size)} can be reclaimed`,
          ],
          cleanup: options.cleanup,
          ...(options.cleanupNote === undefined ? {} : { cleanupNote: options.cleanupNote }),
          blockedBy: [],
        }],
      };
    },
  };
}
