// The app's one scan as the pages see it.
import type { ScanProgress, ScanReportView } from '../../../shared/api.ts';

export type ScanState =
  | { kind: 'idle' }
  | { kind: 'running'; progress: ScanProgress | null }
  | { kind: 'done'; report: ScanReportView }
  | { kind: 'cancelled'; previous: ScanReportView | null }
  | { kind: 'failed'; message: string; previous: ScanReportView | null };

/** The one scan of the app, kept in App: every page that can start or stop it gets this. */
export interface ScanControl {
  state: ScanState;
  start: () => void;
  stop: () => void;
}

export function reportOf(state: ScanState): ScanReportView | null {
  switch (state.kind) {
    case 'done':
      return state.report;
    case 'cancelled':
    case 'failed':
      return state.previous;
    default:
      return null;
  }
}
