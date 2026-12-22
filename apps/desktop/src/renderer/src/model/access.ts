// Full Disk Access as the window shows it, the same on Overview and in Settings.
import type { AppInfo, FullDiskAccess, ScanReportView } from '../../../shared/api.ts';

/** The latest answer: the scan's own check, else the one at start; undefined while it is read. */
export function fullDiskAccessOf(report: ScanReportView | null, info: AppInfo | null): FullDiskAccess | undefined {
  return report?.fullDiskAccess ?? info?.fullDiskAccess;
}

/** The Settings chip: what could not be checked is not shown as refused. */
export function accessChip(access: FullDiskAccess | undefined): { label: string; className: string } {
  switch (access) {
    case 'granted':
      return { label: 'Granted', className: 'chip safe' };
    case 'denied':
      return { label: 'Not granted', className: 'chip review' };
    case 'unknown':
      return { label: 'Could not be checked', className: 'chip plain' };
    case undefined:
      return { label: 'Checking…', className: 'chip plain' };
  }
}
