import { useEffect, useRef, useState } from 'react';

import type { ExclusionTargetView, ExclusionView, ScanReportView } from '../../../shared/api.ts';

interface ExclusionsControl {
  /** "Never suggest this" entries; null until read. */
  exclusions: ExclusionView[] | null;
  /** Shown after hiding something, with a way back; null when there is nothing to show. */
  hiddenNotice: ExclusionTargetView | null;
  exclude: (target: ExclusionTargetView) => void;
  unexclude: (target: ExclusionTargetView) => void;
  dismissNotice: () => void;
}

/**
 * "Never suggest this": the hidden items, read at start and again whenever Settings opens (a failed
 * save or another window could have changed them; the command line never does). Hiding or
 * suggesting again filters the scan anew in the main process; `onReport` gets that report.
 */
export function useExclusions({ settingsOpen, onReport, onError }: {
  settingsOpen: boolean;
  onReport: (report: ScanReportView) => void;
  onError: (message: string) => void;
}): ExclusionsControl {
  const [exclusions, setExclusions] = useState<ExclusionView[] | null>(null);
  const [hiddenNotice, setHiddenNotice] = useState<ExclusionTargetView | null>(null);
  const reportError = useRef(onError);
  useEffect(() => {
    reportError.current = onError;
  });

  useEffect(() => {
    void window.macCleaner.exclusions().then(setExclusions).catch((error: unknown) => {
      reportError.current(`Your hidden items could not be read: ${String(error)}`);
    });
  }, []);

  useEffect(() => {
    if (settingsOpen) {
      void window.macCleaner.exclusions().then(setExclusions).catch(() => undefined);
    }
  }, [settingsOpen]);

  const exclude = (target: ExclusionTargetView): void => {
    void window.macCleaner.addExclusion(target).then((change) => {
      setExclusions(change.exclusions);
      if (change.report !== null) {
        onReport(change.report);
      }
      setHiddenNotice(target);
    }).catch((error: unknown) => {
      onError(`It could not be hidden: ${String(error)}`);
    });
  };

  const unexclude = (target: ExclusionTargetView): void => {
    void window.macCleaner.removeExclusion(target).then((change) => {
      setExclusions(change.exclusions);
      if (change.report !== null) {
        onReport(change.report);
      }
      setHiddenNotice(null);
    }).catch((error: unknown) => {
      onError(`It could not be suggested again: ${String(error)}`);
    });
  };

  const dismissNotice = (): void => {
    setHiddenNotice(null);
  };

  return { exclusions, hiddenNotice, exclude, unexclude, dismissNotice };
}
