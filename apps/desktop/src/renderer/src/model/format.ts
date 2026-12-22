// The window's numbers and dates, all in the display locale: English with the Mac's region, which
// main hands over and main.tsx sets before the first render (main/locale.ts, core's format.ts).
// Words stay English, like the rest of the window (dates.ts).
import { dateFormat, formatNumber, plural } from '@mac-cleaner/core/format';
import { formatBytes } from '@mac-cleaner/core/size';

export { dateFormat, formatBytes, formatNumber, plural };

const DATE: Intl.DateTimeFormatOptions = { dateStyle: 'medium' };
const TIME: Intl.DateTimeFormatOptions = { timeStyle: 'short' };

/** A size, with "≥" when part of it could not be read, so the number is a lower bound. */
export function formatSize(bytes: number, partial: boolean): string {
  return `${partial ? '≥ ' : ''}${formatBytes(bytes)}`;
}

export function formatDate(iso: string): string {
  return dateFormat(DATE).format(new Date(iso));
}

/** "today at 16:31" or "Nov 26, 2026 at 16:31". */
export function formatWhen(iso: string, now = new Date()): string {
  const date = new Date(iso);
  const sameDay = date.toDateString() === now.toDateString();
  return `${sameDay ? 'today' : dateFormat(DATE).format(date)} at ${dateFormat(TIME).format(date)}`;
}

/** "docs/rules-evidence.md#9-docker-build-cache" → "docs/rules-evidence.md, section 9". */
export function evidenceLabel(evidence: string): string {
  const [file, anchor] = evidence.split('#');
  const section = /^(\d+)-/.exec(anchor ?? '')?.[1];
  return section === undefined ? evidence : `${file ?? evidence}, section ${section}`;
}
