import { formatNumber } from '../format.ts';

/**
 * Sizes use decimal units (1 GB = 1,000,000,000 bytes), as Finder and Disk Utility do.
 */
const UNITS = ['bytes', 'KB', 'MB', 'GB', 'TB'] as const;

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) {
    throw new RangeError(`Invalid byte count: ${bytes}`);
  }
  if (bytes < 1000) {
    return `${formatNumber(Math.round(bytes))} bytes`;
  }
  let value = bytes;
  let unit = 0;
  while (value >= 1000 && unit < UNITS.length - 1) {
    value /= 1000;
    unit += 1;
  }
  // One decimal below 100, none from 100 up, decided on the rounded value (99.96 MB is "100 MB").
  let digits = Number(value.toFixed(1)) >= 100 ? 0 : 1;
  // Rounding can carry into the next unit (999.5 MB would be "1000 MB"); move up instead.
  if (Number(value.toFixed(digits)) >= 1000 && unit < UNITS.length - 1) {
    value /= 1000;
    unit += 1;
    digits = 1;
  }
  // Rounded here as before, then written with the locale's decimal separator ("1.5 GB", "1,5 GB").
  return `${formatNumber(Number(value.toFixed(digits)), { digits })} ${UNITS[unit] ?? 'TB'}`;
}

/**
 * Bytes actually allocated on disk, from `fs.Stats.blocks` (always 512-byte units on macOS),
 * which is what removing a file can give back. Sparse files are much smaller here than their
 * logical size.
 */
export function allocatedBytes(stats: { blocks: number }): number {
  return stats.blocks * 512;
}
