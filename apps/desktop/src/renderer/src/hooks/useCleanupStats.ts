import { useEffect, useState } from 'react';

import type { CleanupStatsView } from '../../../shared/api.ts';

/** Loads the statistics, and again whenever `reloadKey` changes; null while loading. */
export function useCleanupStats(reloadKey?: unknown): CleanupStatsView | null {
  const [stats, setStats] = useState<CleanupStatsView | null>(null);
  useEffect(() => {
    let live = true;
    void window.macCleaner.stats().then((s) => {
      if (live) {
        setStats(s);
      }
    }).catch(() => undefined);
    return () => {
      live = false;
    };
  }, [reloadKey]);
  return stats;
}
