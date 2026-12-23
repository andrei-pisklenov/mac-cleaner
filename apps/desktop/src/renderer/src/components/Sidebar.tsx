import type { JSX } from 'react';

import type { DiskSpace, HeldSpace, ListName, ScanReportView } from '../../../shared/api.ts';
import { appStatus } from '../model/apps.ts';
import { diskLines, purgeableBytes, quarantineTitle, trashTitle } from '../model/disk.ts';
import { totalBytes } from '../model/findings.ts';
import { formatBytes, formatNumber } from '../model/format.ts';
import { LIST_TITLE, LIST_TONE } from '../model/lists.ts';
import { Icon } from './icons.tsx';
import type { IconName } from './icons.tsx';

export type View = 'overview' | 'safe' | 'review' | 'apps' | 'system' | 'large' | 'quarantine' | 'history' | 'settings';

interface Item {
  label: string;
  icon: IconName;
  tone: string;
  view: View;
  /** The list's size or the unused-apps count; null before the first scan. */
  badge?: string | null;
}

export function Sidebar({ view, onSelect, report, disk, held, retentionDays, onOpenTrash, thresholdDays }: {
  view: View;
  onSelect: (view: View) => void;
  report: ScanReportView | null;
  disk: DiskSpace | null;
  /** What the Trash and quarantine hold; each line shows only when it holds something. */
  held: HeldSpace | null;
  retentionDays: number;
  onOpenTrash: () => void;
  thresholdDays: number;
}): JSX.Element {
  const unusedApps = report?.apps.filter((a) => appStatus(a, thresholdDays) === 'unused').length;
  const listBytes = (list: ListName): number | undefined => (
    report === null ? undefined : totalBytes(report.findings.filter((f) => f.list === list))
  );
  const safeBytes = listBytes('safe');
  const reviewBytes = listBytes('review');
  const systemBytes = listBytes('system');
  const groups: { heading: string | null; items: Item[] }[] = [
    { heading: null, items: [{ label: 'Overview', icon: 'overview', tone: 'plain', view: 'overview' }] },
    {
      heading: 'Findings',
      items: [
        {
          label: LIST_TITLE.safe,
          icon: 'safe',
          tone: LIST_TONE.safe,
          view: 'safe',
          badge: safeBytes === undefined ? null : formatBytes(safeBytes),
        },
        {
          label: LIST_TITLE.review,
          icon: 'review',
          tone: LIST_TONE.review,
          view: 'review',
          badge: reviewBytes === undefined ? null : formatBytes(reviewBytes),
        },
        {
          label: 'Apps and folders',
          icon: 'apps',
          tone: 'apps',
          view: 'apps',
          badge: unusedApps === undefined ? null : formatNumber(unusedApps),
        },
        {
          label: LIST_TITLE.system,
          icon: 'system',
          tone: LIST_TONE.system,
          view: 'system',
          badge: systemBytes === undefined ? null : formatBytes(systemBytes),
        },
        { label: 'Large folders', icon: 'folder', tone: 'apps', view: 'large' },
      ],
    },
    {
      heading: 'Recovery',
      items: [
        { label: 'Quarantine', icon: 'quarantine', tone: 'plain', view: 'quarantine' },
        { label: 'History', icon: 'history', tone: 'plain', view: 'history' },
        { label: 'Settings', icon: 'settings', tone: 'plain', view: 'settings' },
      ],
    },
  ];
  const purgeable = disk === null ? 0 : purgeableBytes(disk);
  const share = (bytes: number): string => (
    disk === null || disk.totalBytes === 0 ? '0%' : `${formatNumber((bytes / disk.totalBytes) * 100, { maxDigits: 1 })}%`
  );
  const usedBytes = disk === null ? 0 : disk.totalBytes - disk.freeBytes - purgeable;
  const lines = disk === null ? null : diskLines(disk);
  // Hidden when the Trash is empty or cannot be read (no Full Disk Access).
  const trash = held?.trash != null && held.trash.items > 0 ? held.trash : null;
  const quarantineBytes = held !== null && held.quarantineBytes > 0 ? held.quarantineBytes : null;

  return (
    <nav className="side" aria-label="Sections">
      {groups.map((group) => (
        <div key={group.heading ?? 'top'} className="side-group">
          {group.heading !== null && <h2 className="side-heading">{group.heading}</h2>}
          {group.items.map((item) => (
            <button
              key={item.label}
              type="button"
              className={item.view === view ? 'nav on' : 'nav'}
              aria-current={item.view === view ? 'page' : undefined}
              onClick={() => { onSelect(item.view); }}
            >
              <span className={`nav-icon tone-${item.tone}`}><Icon name={item.icon} /></span>
              {item.label}
              {item.badge != null && <span className="badge">{item.badge}</span>}
            </button>
          ))}
        </div>
      ))}
      {(disk !== null || trash !== null || quarantineBytes !== null) && (
        <div className="disk">
          {lines !== null && (
            <>
              <div>Your disk</div>
              <div className="disk-track">
                <div className="disk-used" style={{ width: share(usedBytes) }} />
                {purgeable > 0 && <div className="disk-purgeable" style={{ width: share(purgeable) }} />}
              </div>
              <div className="num" data-testid="disk-space" title={lines.lead.title}>{lines.lead.text}</div>
              {lines.split !== null && (
                <div className="num" data-testid="disk-detail" title={lines.split.title}>{lines.split.text}</div>
              )}
              {lines.snapshots !== null && (
                <div className="disk-hint" data-testid="disk-snapshots" title={lines.snapshots.title}>{lines.snapshots.text}</div>
              )}
            </>
          )}
          {(trash !== null || quarantineBytes !== null) && (
            <div className="held">
              {trash !== null && (
                <button type="button" className="held-line" data-testid="held-trash" title={trashTitle(trash)} onClick={onOpenTrash}>
                  <Icon name="trash" size={13} />
                  <span>In the Trash</span>
                  <span className="num held-bytes">{formatBytes(trash.bytes)}</span>
                </button>
              )}
              {quarantineBytes !== null && (
                <button
                  type="button"
                  className="held-line"
                  data-testid="held-quarantine"
                  title={quarantineTitle(retentionDays)}
                  onClick={() => { onSelect('quarantine'); }}
                >
                  <Icon name="quarantine" size={13} />
                  <span>In quarantine</span>
                  <span className="num held-bytes">{formatBytes(quarantineBytes)}</span>
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </nav>
  );
}
