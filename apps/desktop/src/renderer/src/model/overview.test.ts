import { describe, expect, it } from 'vitest';

import type { AppView, ScanReportView } from '../../../shared/api.ts';
import { finding } from '../testing/fakeFinding.ts';
import { overviewTotals } from './overview.ts';

const NOW = Date.parse('2026-12-19T12:00:00Z');
const DAY = 86_400_000;

function app(id: string, totalBytes: number, lastUsed: string | null): AppView {
  return { id, totalBytes, lastUsed, partOfMacOS: false, running: false } as unknown as AppView;
}

function report(findings: ScanReportView['findings'], apps: AppView[] = []): ScanReportView {
  return { findings, apps } as unknown as ScanReportView;
}

describe('overviewTotals', () => {
  it('adds up each card: ready, waiting and shown-only apart', () => {
    const totals = overviewTotals(report([
      finding('npm', 100, { list: 'safe' }),
      finding('xcode', 40, { list: 'safe', blockedBy: ['Xcode is running'] }),
      finding('trash', 7, { list: 'safe', removal: 'report' }),
      finding('installer', 20),
      finding('photos', 5, { removal: 'report' }),
      finding('log', 1000, { list: 'system' }),
    ], [
      app('old', 300, new Date(NOW - 200 * DAY).toISOString()),
      app('recent', 50, new Date(NOW - 3 * DAY).toISOString()),
      app('never', 10, null),
    ]), 180, NOW);
    expect(totals).toEqual({
      safe: { bytes: 147, readyBytes: 100, waiting: 1, reportBytes: 7 },
      review: { bytes: 25, reportBytes: 5 },
      apps: { unused: 1, unusedBytes: 300, unknown: 1 },
    });
  });

  it('adds nothing for an item something else already counts', () => {
    const totals = overviewTotals(report([
      finding('images', 20, { removal: 'report' }),
      finding('disk', 5000, { removal: 'report', countedElsewhere: true }),
    ]), 180, NOW);
    expect(totals.review).toEqual({ bytes: 20, reportBytes: 20 });
  });

  it('counts only what the report it gets still holds', () => {
    // App gives the report without the items removed since the scan, as the sidebar does.
    const all = [finding('npm', 100, { list: 'safe' }), finding('pip', 30, { list: 'safe' })];
    expect(overviewTotals(report(all), 180, NOW).safe.bytes).toBe(130);
    expect(overviewTotals(report(all.slice(1)), 180, NOW).safe.bytes).toBe(30);
  });
});
