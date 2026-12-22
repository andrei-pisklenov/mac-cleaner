# Data Model: Numbers and dates follow the Mac's region

No stored data. One value per process:

| Process | Display locale | Set by |
|---|---|---|
| Desktop main | `displayLocale(region)` | `index.ts` at start, before any scan |
| Desktop window | the same tag | `main.tsx`, from `macCleaner.locale` |
| Command line, text | `undefined` (the terminal's LANG/LC_ALL) | `cli.ts` |
| Command line, `--json` | `en-US` | `cli.ts` |

`displayLocale(region)`: `region` must be two capital letters; the tag is `en-<region>` when
`Intl` keeps the region, otherwise `en`. In a test run, `region` comes from `MAC_CLEANER_REGION`
when it is two capital letters, otherwise from the Mac.

The renderer accepts `macCleaner.locale` only when it matches `^[a-z]{2,3}(-[A-Z]{2})?$`;
otherwise it keeps its default.
