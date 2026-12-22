import type { JSX } from 'react';

import type { RemovalProgressView } from '../../../shared/api.ts';
import { formatNumber, plural } from '../model/format.ts';

const PHASE: Record<RemovalProgressView['phase'], string> = {
  checking: 'Checking',
  moving: 'Moving',
  deleting: 'Deleting',
  running: 'Running the tool for',
};

/**
 * Shows that the app is working: a bar that fills item by item, with what it does now. Before the
 * first report and for a single item it slides on its own (a loader); with several items the
 * filled part shimmers between reports, since one large folder gives no finer steps.
 */
export function ProgressBar({ progress, idle }: {
  progress: RemovalProgressView | null;
  /** What to say before the first report, for example "Restoring…". */
  idle: string;
}): JSX.Element {
  const share = progress === null || progress.total === 0 ? 0 : progress.done / progress.total;
  const busy = progress === null || progress.total === 1;
  return (
    <div className="progress-box">
      {/* Indeterminate while busy: no value, so it is not read out as 0%. */}
      <div
        className={`progress${busy ? ' busy' : ''}`}
        role="progressbar"
        aria-label={idle}
        {...(busy ? {} : { 'aria-valuemin': 0, 'aria-valuemax': progress.total, 'aria-valuenow': progress.done })}
      >
        <div style={{ width: `${String(Math.max(share * 100, 4))}%` }} />
      </div>
      <p className="muted small num">
        {progress === null
          ? idle
          : `${PHASE[progress.phase]} ${progress.title} · ${formatNumber(progress.done + 1)} of ${plural(progress.total, 'item', 'items')}`}
      </p>
    </div>
  );
}
