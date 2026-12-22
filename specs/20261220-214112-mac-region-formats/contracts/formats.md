# Contract: number and date formats

What tests and other programs rely on.

- Window: numbers and dates in `en-<region>` (see data-model.md); words English. Sizes:
  "<n> bytes" below 1,000 bytes, otherwise one decimal below 100 and none from 100 up, with the
  locale's decimal separator ("1.5 GB" in en-US, "1,5 GB" in en-DE).
- Test runs: `MAC_CLEANER_REGION=<two capital letters>` sets the region of a smoke or e2e run and
  is ignored otherwise. The e2e harness sets `US`.
- Command line: text output in the terminal's locale; `--json` text fields in en-US, unchanged
  (no `schemaVersion` change).
