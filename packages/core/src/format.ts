// Numbers and dates in text, in one display locale per process (spec mac-region-formats). The
// desktop app uses English with the Mac's region (en-DE: "1.234,5", "20 Dec 2026"): its main
// process sets it here at start for the text the scanner writes, and hands it to the window, which
// sets it in its own copy of this module (desktop main/locale.ts, renderer main.tsx). The command
// line keeps the process default, the terminal's LANG/LC_ALL, except for --json output, which is
// always en-US so that programs can read it. Sizes (measure/size.ts) and counts go through here.

/** undefined: this process's default locale. */
let displayLocale: string | undefined;
const numberFormats = new Map<string, Intl.NumberFormat>();
const dateFormats = new Map<string, Intl.DateTimeFormat>();

/** The locale numbers and dates are written in from now on; undefined for this process's default. */
export function setDisplayLocale(locale: string | undefined): void {
  displayLocale = locale;
  numberFormats.clear();
  dateFormats.clear();
}

/** The locale numbers and dates are written in now, as a tag: another process writes the same with it. */
export function currentLocale(): string {
  return displayLocale ?? new Intl.NumberFormat().resolvedOptions().locale;
}

/**
 * "1,234" (en-US), "1.234" (en-DE). With `digits`, exactly that many decimals ("1.5", "1,5"); with
 * `maxDigits`, at most that many ("12.3", "12").
 */
export function formatNumber(value: number, options: { digits?: number; maxDigits?: number } = {}): string {
  const min = options.digits ?? 0;
  const max = options.digits ?? options.maxDigits ?? 3;
  const key = `${String(min)}-${String(max)}`;
  let format = numberFormats.get(key);
  if (format === undefined) {
    format = new Intl.NumberFormat(displayLocale, { minimumFractionDigits: min, maximumFractionDigits: max });
    numberFormats.set(key, format);
  }
  return format.format(value);
}

/** "1 model", "1,234 models": a count with the noun that fits it. */
export function plural(count: number, one: string, many: string): string {
  return `${formatNumber(count)} ${count === 1 ? one : many}`;
}

/**
 * A date formatter in the display locale, built on first use, so that callers may keep the options
 * in a constant and still get the locale set later ("Dec 20, 2026" in en-US, "20 Dec 2026" in en-DE).
 */
export function dateFormat(options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  const key = JSON.stringify(options);
  let format = dateFormats.get(key);
  if (format === undefined) {
    format = new Intl.DateTimeFormat(displayLocale, options);
    dateFormats.set(key, format);
  }
  return format;
}
