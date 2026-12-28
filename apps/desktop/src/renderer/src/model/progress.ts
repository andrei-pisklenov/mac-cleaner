// Progress lines: the scan's step and the Large folders walk's counts and time left.
import type { LargeFoldersProgress, LargeFoldersTimeLeft, ScanProgress } from '../../../shared/api.ts';
import { formatBytes, formatNumber, plural } from './format.ts';

/** "Rule 3 of 40" or "App 2 of 9"; "Preparing" before the first step. */
export function progressText(progress: ScanProgress | null): string {
  return progress === null
    ? 'Preparing'
    : `${progress.phase === 'apps' ? 'App' : 'Rule'} ${formatNumber(Math.min(progress.done + 1, progress.total))} of ${formatNumber(progress.total)}`;
}

/** "about 4 minutes left" … "about 10 seconds left", "a few seconds left", "almost done". */
export function timeLeftText(timeLeft: LargeFoldersTimeLeft): string {
  if (timeLeft === 'almost') {
    return 'almost done';
  }
  if (timeLeft >= 120) {
    return `about ${formatNumber(Math.round(timeLeft / 60))} minutes left`;
  }
  if (timeLeft >= 60) {
    return 'about a minute left';
  }
  return timeLeft > 5 ? `about ${formatNumber(timeLeft)} seconds left` : 'a few seconds left';
}

/** "0:42", "12:05": minutes and seconds. */
export function elapsedText(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  return `${String(Math.floor(seconds / 60))}:${String(seconds % 60).padStart(2, '0')}`;
}

/**
 * The line under the progress bar. A folder walked before shows the time left once it is known; a
 * first walk (nothing to compare with) shows the time so far.
 */
export function largeProgressText(progress: LargeFoldersProgress | null): string {
  if (progress === null) {
    return 'Measuring…';
  }
  const counts = `Measuring… ${plural(progress.files, 'file', 'files')} · ${formatBytes(progress.bytes)}`;
  if (progress.timeLeft !== null) {
    return `${counts} · ${timeLeftText(progress.timeLeft)}`;
  }
  return progress.fraction === null ? `${counts} · ${elapsedText(progress.elapsedMs)} so far` : counts;
}

/** Shown while macOS holds up a folder: the work goes on by itself, so it says what happens next. */
export function waitingText(folder: string): string {
  return `Waiting for macOS to answer for ${folder}. If it does not, this folder is skipped. If macOS asks for permission, answer it first.`;
}
