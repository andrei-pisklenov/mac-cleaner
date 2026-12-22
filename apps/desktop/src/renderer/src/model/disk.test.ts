import { describe, expect, it } from 'vitest';

import {
  AVAILABLE_TITLE,
  diskLines,
  FREE_TITLE,
  PURGEABLE_LINE_MIN_BYTES,
  purgeableBytes,
  snapshotDayText,
  SPLIT_TITLE,
} from './disk.ts';
import { formatDate } from './format.ts';

const GB = 1e9;

describe('purgeableBytes', () => {
  it('is the gap between available and free space', () => {
    expect(purgeableBytes({ freeBytes: 105 * GB, totalBytes: 994 * GB, availableBytes: 399 * GB })).toBe(294 * GB);
  });

  it('is 0 when the available space is unknown (fake home, read failed)', () => {
    expect(purgeableBytes({ freeBytes: 105 * GB, totalBytes: 994 * GB })).toBe(0);
  });

  it('is 0 when the gap is too small for a line of its own', () => {
    const disk = { freeBytes: 105 * GB, totalBytes: 994 * GB, availableBytes: 105 * GB + PURGEABLE_LINE_MIN_BYTES - 1 };
    expect(purgeableBytes(disk)).toBe(0);
    const atMinimum = { ...disk, availableBytes: 105 * GB + PURGEABLE_LINE_MIN_BYTES };
    expect(purgeableBytes(atMinimum)).toBe(PURGEABLE_LINE_MIN_BYTES);
  });
});

describe('diskLines', () => {
  it('is one line, free of total, when the available space is unknown (fake home, read failed)', () => {
    expect(diskLines({ freeBytes: 203 * GB, totalBytes: 995 * GB })).toEqual({
      lead: { text: '203 GB free of 995 GB', title: FREE_TITLE },
      split: null,
      snapshots: null,
    });
  });

  it('is one line while the purgeable space is under the minimum', () => {
    const disk = { freeBytes: 203 * GB, totalBytes: 995 * GB, availableBytes: 203 * GB + PURGEABLE_LINE_MIN_BYTES - 1 };
    const lead = { text: '203 GB free of 995 GB', title: FREE_TITLE };
    expect(diskLines(disk)).toEqual({ lead, split: null, snapshots: null });
  });

  it('leads with the available space, the number System Settings shows, and splits it below', () => {
    const lines = diskLines({ freeBytes: 203 * GB, totalBytes: 995 * GB, availableBytes: 424 * GB });
    expect(lines.lead).toEqual({ text: '424 GB available of 995 GB', title: AVAILABLE_TITLE });
    expect(lines.split).toEqual({ text: '203 GB free · 221 GB purgeable', title: SPLIT_TITLE });
    expect(lines.snapshots).toBeNull();
  });

  it('names the Time Machine local snapshots under the purgeable line, with the oldest one\'s day', () => {
    const oldest = '2026-12-05T21:35:39.000Z';
    const localSnapshots = { count: 2, oldest };
    const disk = { freeBytes: 203 * GB, totalBytes: 995 * GB, availableBytes: 424 * GB, localSnapshots };
    const hint = diskLines(disk).snapshots;
    expect(hint?.text).toBe(`2 Time Machine snapshots since ${snapshotDayText(oldest)}`);
    expect(snapshotDayText(oldest)).not.toMatch(/2026/);
    expect(hint?.title).toContain('Time Machine keeps 2 local snapshots on this Mac');
    expect(hint?.title).toContain(`the oldest from ${formatDate(oldest)}`);
    expect(hint?.title).toContain('files Mac Cleaner deleted included');
    expect(hint?.title).toContain('shows as purgeable, not free');
    expect(hint?.title).toContain('Mac Cleaner never removes them');
  });

  it('says snapshot for one', () => {
    const localSnapshots = { count: 1, oldest: '2026-12-18T10:19:52.000Z' };
    const disk = { freeBytes: 203 * GB, totalBytes: 995 * GB, availableBytes: 424 * GB, localSnapshots };
    const hint = diskLines(disk).snapshots;
    expect(hint?.text).toMatch(/^1 Time Machine snapshot since /);
    expect(hint?.title).toContain('Time Machine keeps a local snapshot on this Mac');
  });

  it('shows no snapshot hint without a purgeable line', () => {
    const localSnapshots = { count: 2, oldest: '2026-12-05T21:35:39.000Z' };
    const disk = { freeBytes: 203 * GB, totalBytes: 995 * GB, availableBytes: 203.5 * GB, localSnapshots };
    expect(diskLines(disk).snapshots).toBeNull();
  });

  it('splits from the minimum purgeable space on', () => {
    const disk = { freeBytes: 203 * GB, totalBytes: 995 * GB, availableBytes: 203 * GB + PURGEABLE_LINE_MIN_BYTES };
    const lines = diskLines(disk);
    expect(lines.lead.text).toBe('204 GB available of 995 GB');
    expect(lines.split?.text).toBe('203 GB free · 1.0 GB purgeable');
  });
});

describe('the disk tooltips', () => {
  it('say the free number is what df shows', () => {
    expect(FREE_TITLE).toContain('Space no file uses now');
    expect(FREE_TITLE).toContain('df');
  });

  it('say the leading number is the free space plus purgeable data, as System Settings shows it', () => {
    expect(AVAILABLE_TITLE).toContain('the free space plus purgeable data');
    expect(AVAILABLE_TITLE).toContain('Finder and System Settings show this number');
  });

  it('say what free and purgeable are and why deleted space can show as purgeable first', () => {
    expect(SPLIT_TITLE).toContain('df');
    expect(SPLIT_TITLE).toContain('Time Machine local snapshots');
    expect(SPLIT_TITLE).toContain('may show as purgeable before it shows as free');
  });
});
