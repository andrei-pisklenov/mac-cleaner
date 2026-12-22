// Custom rules: rules written for this Mac, usually with the add-cleanup-rules skill. They are
// always in Needs review and show as Custom (constitution II).
//
// The Mac Cleaner project ships this file once, with an empty list, and never edits it again, so
// your rules survive `git pull`. Put each rule in its own file next to this one, with its tests,
// list it below, add its evidence section to docs/custom-rules-evidence.md and run
// `yarn rules-doc`. The loader (../custom-rules.ts) refuses a rule that is not Needs review, deletes
// with a tool command, or has an ID outside `custom/`.
import type { CustomRule } from '../types.ts';

export const CUSTOM_RULES: readonly CustomRule[] = [];
