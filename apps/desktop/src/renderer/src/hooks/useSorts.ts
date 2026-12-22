import { useState } from 'react';

import type { ListName } from '../../../shared/api.ts';
import { DEFAULT_SORT, nextSort } from '../model/dates.ts';
import type { Sort, SortKey } from '../model/dates.ts';

/** The lists that can be ordered: the three finding lists and Large folders. */
type SortedList = ListName | 'large';

interface SortsControl {
  /** Each list's order. */
  sorts: Record<SortedList, Sort>;
  /** What a click on one of a list's column headers does. */
  sortBy: (list: SortedList) => (key: SortKey) => void;
}

/** Each list's order, kept while the app runs; every list starts largest first. */
export function useSorts(): SortsControl {
  const [sorts, setSorts] = useState<Record<SortedList, Sort>>({
    safe: DEFAULT_SORT,
    review: DEFAULT_SORT,
    system: DEFAULT_SORT,
    large: DEFAULT_SORT,
  });
  const sortBy = (list: SortedList) => (key: SortKey): void => {
    setSorts((current) => ({ ...current, [list]: nextSort(current[list], key) }));
  };
  return { sorts, sortBy };
}
