import { useState } from 'react';

import type { ListName } from '../../../shared/api.ts';
import type { SectionKey } from '../model/sections.ts';

type Folds = Record<ListName, ReadonlySet<SectionKey>>;

interface FoldsControl {
  /** The sections the user closed in each list. */
  folds: Folds;
  /** Opens a list's section when it is closed, and closes it when it is open. */
  toggleFold: (list: ListName) => (key: SectionKey) => void;
  /** Opens a list's section (Large folders opening an item in it). */
  openFold: (list: ListName, key: SectionKey) => void;
}

/**
 * Which sections of each findings list the user closed, kept while the app runs, across page
 * changes and scans; every section starts open, also after a restart.
 */
export function useFolds(): FoldsControl {
  const [folds, setFolds] = useState<Folds>({ safe: new Set(), review: new Set(), system: new Set() });
  const toggleFold = (list: ListName) => (key: SectionKey): void => {
    setFolds((current) => {
      const next = new Set(current[list]);
      if (!next.delete(key)) {
        next.add(key);
      }
      return { ...current, [list]: next };
    });
  };
  const openFold = (list: ListName, key: SectionKey): void => {
    setFolds((current) => {
      if (!current[list].has(key)) {
        return current;
      }
      const next = new Set(current[list]);
      next.delete(key);
      return { ...current, [list]: next };
    });
  };
  return { folds, toggleFold, openFold };
}
