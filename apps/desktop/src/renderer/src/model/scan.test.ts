import { describe, expect, it } from 'vitest';

import type { ScanReportView } from '../../../shared/api.ts';
import { reportOf } from './scan.ts';

const report = { findings: [], apps: [] } as unknown as ScanReportView;

describe('reportOf', () => {
  it('has no report before the first scan and while one runs', () => {
    expect(reportOf({ kind: 'idle' })).toBeNull();
    expect(reportOf({ kind: 'running', progress: null })).toBeNull();
  });

  it('keeps the earlier report when a scan is stopped or fails', () => {
    expect(reportOf({ kind: 'done', report })).toBe(report);
    expect(reportOf({ kind: 'cancelled', previous: report })).toBe(report);
    expect(reportOf({ kind: 'failed', message: 'x', previous: null })).toBeNull();
  });
});
