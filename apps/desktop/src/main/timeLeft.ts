// The time left of a Large folders walk, worked out from how many entries (files and folders) the
// previous walk of the same folder found and how fast that walk and this one go. Measured on a home
// folder of 19 million entries (specs/20261204-165329-large-folders/research.md): the count barely
// changes between walks, the speed does (a walk after a long pause can start three times slower
// than it ends), so the estimate is approximate and shown in coarse steps that only go down.
import type { LargeFoldersTimeLeft } from '../shared/api.ts';

/** No estimate before this: the first seconds' speed says little. */
const ESTIMATE_AFTER_MS = 10_000;
/**
 * The recent speed is smoothed over about this long, from the moment the estimate starts, and mixed
 * with the walk's average speed.
 */
const RATE_SMOOTHING_MS = 30_000;
/** A higher estimate is shown only when it stays at least two steps higher for this long. */
const RISE_AFTER_MS = 10_000;
/** The share of the expected entries after which the walk is "almost done". */
const ALMOST_DONE = 0.99;

/**
 * The step a number of seconds left is shown as: whole minutes above 90 seconds (at least 2), then
 * a minute, 45, 30, 20 and 10 seconds, then 5 ("a few seconds").
 */
export function timeLeftStep(seconds: number): number {
  if (seconds > 90) {
    return Math.max(2, Math.round(seconds / 60)) * 60;
  }
  for (const step of [60, 45, 30, 20, 10]) {
    if (seconds >= step - 5) {
      return step;
    }
  }
  return 5;
}

/** A step's place in the order of steps, so that a rise can be counted in steps. */
function rank(step: number): number {
  return step >= 120 ? step / 60 + 4 : [5, 10, 20, 30, 45, 60].indexOf(step);
}

export interface TimeLeftUpdate {
  /** The share done, at most 0.99; null when nothing is known about the folder. */
  fraction: number | null;
  timeLeft: LargeFoldersTimeLeft | null;
}

/**
 * Follows one walk. `expected` is the number of entries the walk is expected to find, or null on a
 * first walk (then there is no estimate). `previousRate` is the average speed of the previous walk,
 * entries per millisecond, or null: early in the walk the estimate leans on it, and the further the
 * walk gets, the more on this walk's own speed. Call update() with the time since the walk started
 * and the entries counted so far; the times must not go back.
 */
export class TimeLeftEstimator {
  private readonly expected: number | null;
  private readonly previousRate: number | null;
  private last: { ms: number; entries: number } | null = null;
  /** The smoothed recent speed, entries per millisecond. */
  private recentRate: number | null = null;
  private shown: LargeFoldersTimeLeft | null = null;
  private risingSince: number | null = null;

  constructor(expected: number | null, previousRate: number | null = null) {
    const usable = (value: number | null): value is number => value !== null && Number.isFinite(value) && value > 0;
    this.expected = usable(expected) ? expected : null;
    this.previousRate = usable(previousRate) ? previousRate : null;
  }

  update(elapsedMs: number, entries: number): TimeLeftUpdate {
    if (elapsedMs >= ESTIMATE_AFTER_MS) {
      // Smoothing starts when the estimate does, from the average so far: a short burst in the first
      // moments (folders already in the cache) never weighs more than its share of the time.
      if (this.recentRate === null || this.last === null) {
        this.recentRate = entries / elapsedMs;
      } else if (elapsedMs > this.last.ms) {
        const instant = (entries - this.last.entries) / (elapsedMs - this.last.ms);
        const weight = 1 - Math.exp(-(elapsedMs - this.last.ms) / RATE_SMOOTHING_MS);
        this.recentRate += weight * (instant - this.recentRate);
      }
    }
    if (this.last === null || elapsedMs > this.last.ms) {
      this.last = { ms: elapsedMs, entries };
    }
    const { expected } = this;
    if (expected === null) {
      return { fraction: null, timeLeft: null };
    }
    const fraction = Math.min(ALMOST_DONE, entries / expected);
    if (elapsedMs < ESTIMATE_AFTER_MS) {
      return { fraction, timeLeft: null };
    }
    if (this.shown === 'almost' || entries >= expected * ALMOST_DONE) {
      this.shown = 'almost';
      return { fraction, timeLeft: this.shown };
    }
    const ownRate = (entries / elapsedMs + (this.recentRate ?? 0)) / 2;
    // A walk that starts slowly (folders not in the cache) would look far longer than it is; the
    // previous walk's speed holds the estimate until this walk has shown enough of its own.
    const done = Math.min(1, entries / expected);
    const rate = this.previousRate === null ? ownRate : done * ownRate + (1 - done) * this.previousRate;
    if (rate <= 0) {
      return { fraction, timeLeft: this.shown };
    }
    const step = timeLeftStep((expected - entries) / rate / 1000);
    const shown = this.shown;
    if (shown === null || step < shown) {
      this.shown = step;
      this.risingSince = null;
    } else if (rank(step) - rank(shown) >= 2) {
      this.risingSince ??= elapsedMs;
      if (elapsedMs - this.risingSince >= RISE_AFTER_MS) {
        this.shown = step;
        this.risingSince = null;
      }
    } else {
      this.risingSince = null;
    }
    return { fraction, timeLeft: this.shown };
  }
}

/** The disk's used inodes (files and folders) now, from statfs; null when unknown. */
export function inodesUsed(stats: { files: number; ffree: number }): number | null {
  const used = stats.files - stats.ffree;
  return Number.isFinite(used) && used > 0 ? used : null;
}

/**
 * The entries a walk is expected to find: the count of the previous walk, scaled by how much the
 * disk's used inodes changed since (within half and double, so an odd reading cannot run away).
 */
export function expectedEntries(
  previous: { entries: number; inodes: number | null },
  inodesNow: number | null,
): number {
  if (previous.inodes === null || inodesNow === null) {
    return previous.entries;
  }
  const ratio = Math.min(2, Math.max(0.5, inodesNow / previous.inodes));
  return Math.round(previous.entries * ratio);
}
