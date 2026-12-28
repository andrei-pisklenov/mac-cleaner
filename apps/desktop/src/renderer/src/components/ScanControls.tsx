import type { JSX } from 'react';

import type { ScanProgress } from '../../../shared/api.ts';
import { progressText, waitingText } from '../model/progress.ts';
import { reportOf } from '../model/scan.ts';
import type { ScanControl, ScanState } from '../model/scan.ts';
import { Icon } from './icons.tsx';

/**
 * The toolbar button: Scan this Mac before the first scan, Scan again after it, Stop scan while
 * one runs. The Overview's is the primary button; on the lists it is a plain one.
 */
export function ScanButton({ scan, primary, testId }: {
  scan: ScanControl;
  primary: boolean;
  testId: string;
}): JSX.Element {
  if (scan.state.kind === 'running') {
    return <button type="button" className="btn" onClick={scan.stop} data-testid="scan-stop">Stop scan</button>;
  }
  return (
    <button type="button" className={primary ? 'btn primary' : 'btn'} onClick={scan.start} data-testid={testId}>
      <Icon name="refresh" size={14} />
      {reportOf(scan.state) === null ? 'Scan this Mac' : 'Scan again'}
    </button>
  );
}

/** The running scan: what it checks now and how far it is. */
export function ScanProgressCard({ progress }: { progress: ScanProgress | null }): JSX.Element {
  return (
    <section className="card" aria-live="polite" data-testid="scan-progress">
      <div className="row-between">
        <div>
          <div className="card-title">{progress?.current ?? 'Starting'}</div>
          <div className="muted small">{`${progressText(progress)} · reading only`}</div>
        </div>
      </div>
      <div
        className="bar"
        role="progressbar"
        aria-label="Scan progress"
        aria-valuemin={0}
        aria-valuemax={progress?.total ?? 1}
        aria-valuenow={progress?.done ?? 0}
      >
        <div style={{ width: `${progress === null ? 2 : Math.max(2, (progress.done / progress.total) * 100)}%` }} />
      </div>
      {progress?.waitingFor != null && (
        <p className="muted small" data-testid="scan-waiting">{waitingText(progress.waitingFor)}</p>
      )}
    </section>
  );
}

/** Why the last scan gave no new results, if it was stopped or failed. */
export function ScanOutcome({ state }: { state: ScanState }): JSX.Element | null {
  if (state.kind === 'cancelled') {
    return <p className="muted">The scan was stopped. Nothing was changed.</p>;
  }
  if (state.kind === 'failed') {
    return <p className="error">{`The scan failed: ${state.message}`}</p>;
  }
  return null;
}

/**
 * A line above a page's results when the last scan was stopped or failed, so a rescan started
 * from that page does not end silently with the earlier results.
 */
export function ScanOutcomeLine({ state }: { state: ScanState }): JSX.Element | null {
  if (state.kind !== 'cancelled' && state.kind !== 'failed') {
    return null;
  }
  return <div className="content scan-outcome"><ScanOutcome state={state} /></div>;
}

/**
 * A list page's body while it has no results: the running scan, or a card that starts one (with
 * the outcome of a scan that was stopped or failed).
 */
export function ListScanState({ scan, title, text }: { scan: ScanControl; title: string; text: string }): JSX.Element {
  return (
    <div className="content">
      {scan.state.kind === 'running'
        ? <ScanProgressCard progress={scan.state.progress} />
        : (
            <>
              <ScanOutcome state={scan.state} />
              <section className="card empty" data-testid="list-empty">
                <h2>{title}</h2>
                <p className="muted">{`${text} Scanning only reads; nothing on your Mac changes.`}</p>
                <button type="button" className="btn primary" onClick={scan.start} data-testid="list-scan-button">
                  <Icon name="refresh" size={14} />
                  Scan this Mac
                </button>
              </section>
            </>
          )}
    </div>
  );
}
