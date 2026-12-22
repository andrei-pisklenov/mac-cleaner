# UI contract change: Needs review confirmation, step 1

Amends [calm-removal-dialogs' contract](../../20261219-221756-calm-removal-dialogs/contracts/review-confirmation.md).
Only the two names below change; the rest of that contract stays.

- A group with two or more rows has a checkbox named `All <n> under this warning: <short warning>`
  (was `Select every item under this warning …`).
- With more than one row: a checkbox named `Tick all <n>: I have read every warning`
  (was `Select every warning below`).

## Other select-all boxes (User Story 3)

- Remove app, step 1, two or more data folders: a checkbox named `All data folders · <n>` (was
  `Select all data folders of <app>`).
- Quarantine page: the page's checkbox (`data-testid="select-all"`) is named
  `Select all · <n item(s)>` (was `Select all items in quarantine`).
- Safe to remove and Needs review lists: the box above the list (`data-testid="select-all"`) is
  named `Select all · <n item(s)>` (was `Select all items in <list title>`).
