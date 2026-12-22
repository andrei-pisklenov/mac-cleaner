// The sidebar's disk and held-space lines: purgeable space and the tooltips that explain each number.
import type { DiskSpace, HeldSpace } from '../../../shared/api.ts';
import { dateFormat, formatBytes, formatDate, formatNumber, plural } from './format.ts';

/** The Trash line's tooltip: what the number means and where the space comes back. */
export function trashTitle(trash: NonNullable<HeldSpace['trash']>): string {
  return `${plural(trash.items, 'item', 'items')} in your Trash. Empty the Trash in Finder and this space comes back; Mac Cleaner never empties it.`
    + (trash.partial ? ' Some items could not be read, so it may hold more.' : '')
    + ' The Trash of other drives is not counted. Click to open the Trash in Finder.';
}

/** Purgeable space below this gets no line of its own. */
export const PURGEABLE_LINE_MIN_BYTES = 1e9;

/**
 * Purgeable space: what macOS can make free on demand beyond the free space (Time Machine local
 * snapshots, iCloud files kept on this Mac and similar). 0 when unknown or below the line's minimum.
 */
export function purgeableBytes(disk: DiskSpace): number {
  const gap = (disk.availableBytes ?? disk.freeBytes) - disk.freeBytes;
  return gap >= PURGEABLE_LINE_MIN_BYTES ? gap : 0;
}

/** The "N free of M" line's tooltip. */
export const FREE_TITLE = 'Space no file uses now. Terminal\'s df shows this number.';

/** The "N available of M" line's tooltip: what the number is and where else it shows. */
export const AVAILABLE_TITLE = 'What macOS can make free when it needs the space: the free space plus purgeable data. '
  + 'Finder and System Settings show this number.';

/** The "X free · Y purgeable" line's tooltip: each number, and why deletions show as purgeable first. */
export const SPLIT_TITLE = 'Free: space no file uses now; Terminal\'s df shows this number. '
  + 'Purgeable: data macOS removes on its own when it needs the space, such as Time Machine local snapshots '
  + 'and iCloud files kept on this Mac. Files Mac Cleaner deletes can stay in a local snapshot until the next '
  + 'backup or until macOS removes it, so their space may show as purgeable before it shows as free.';

/** One line under "Your disk": its text and its tooltip. */
export interface DiskLine {
  text: string;
  title: string;
}

const SNAPSHOT_DAY: Intl.DateTimeFormatOptions = { month: 'short', day: 'numeric' };

/** The day of the oldest snapshot in the hint: month and day ("Dec 5"). */
export function snapshotDayText(iso: string): string {
  return dateFormat(SNAPSHOT_DAY).format(new Date(iso));
}

/** The snapshot hint: "2 Time Machine snapshots since Dec 5", and what they keep and until when. */
export function snapshotLine(snapshots: NonNullable<DiskSpace['localSnapshots']>): DiskLine {
  const one = snapshots.count === 1;
  const noun = one ? 'snapshot' : 'snapshots';
  return {
    text: `${formatNumber(snapshots.count)} Time Machine ${noun} since ${snapshotDayText(snapshots.oldest)}`,
    title: `Time Machine keeps ${one ? 'a local snapshot' : `${formatNumber(snapshots.count)} local snapshots`} `
      + `on this Mac, the oldest from ${formatDate(snapshots.oldest)}. A snapshot keeps the files that were on the `
      + 'disk when it was taken, also after they are deleted, files Mac Cleaner deleted included, so their space '
      + 'shows as purgeable, not free. macOS removes snapshots as they age or when it needs the space; Mac Cleaner '
      + 'never removes them.',
  };
}

/**
 * The lines under "Your disk". Without purgeable space one line, "N free of M". With it, the number
 * Finder and System Settings show leads, "N available of M", the second line splits it into free
 * and purgeable, and a third names the Time Machine local snapshots when there are any.
 */
export function diskLines(disk: DiskSpace): { lead: DiskLine; split: DiskLine | null; snapshots: DiskLine | null } {
  const purgeable = purgeableBytes(disk);
  const total = formatBytes(disk.totalBytes);
  if (purgeable === 0) {
    const lead = { text: `${formatBytes(disk.freeBytes)} free of ${total}`, title: FREE_TITLE };
    return { lead, split: null, snapshots: null };
  }
  return {
    lead: { text: `${formatBytes(disk.freeBytes + purgeable)} available of ${total}`, title: AVAILABLE_TITLE },
    split: { text: `${formatBytes(disk.freeBytes)} free · ${formatBytes(purgeable)} purgeable`, title: SPLIT_TITLE },
    snapshots: disk.localSnapshots === undefined || disk.localSnapshots.count < 1
      ? null
      : snapshotLine(disk.localSnapshots),
  };
}

/** The quarantine line's tooltip: the space is still used until the items are deleted for good. */
export function quarantineTitle(retentionDays: number): string {
  return 'Still on your disk until deleted for good. Safe items are deleted at the first start of the app after '
    + `their time in quarantine (${formatNumber(retentionDays)} days for new removals); items that needed review wait for you. `
    + 'Click to open Quarantine.';
}
