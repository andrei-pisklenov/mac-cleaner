import type { JSX } from 'react';

import type { FullDiskAccess, ScanReportView } from '../../../shared/api.ts';
import { Icon } from '../components/icons.tsx';
import { ScanButton, ScanOutcome, ScanProgressCard } from '../components/ScanControls.tsx';
import { StatsLine } from '../components/StatsBand.tsx';
import { useCleanupStats } from '../hooks/useCleanupStats.ts';
import { formatBytes, formatNumber, formatWhen, plural } from '../model/format.ts';
import { LIST_TITLE } from '../model/lists.ts';
import { overviewTotals } from '../model/overview.ts';
import type { ScanControl } from '../model/scan.ts';

export function Overview({ fullDiskAccess, scan, report, onOpenList, onOpenSettings, onOpenHistory, thresholdDays }: {
  /** The latest check; undefined while it is read. */
  fullDiskAccess: FullDiskAccess | undefined;
  scan: ScanControl;
  /** The last report without the items removed since, as the sidebar counts them; null before the first scan. */
  report: ScanReportView | null;
  onOpenList: (list: 'safe' | 'review' | 'apps') => void;
  thresholdDays: number;
  onOpenSettings: () => void;
  onOpenHistory: () => void;
}): JSX.Element {
  const { state } = scan;
  // Reloaded after every scan: removals happen between scans.
  const stats = useCleanupStats(state.kind);
  const running = state.kind === 'running';
  const totals = report === null ? null : overviewTotals(report, thresholdDays);

  return (
    <main className="main">
      <header className="toolbar">
        <div>
          <h1>Overview</h1>
          <p className="sub">
            {report === null
              ? 'Scanning only reads. Nothing on your Mac changes.'
              : `Last scan ${formatWhen(report.finishedAt)} · ${formatNumber(report.durationMs / 1000, { digits: 1 })} s · nothing was changed`}
          </p>
        </div>
        <div className="grow" />
        <ScanButton scan={scan} primary testId="scan-button" />
      </header>

      <div className="content">
        {fullDiskAccess === 'denied' && (
          <div className="banner info">
            <Icon name="info" />
            <div className="grow">
              <strong>Some places can’t be checked yet.</strong>
              {' '}
              macOS hides iPhone backups, the Trash and many app containers until you allow Full Disk Access.
            </div>
            <button type="button" className="btn sm" onClick={onOpenSettings}>Open System Settings</button>
          </div>
        )}

        {state.kind === 'running' && <ScanProgressCard progress={state.progress} />}

        <StatsLine stats={stats} onOpen={onOpenHistory} />

        <ScanOutcome state={state} />

        {report === null && !running && (
          <section className="card empty">
            <span className="tile big tone-safe"><Icon name="safe" size={22} /></span>
            <h2>Find what you no longer need</h2>
            <p className="muted">
              The scan checks caches and downloads that tools and apps rebuild by themselves, explains each one and
              links to the documentation that proves it. Nothing changes until you choose items and confirm: Safe items
              go to the Trash or to quarantine (or are deleted for good with their own button), items that need review
              go to quarantine or the Trash and are never deleted for good from their list.
            </p>
          </section>
        )}

        {report !== null && totals !== null && (
          <>
            <div className="cards">
              <button type="button" className="card link-card" onClick={() => { onOpenList('safe'); }}>
                <span className="card-head"><span className="tile tone-safe"><Icon name="safe" /></span>{LIST_TITLE.safe}</span>
                <span className="big-number num">{formatBytes(totals.safe.bytes)}</span>
                <span className="muted small">
                  {`${formatBytes(totals.safe.readyBytes)} ready now`}
                  {totals.safe.waiting > 0 ? ` · ${plural(totals.safe.waiting, 'item waits', 'items wait')} for an app to quit` : ''}
                  {totals.safe.reportBytes > 0 ? ` · ${formatBytes(totals.safe.reportBytes)} in the Trash, emptied in Finder` : ''}
                </span>
              </button>
              <button type="button" className="card link-card" onClick={() => { onOpenList('review'); }}>
                <span className="card-head"><span className="tile tone-review"><Icon name="review" /></span>{LIST_TITLE.review}</span>
                <span className="big-number num">{formatBytes(totals.review.bytes)}</span>
                <span className="muted small">
                  {`${formatBytes(totals.review.bytes - totals.review.reportBytes)} you can choose`}
                  {totals.review.reportBytes > 0 ? ` · ${formatBytes(totals.review.reportBytes)} shown only, for you to remove yourself` : ''}
                </span>
              </button>
              <button type="button" className="card link-card" onClick={() => { onOpenList('apps'); }}>
                <span className="card-head"><span className="tile tone-apps"><Icon name="apps" /></span>Unused apps</span>
                <span className="big-number num">{formatBytes(totals.apps.unusedBytes)}</span>
                <span className="muted small">
                  {`${plural(totals.apps.unused, 'app', 'apps')} not opened for ${formatNumber(thresholdDays)}+ days, with their data`}
                  {totals.apps.unknown > 0 ? ` · ${plural(totals.apps.unknown, 'app has', 'apps have')} no known last use` : ''}
                </span>
              </button>
            </div>

            {(report.notChecked.length > 0 || report.errors.length > 0) && (
              <section className="card">
                <h2 className="card-title">Not checked</h2>
                <ul className="plain-list">
                  {report.notChecked.map((p) => <li key={`${p.ruleId}:${p.message}`}><strong>{p.ruleTitle}</strong>{` · ${p.message}`}</li>)}
                  {report.errors.map((p) => <li key={`${p.ruleId}:${p.message}`} className="error"><strong>{p.ruleTitle}</strong>{` · ${p.message}`}</li>)}
                </ul>
              </section>
            )}

            {report.nothingFound.length > 0 && (
              <details className="card">
                <summary>{`Checked, nothing found (${formatNumber(report.nothingFound.length)})`}</summary>
                <ul className="plain-list">
                  {report.nothingFound.map((p) => <li key={p.ruleId}><strong>{p.ruleTitle}</strong>{` · ${p.message}`}</li>)}
                </ul>
              </details>
            )}
          </>
        )}
      </div>
    </main>
  );
}
