import { describe, expect, it } from 'vitest';

import type { LargeFoldersTimeLeft } from '../shared/api.ts';
import { expectedEntries, inodesUsed, TimeLeftEstimator, timeLeftStep } from './timeLeft.ts';
import type { TimeLeftUpdate } from './timeLeft.ts';

/** Feeds a walk every 200 ms; `rate` gives entries per second at a time in seconds. Returns each update by time. */
function walk(expected: number | null, seconds: number, rate: (t: number) => number): Map<number, TimeLeftUpdate> {
  return walkWith(expected, null, seconds, rate);
}

/** As walk(), with the previous walk's speed in entries per millisecond. */
function walkWith(
  expected: number | null,
  previousRate: number | null,
  seconds: number,
  rate: (t: number) => number,
): Map<number, TimeLeftUpdate> {
  const estimator = new TimeLeftEstimator(expected, previousRate);
  const updates = new Map<number, TimeLeftUpdate>();
  let entries = 0;
  for (let ms = 200; ms <= seconds * 1000; ms += 200) {
    entries += rate(ms / 1000) * 0.2;
    updates.set(ms, estimator.update(ms, Math.round(entries)));
  }
  return updates;
}

/** The labels in the order they were shown, without repeats. */
function shownSteps(updates: Map<number, TimeLeftUpdate>): LargeFoldersTimeLeft[] {
  const steps: LargeFoldersTimeLeft[] = [];
  for (const { timeLeft } of updates.values()) {
    if (timeLeft !== null && steps.at(-1) !== timeLeft) {
      steps.push(timeLeft);
    }
  }
  return steps;
}

/** Whether the numeric labels only ever went down. */
function isNeverRising(updates: Map<number, TimeLeftUpdate>): boolean {
  const numbers = shownSteps(updates).filter((s) => typeof s === 'number');
  return numbers.every((s, i) => i === 0 || s < (numbers[i - 1] ?? 0));
}

describe('timeLeftStep', () => {
  it('rounds to whole minutes above 90 seconds and to coarse steps below', () => {
    expect(timeLeftStep(600)).toBe(600);
    expect(timeLeftStep(290)).toBe(300);
    expect(timeLeftStep(91)).toBe(120);
    expect(timeLeftStep(90)).toBe(60);
    expect(timeLeftStep(55)).toBe(60);
    expect(timeLeftStep(54)).toBe(45);
    expect(timeLeftStep(25)).toBe(30);
    expect(timeLeftStep(15)).toBe(20);
    expect(timeLeftStep(5)).toBe(10);
    expect(timeLeftStep(4.9)).toBe(5);
    expect(timeLeftStep(0)).toBe(5);
  });
});

describe('TimeLeftEstimator', () => {
  it('has no estimate and no share done on a first walk', () => {
    const updates = walk(null, 60, () => 1000);
    expect([...updates.values()].every((u) => u.fraction === null && u.timeLeft === null)).toBe(true);
  });

  it('shows the share done at once and the time left only after 10 seconds', () => {
    const updates = walk(300_000, 300, () => 1000);
    expect(updates.get(5000)).toEqual({ fraction: 5000 / 300_000, timeLeft: null });
    expect(updates.get(9800)?.timeLeft).toBeNull();
    // 290 seconds left at 1000 entries a second.
    expect(updates.get(10_000)?.timeLeft).toBe(300);
    expect(updates.get(100_000)?.timeLeft).toBe(180);
    expect(updates.get(270_000)?.timeLeft).toBe(30);
    expect(updates.get(290_000)?.timeLeft).toBe(10);
  });

  it('counts down through the steps without ever going up at a steady speed', () => {
    expect(shownSteps(walk(300_000, 300, () => 1000))).toEqual([300, 240, 180, 120, 60, 45, 30, 20, 10, 5, 'almost']);
  });

  it('says almost done from 99% on, also when the walk finds more than last time, and caps the share', () => {
    const updates = walk(100_000, 200, () => 1000);
    expect(updates.get(99_000)).toEqual({ fraction: 0.99, timeLeft: 'almost' });
    expect(updates.get(150_000)).toEqual({ fraction: 0.99, timeLeft: 'almost' });
  });

  it('keeps the label when the speed dips for a moment', () => {
    // Half speed for 8 seconds: the estimate rises, but not for long enough to be shown.
    const updates = walk(600_000, 120, (t) => (t >= 60 && t < 68 ? 500 : 1000));
    const steps = shownSteps(updates);
    expect(steps).toEqual([...steps].sort((a, b) => Number(b) - Number(a)));
  });

  it('shows a higher estimate when the walk stays much slower', () => {
    // From 30 s on the walk goes ten times slower: the time left rises far and stays up.
    const updates = walk(300_000, 200, (t) => (t < 30 ? 1000 : 100));
    let before: LargeFoldersTimeLeft | null = null;
    let firstRise: number | null = null;
    for (const [ms, { timeLeft }] of updates) {
      if (firstRise === null && typeof timeLeft === 'number' && typeof before === 'number' && timeLeft > before) {
        firstRise = ms;
      }
      before = timeLeft;
    }
    // The estimate is two steps higher from about 44 s on; it is shown 10 seconds later.
    expect(firstRise).not.toBeNull();
    expect(firstRise).toBeGreaterThanOrEqual(53_000);
    expect(updates.get(200_000)?.timeLeft).toBeGreaterThan(300);
  });

  it('is not thrown off by a fast first moment', () => {
    // The first 400 ms run 4 times faster (cached folders), then 5000 entries a second: 288 s left at 10 s.
    const updates = walk(1_500_000, 60, (t) => (t <= 0.4 ? 20_000 : 5000));
    // The burst counts in the walk's average, so the first label may be one step low, never more.
    expect(updates.get(10_000)?.timeLeft).toBeGreaterThanOrEqual(240);
    // 238 s left at 60 s.
    expect(updates.get(60_000)?.timeLeft).toBe(240);
  });

  it('leans on the previous walk\'s speed while a walk starts slowly', () => {
    // 300 entries a second for 90 s (folders not in the cache), then 1500: 272 s in all, 262 s left at 10 s.
    const slowStart = (t: number): number => (t < 90 ? 300 : 1500);
    // The previous walk found the 300,000 entries in 250 s.
    const withPrevious = walkWith(300_000, 300_000 / 250_000, 272, slowStart);
    expect(withPrevious.get(10_000)?.timeLeft).toBe(240);
    // Its own speed alone says about 17 minutes.
    expect(walk(300_000, 272, slowStart).get(10_000)?.timeLeft).toBe(1020);
    expect(isNeverRising(withPrevious)).toBe(true);
  });

  it('shows too little while a walk is much slower than the previous one, then catches up without rising', () => {
    // The previous walk was three times as fast; this one takes 300 s.
    const updates = walkWith(300_000, 3, 300, () => 1000);
    expect(updates.get(10_000)?.timeLeft).toBe(120);
    expect(updates.get(280_000)?.timeLeft).toBe(20);
    expect(isNeverRising(updates)).toBe(true);
  });

  it('gives the previous walk\'s speed much weight early and almost none near the end', () => {
    // The first estimate of a walk at 1000 entries a second, after a previous walk half or twice as fast.
    const firstLabel = (previousRate: number, ms: number): LargeFoldersTimeLeft | null =>
      new TimeLeftEstimator(300_000, previousRate).update(ms, ms).timeLeft;
    // 270 s left at 30 s: about 8 minutes or 2.
    expect([firstLabel(0.5, 30_000), firstLabel(2, 30_000)]).toEqual([480, 120]);
    // 12 s left at 288 s: both about 10 seconds (12.2 and 11.5).
    expect([firstLabel(0.5, 288_000), firstLabel(2, 288_000)]).toEqual([10, 10]);
  });

  it('ignores a previous speed that makes no sense', () => {
    const steady = walk(300_000, 300, () => 1000);
    for (const rate of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(walkWith(300_000, rate, 300, () => 1000)).toEqual(steady);
    }
  });

  it('ignores an update that goes back in time', () => {
    const estimator = new TimeLeftEstimator(1000);
    estimator.update(10_000, 100);
    expect(() => estimator.update(5000, 100)).not.toThrow();
    expect(estimator.update(20_000, 200).timeLeft).not.toBeNull();
  });
});

describe('expectedEntries', () => {
  it('scales the last count by the change of the disk\'s used inodes', () => {
    expect(expectedEntries({ entries: 1_000_000, inodes: 2_000_000 }, 1_800_000)).toBe(900_000);
    expect(expectedEntries({ entries: 1_000_000, inodes: 2_000_000 }, 2_200_000)).toBe(1_100_000);
  });

  it('keeps the count when either inode count is unknown, and limits the change to half or double', () => {
    expect(expectedEntries({ entries: 1_000_000, inodes: null }, 3_000_000)).toBe(1_000_000);
    expect(expectedEntries({ entries: 1_000_000, inodes: 2_000_000 }, null)).toBe(1_000_000);
    expect(expectedEntries({ entries: 1_000_000, inodes: 2_000_000 }, 100)).toBe(500_000);
    expect(expectedEntries({ entries: 1_000_000, inodes: 2_000_000 }, 9_000_000)).toBe(2_000_000);
  });
});

describe('inodesUsed', () => {
  it('is the used inodes from statfs, or null when that makes no sense', () => {
    expect(inodesUsed({ files: 1_000, ffree: 400 })).toBe(600);
    expect(inodesUsed({ files: 0, ffree: 0 })).toBeNull();
  });
});
