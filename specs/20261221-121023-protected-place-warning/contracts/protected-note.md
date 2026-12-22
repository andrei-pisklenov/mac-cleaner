# UI contract: the protected-place note

All texts are calm notes (`banner warn small`), never a red danger banner, and ask for no tick.

## Needs review confirmation and Safe confirmation (quarantine mode only)

Shown on step 1 (under the subtitle, above the tick-all box) and step 2 (under the restorable
note) of Needs review, and on the single Safe screen, when at least one of the items the dialog
would move (the heading's items) is marked. `data-testid="protected-note"`.

- One item: "**<title> comes from a place macOS protects.** While in Quarantine, other programs on
  this Mac can read it (macOS protects it only in its own place). Delete it for good when you are
  sure."
- Several: "**<n> items come from places macOS protects: <t1>, <t2>, <t3> and <k> more.** While in
  Quarantine, other programs on this Mac can read them (macOS protects them only in their own
  place). Delete them for good when you are sure." (no "and <k> more" with three or fewer; two are
  joined by "and").

Not shown for Move to Trash, Delete for good, a tool command, or when no such item would move.

## Remove app, step 1

The existing warning gains one line while a ticked data folder is marked
(`data-testid="protected-app-note"`): "Its <label> comes from a place macOS protects. While in
Quarantine, other programs on this Mac can read it (macOS protects it only in its own place).
Delete it for good when you are sure." Several labels: "Its <label1> and <label2> come from places
macOS protects. ... read them (macOS protects them only in their own place). Delete them for good
when you are sure."

## Quarantine page

- A marked single item, or a marked folder of a project's group once the group is open, in state
  "In quarantine": under its path, small text
  (`data-testid="protected-item"`): "Other programs on this Mac can read it here; macOS protects it
  only in its own place."
- A run with such items: under its row, also while closed (`data-testid="protected-run"`):
  "Holds an item from a place macOS protects: other programs on this Mac can read it here. Delete
  it for good when you are sure." / "Holds <n> items from places macOS protects: other programs on
  this Mac can read them here. Delete them for good when you are sure."
