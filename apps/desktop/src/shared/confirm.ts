// The typed confirmation, shared by the main process and the window (no Node code here). Core
// checks the same word with its own constant; confirm.test.ts in main checks that they match.

/** The word every irreversible or Needs review confirmation asks for. */
export const CONFIRM_WORD = 'delete';
