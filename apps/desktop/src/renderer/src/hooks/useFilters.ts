import { useState } from 'react';

import { NO_FILTER } from '../model/filters.ts';
import type { FilteredList, ListFilter } from '../model/filters.ts';

interface FiltersControl {
  /** Each list's filter. */
  filters: Record<FilteredList, ListFilter>;
  /** What a change in one of a list's filter pickers does. */
  setFilter: (list: FilteredList) => (filter: ListFilter) => void;
}

/** Each list's age and size filter, kept while the app runs; every list starts unfiltered. */
export function useFilters(): FiltersControl {
  const [filters, setFilters] = useState<Record<FilteredList, ListFilter>>({ safe: NO_FILTER, review: NO_FILTER });
  const setFilter = (list: FilteredList) => (filter: ListFilter): void => {
    setFilters((current) => ({ ...current, [list]: filter }));
  };
  return { filters, setFilter };
}
