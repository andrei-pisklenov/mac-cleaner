import { useEffect, useMemo, useState } from 'react';

import type { ScanReportView } from '../../../shared/api.ts';
import { isSelectable } from '../model/findings.ts';
import { mergeNotes } from '../model/removalResult.ts';
import type { StayNote } from '../model/removalResult.ts';
import { reportOf } from '../model/scan.ts';
import type { ScanControl, ScanState } from '../model/scan.ts';

interface ScanResults {
  /** The one scan, for every page that can start or stop it. */
  scan: ScanControl;
  /** The last report without the items removed since; null before the first scan. */
  report: ScanReportView | null;
  /** Ticked findings, across the lists. */
  checked: ReadonlySet<string>;
  setChecked: (update: (current: Set<string>) => Set<string>) => void;
  /** What a removal since the scan left on an item's row (skipped or not finished), by ID, until the next scan. */
  skipped: ReadonlyMap<string, StayNote>;
  /** Items that left their place (findings or apps): the lists drop them until the next scan. */
  markRemoved: (ids: readonly string[]) => void;
  /**
   * Items a removal left in place (skipped, or failed partway), with their note: they stay in the
   * list, unticked, with the note on their row; ticking one again tries it again.
   */
  markSkipped: (notes: ReadonlyMap<string, StayNote>) => void;
  /** Items Undo put back: the lists show them again. */
  markRestored: (ids: readonly string[]) => void;
  /** The same report filtered again by the main process (after an exclusion changed). */
  replaceReport: (report: ScanReportView) => void;
}

/** The same scan state with the report filtered again (after an exclusion changed). */
function withReport(state: ScanState, report: ScanReportView): ScanState {
  switch (state.kind) {
    case 'done':
      return { kind: 'done', report };
    case 'cancelled':
    case 'failed':
      return state.previous === null ? state : { ...state, previous: report };
    default:
      return state;
  }
}

/** Safe items that can be moved now start selected; nothing in Needs review does. */
function initialSelection(report: ScanReportView): Set<string> {
  // Tool commands (Docker build cache) are never selected: each runs on its own from its details.
  return new Set(report.findings.filter((f) => f.list === 'safe' && isSelectable(f)).map((f) => f.id));
}

/**
 * The app's one scan and what the user did with its results. `alert` shows a problem that belongs
 * to no page (null clears it when a new scan starts).
 */
export function useScan(alert: (message: string | null) => void): ScanResults {
  const [state, setState] = useState<ScanState>({ kind: 'idle' });
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const [removed, setRemoved] = useState<Set<string>>(new Set());
  const [skipped, setSkipped] = useState<ReadonlyMap<string, StayNote>>(new Map());

  useEffect(() => window.macCleaner.onScanProgress((progress) => {
    setState((current) => (current.kind === 'running' ? { kind: 'running', progress } : current));
  }), []);

  const start = (): void => {
    const before = state;
    // One scan at a time: every page has a scan button, but only one scan runs.
    if (before.kind === 'running') {
      return;
    }
    const previous = reportOf(before);
    alert(null);
    setState({ kind: 'running', progress: null });
    void window.macCleaner.scan().then((result) => {
      switch (result.status) {
        case 'done':
          setState({ kind: 'done', report: result.report });
          setChecked(initialSelection(result.report));
          setRemoved(new Set());
          setSkipped(new Map());
          break;
        case 'cancelled':
          setState({ kind: 'cancelled', previous });
          break;
        case 'busy':
          // Another scan runs already (started before a reload of the window), or Large folders is
          // measuring: keep what was shown.
          setState(before);
          alert('Another scan or a Large folders measurement is still running. Try again when it has finished.');
          break;
        case 'failed':
          setState({ kind: 'failed', message: result.message, previous });
          break;
      }
    }).catch((error: unknown) => {
      // Never stay on "running": go back to what was shown and say what happened.
      setState(before);
      alert(`The scan could not run: ${String(error)}`);
    });
  };

  // Items removed since the scan leave the lists right away; the next scan has fresh numbers.
  const fullReport = reportOf(state);
  const report = useMemo<ScanReportView | null>(() => (fullReport === null
    ? null
    : {
        ...fullReport,
        findings: fullReport.findings.filter((f) => !removed.has(f.id)),
        apps: fullReport.apps.filter((a) => !removed.has(a.id)),
      }), [fullReport, removed]);

  return {
    scan: { state, start, stop: () => { void window.macCleaner.cancelScan(); } },
    report,
    checked,
    setChecked,
    skipped,
    markRemoved: (ids) => {
      setRemoved((current) => new Set([...current, ...ids]));
      setChecked((current) => new Set([...current].filter((id) => !ids.includes(id))));
      // An item skipped before and moved now: an Undo brings it back without the old note.
      setSkipped((current) => new Map([...current].filter(([id]) => !ids.includes(id))));
    },
    markSkipped: (notes) => {
      setSkipped((current) => mergeNotes(current, notes));
      setChecked((current) => new Set([...current].filter((id) => !notes.has(id))));
    },
    markRestored: (ids) => {
      setRemoved((current) => new Set([...current].filter((id) => !ids.includes(id))));
    },
    replaceReport: (next) => {
      setState((current) => withReport(current, next));
    },
  };
}
