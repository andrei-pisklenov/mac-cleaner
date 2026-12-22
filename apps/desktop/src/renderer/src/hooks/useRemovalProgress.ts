import { useEffect, useState } from 'react';

import type { RemovalProgressView } from '../../../shared/api.ts';

/** The latest progress of a removal or purge, while `active`; null before the first report. */
export function useRemovalProgress(active: boolean): RemovalProgressView | null {
  const [progress, setProgress] = useState<RemovalProgressView | null>(null);
  useEffect(() => {
    if (!active) {
      return undefined;
    }
    const unsubscribe = window.macCleaner.onRemovalProgress(setProgress);
    return () => {
      unsubscribe();
      // The next run starts without the last run's numbers.
      setProgress(null);
    };
  }, [active]);
  return active ? progress : null;
}
