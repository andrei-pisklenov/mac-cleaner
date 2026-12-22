import type { JSX } from 'react';

import type { CleanupStatsView, ListName } from '../../../shared/api.ts';
import { dateFormat, formatBytes, formatDate, plural } from '../model/format.ts';
import { LIST_TITLE, LIST_TONE } from '../model/lists.ts';
import { Icon } from './icons.tsx';

/** The lists deletions are counted by; older log lines may not say theirs. */
const LIST_LABEL: Record<ListName | 'unknown', { label: string; tone: string }> = {
  safe: { label: LIST_TITLE.safe, tone: LIST_TONE.safe },
  review: { label: LIST_TITLE.review, tone: LIST_TONE.review },
  system: { label: LIST_TITLE.system, tone: LIST_TONE.system },
  unknown: { label: 'Unknown list', tone: 'plain' },
};

const MONTH: Intl.DateTimeFormatOptions = { month: 'short' };
const MONTH_YEAR: Intl.DateTimeFormatOptions = { month: 'long', year: 'numeric' };

function monthDate(month: string): Date {
  const [year, m] = month.split('-').map(Number);
  return new Date(year ?? 1970, (m ?? 1) - 1, 1);
}

export function hasActivity(stats: CleanupStatsView): boolean {
  return stats.freed.allTime.items + stats.held.items + stats.trash.allTime.items + stats.restored.items > 0;
}

function MonthChart({ months }: { months: CleanupStatsView['months'] }): JSX.Element {
  const max = Math.max(1, ...months.map((m) => m.freedBytes + m.trashBytes));
  const anyTrash = months.some((m) => m.trashBytes > 0);
  return (
    <div className="stats-chart-wrap">
      <div className="stats-chart" role="list" aria-label="Deleted per month, last 12 months">
        {months.map((m) => {
          const label = `${dateFormat(MONTH_YEAR).format(monthDate(m.month))}: ${formatBytes(m.freedBytes)} deleted`
            + (m.trashBytes > 0 ? `, ${formatBytes(m.trashBytes)} moved to the Trash` : '');
          return (
            <div key={m.month} className="stats-col" role="listitem" aria-label={label} title={label}>
              <div className="stats-stack">
                {m.trashBytes > 0 && <div className="stats-bar trash" style={{ height: `${(m.trashBytes / max) * 100}%` }} />}
                {m.freedBytes > 0 && <div className="stats-bar freed" style={{ height: `${(m.freedBytes / max) * 100}%` }} />}
              </div>
              <span className="stats-month muted">{dateFormat(MONTH).format(monthDate(m.month))}</span>
            </div>
          );
        })}
      </div>
      <div className="stats-legend small muted">
        <span><span className="stats-key freed" />Deleted</span>
        {anyTrash && <span><span className="stats-key trash" />Moved to the Trash</span>}
      </div>
    </div>
  );
}

/** How the deleted items went, as the line under Deleted says it. */
const FREED_HOW: Record<CleanupStatsView['freedBy'][number]['how'], string> = {
  retention: 'after its time in quarantine',
  chosen: 'deleted for good by you',
  permanent: 'deleted right away',
  tool: 'by the tools\' own commands',
  unknown: 'earlier, not recorded how',
};

/** The summary band at the top of History. */
export function StatsBand({ stats }: { stats: CleanupStatsView }): JSX.Element {
  const freedTotal = stats.freed.allTime.bytes;
  const showTrash = stats.trash.allTime.items > 0;
  return (
    <section className="card stats-band" aria-label="Space cleaned">
      <div className="stats-tiles">
        <div className="stats-tile">
          <span className="card-head"><span className="tile tone-safe"><Icon name="safe" /></span>Deleted</span>
          <span className="big-number num">{formatBytes(freedTotal)}</span>
          <span className="muted small num">
            {`${formatBytes(stats.freed.thisMonth.bytes)} this month · ${plural(stats.freed.allTime.items, 'item', 'items')} in all`}
          </span>
          {stats.freedBy.length > 1 && (
            <span className="muted small num">
              {stats.freedBy.map((entry) => `${formatBytes(entry.bytes)} ${FREED_HOW[entry.how]}`).join(' · ')}
            </span>
          )}
        </div>
        <div className="stats-tile">
          <span className="card-head"><span className="tile"><Icon name="quarantine" /></span>Held in quarantine</span>
          <span className="mid-number num">{formatBytes(stats.held.bytes)}</span>
          <span className="muted small">Still uses its space until it is deleted for good or its time is up</span>
        </div>
        {showTrash && (
          <div className="stats-tile">
            <span className="card-head"><span className="tile tone-review"><Icon name="review" /></span>Moved to the Trash</span>
            <span className="mid-number num">{formatBytes(stats.trash.allTime.bytes)}</span>
            <span className="muted small">Its space comes back only when you empty the Trash; the app cannot see that</span>
          </div>
        )}
      </div>

      {stats.snapshotHold !== null && (
        <div className="banner info">
          <Icon name="info" />
          <div>
            <strong>{`A Time Machine snapshot from ${formatDate(stats.snapshotHold.since)} may still keep up to ${formatBytes(stats.snapshotHold.bytes)} of this on your disk.`}</strong>
            {' macOS gives that space back after the next Time Machine backup, or when it removes the snapshot; until then, Time Machine can restore those files. So your free space can be lower than what Mac Cleaner deleted.'}
          </div>
        </div>
      )}
      {stats.measured.items > 0 && (
        <p className="muted small num">
          {`Measured for ${plural(stats.measured.items, 'deletion', 'deletions')}: ${formatBytes(stats.measured.deletedBytes)} deleted, `
            + `macOS reported about ${formatBytes(Math.max(0, stats.measured.freeGainBytes))} more free space right afterwards.`}
        </p>
      )}

      {stats.months.some((m) => m.freedBytes + m.trashBytes > 0) && <MonthChart months={stats.months} />}

      {freedTotal > 0 && (
        <div className="stats-breakdowns">
          <div>
            <h3 className="stats-heading">Deleted by list</h3>
            <ul className="stats-rows">
              {stats.byList.map((entry) => (
                <li key={entry.list}>
                  <span className={`chip ${LIST_LABEL[entry.list].tone}`}>{LIST_LABEL[entry.list].label}</span>
                  <span className="grow stats-share"><span style={{ width: `${(entry.bytes / freedTotal) * 100}%` }} /></span>
                  <span className="num strong">{formatBytes(entry.bytes)}</span>
                </li>
              ))}
            </ul>
          </div>
          <div>
            <h3 className="stats-heading">Deleted by category</h3>
            <ul className="stats-rows">
              {stats.byCategory.map((category) => (
                <li key={category.category}>
                  <span className="grow">
                    <strong>{category.title}</strong>
                    <br />
                    <span className="muted small">
                      {category.rules.slice(0, 3).map((r) => `${r.title} ${formatBytes(r.bytes)}`).join(' · ')}
                      {category.rules.length > 3 ? ` · ${plural(category.rules.length - 3, 'more rule', 'more rules')}` : ''}
                    </span>
                  </span>
                  <span className="num strong">{formatBytes(category.bytes)}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}

      <p className="muted small">
        {'Counted on this Mac from the quarantine records and the action log; nothing is sent anywhere. '}
        {stats.restored.items > 0 ? `${plural(stats.restored.items, 'restored item is', 'restored items are')} not counted. ` : ''}
        {stats.damagedLogLines > 0 ? `${plural(stats.damagedLogLines, 'damaged log line was', 'damaged log lines were')} skipped.` : ''}
      </p>
    </section>
  );
}

/** One line on the Overview, when anything has been cleaned. */
export function StatsLine({ stats, onOpen }: {
  stats: CleanupStatsView | null;
  onOpen: () => void;
}): JSX.Element | null {
  if (stats === null || !hasActivity(stats)) {
    return null;
  }
  const parts = [`Mac Cleaner has deleted ${formatBytes(stats.freed.allTime.bytes)} so far`];
  if (stats.held.bytes > 0) {
    parts.push(`${formatBytes(stats.held.bytes)} held in quarantine`);
  }
  if (stats.trash.allTime.bytes > 0) {
    parts.push(`${formatBytes(stats.trash.allTime.bytes)} moved to the Trash`);
  }
  return (
    <button type="button" className="stats-line" onClick={onOpen} data-testid="stats-line">
      <Icon name="history" size={14} />
      <span className="num">{parts.join(' · ')}</span>
      <span className="link">See history</span>
    </button>
  );
}
