import { describe, expect, it } from 'vitest';

import type { AppInfo, ScanReportView } from '../../../shared/api.ts';
import { accessChip, fullDiskAccessOf } from './access.ts';

describe('fullDiskAccessOf', () => {
  it('prefers the scan\'s check to the one at start, and is unknown while neither is read', () => {
    const info = { fullDiskAccess: 'denied' } as AppInfo;
    const report = { fullDiskAccess: 'granted' } as ScanReportView;
    expect(fullDiskAccessOf(report, info)).toBe('granted');
    expect(fullDiskAccessOf(null, info)).toBe('denied');
    expect(fullDiskAccessOf(null, null)).toBeUndefined();
  });
});

describe('accessChip', () => {
  it('says granted, not granted, could not be checked, or checking', () => {
    expect(accessChip('granted')).toEqual({ label: 'Granted', className: 'chip safe' });
    expect(accessChip('denied')).toEqual({ label: 'Not granted', className: 'chip review' });
    expect(accessChip('unknown')).toEqual({ label: 'Could not be checked', className: 'chip plain' });
    expect(accessChip(undefined)).toEqual({ label: 'Checking…', className: 'chip plain' });
  });
});
