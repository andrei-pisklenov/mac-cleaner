# Contract: window API and details

## API

- `FindingView.cleanup: CleanupOptionView[]` and `FindingView.cleanupNote: string | null`: see the
  [data model](../data-model.md).
- `copyCommand(findingId: string, optionId: string | null): Promise<boolean>`, on the same channel.
  `null` copies the single command of a report item, as before. The main process accepts only strings of
  the usual ID form, looks both up in its latest scan and returns `false` when either is not there. It
  never takes command text from the window.

## Details

- Section "Clean it yourself in Terminal", in place of "Run it yourself in Terminal", with the note
  first when there is one, then the groups in order.
- Each option (`data-testid="cleanup-option"`): title, command, Copy button, then for a deleting one
  "Deletes", "Stays", "Asks first: yes / no" and "Can you get it back?". A listing one carries "Only
  shows, deletes nothing".
- The Copy button's accessible name is "Copy: <option title>", with the model's name for models; after
  copying it reads "Copied", and only that one.
- A warning is text, not only a colour.
- The section ends with "Mac Cleaner never runs these commands."
- It is shown the same while the item waits (Ollama is running).

## Rows

- An item with options says "Commands in its details" and shows none of them. A waiting row keeps its
  reason, followed by the same words.
- Tooltip of the missing checkbox: "You run the command yourself", as today.
