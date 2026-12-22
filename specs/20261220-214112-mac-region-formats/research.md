# Research: Numbers and dates follow the Mac's region

## 1. Where the Mac's region comes from

- **Decision**: `app.getLocaleCountryCode()` in main (Electron reads the region from macOS; on this
  Mac, language English and region Germany, it returns `DE`).
- **Rationale**: measured on a Mac with `AppleLocale en_US@rg=dezzzz`: Chromium's default locale
  (`Intl` with no locale, `app.getLocale()`) is `en-US`, so it follows the language, not the
  region; `app.getSystemLocale()` is `en-US@rg=dezzzz`, and V8 ignores the `-u-rg-` extension
  (`en-US-u-rg-dezzzz` formats as en-US). The country code is the region itself.
- **Alternatives considered**: Chromium's default (follows the language only); `--lang=<tag>`
  (Chromium falls back to a locale it has resources for, `en-DE` became `en-GB`); parsing
  `getSystemLocale()` (an Apple identifier, not a BCP 47 tag).

## 2. Which locale: English with the region

- **Decision**: `en-<region>`; when `Intl` resolves it to plain `en` (no English for that region in
  ICU, for example `en-RU`, `en-BR`, `en-CN`) or the region is empty or not two letters, use `en`.
- **Rationale**: the window's words are English; English with the region gives the region's
  separators and date order with English month names, as macOS does for an English app
  (`en-DE`: "1.234,5", "20 Dec 2026, 16:31"; `en-FR`: "1 234,5"; `en-CH`: "1'234.5"). The owner
  accepted the fallback.
- **Alternatives considered**: the Mac's language with its region (`de-DE`: German month names in
  an English window); the region's own language for numbers only (two locales in one window).

## 3. How the window gets it

- **Decision**: `webPreferences.additionalArguments: ['--mac-cleaner-locale=<tag>']`; the preload
  reads it from `process.argv`, checks it against a short tag pattern, and exposes it as
  `macCleaner.locale`; `main.tsx` calls `setDisplayLocale` before the first render.
- **Rationale**: the value is known before the window exists and never changes; measured: a
  sandboxed preload sees `additionalArguments` in `process.argv`. No IPC round trip, no render
  before the locale is set.
- **Alternatives considered**: an `info()` IPC call (the first render would use another locale);
  a query string on the page URL (mixes data into the app scheme's URLs).

## 4. Main's own text

- **Decision**: main calls `setDisplayLocale` with the same tag before anything is scanned.
- **Rationale**: measured: Electron's main process ignores Chromium's locale (with `--lang=de` the
  renderer is `de`, main stays `en-US`) and follows only LANG, which a Mac app started from Finder
  does not get; without the call facts and the window would disagree (FR-004).

## 5. Tests

- **Decision**: Vitest pins `LC_ALL=en_US.UTF-8` in `vitest.config.ts` before its test processes
  start (Node reads the locale at start); main reads `MAC_CLEANER_REGION` only in a test run; the
  e2e harness sets `US`; one e2e test sets `DE`.
- **Rationale**: the same expected text on every developer's Mac (FR-008), and one end-to-end proof
  that the region reaches the window. Measured: without the Vitest pin, `LC_ALL=de_DE.UTF-8` makes
  9 tests fail.
- **Alternatives considered**: region-independent expectations everywhere (many tests would lose
  their exact text).
