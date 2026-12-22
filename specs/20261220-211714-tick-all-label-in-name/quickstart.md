# Quickstart: Select-all boxes are named by the words they show

Prerequisites: `yarn install` in the repository root.

1. `yarn check`: lint, typecheck, unit tests and build pass.
2. `yarn e2e`: `review-dialog.spec.ts` finds the group box by `/^All \d+ under this warning/` and
   the tick-all box by `/^Tick all \d+: I have read every warning$/`, ticks them, and every row is
   ticked; `custom-rules.spec.ts` finds no tick-all box for one row; `app-removal.spec.ts` finds
   `All data folders · <n>`, `quarantine.spec.ts` and a list test find `Select all · <n item(s)>`.
   The hidden window never takes focus.
3. By hand (optional): in the app, select several Needs review items with different warnings,
   choose Move to Quarantine, and with VoiceOver on, move to the tick-all box: it reads "Tick all
   <n>: I have read every warning". Nothing is moved until step 2 of the dialog is confirmed.
