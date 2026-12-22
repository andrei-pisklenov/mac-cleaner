# Quickstart: Numbers and dates follow the Mac's region

Prerequisites: `yarn install` in the repository root.

1. `yarn check`: lint, typecheck, unit tests (format, locale, CLI `--json`) and build pass.
2. `LC_ALL=de_DE.UTF-8 LANG=de_DE.UTF-8 yarn test`: still green (tests pin en-US).
3. `yarn e2e`, and once with `LC_ALL=de_DE.UTF-8 LANG=de_DE.UTF-8`: green; `region.spec.ts` shows
   the scan's duration with a decimal comma and a 24-hour time in region DE, and a decimal point
   and AM/PM in region US.
4. `yarn smoke`: passes in the Mac's own region.
5. By hand (optional): on a Mac with a German region, the sidebar and lists show "1,5 GB"-style
   sizes; `yarn mac-cleaner stats` in a German terminal shows German separators and
   `yarn mac-cleaner stats --json` shows en-US text. Both only read.
