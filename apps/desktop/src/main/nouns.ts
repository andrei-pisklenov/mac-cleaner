import { RULES } from '@mac-cleaner/core';

import type { NounView } from '../shared/api.ts';
import { FOLDER_NOUN } from '../shared/nouns.ts';

/**
 * What one item of a group is called, from the rule that made the group ("<rule id>#<key>"):
 * the rule's memberNoun, or folder. Also for quarantine runs and log lines, which keep only the
 * group's ID. Looked up in core's RULES (custom rules included); the smoke and end-to-end
 * fixture rule names no members, so its groups are folders either way.
 */
export function groupNoun(groupId: string): NounView {
  const hash = groupId.indexOf('#');
  const ruleId = hash < 0 ? groupId : groupId.slice(0, hash);
  const noun = RULES.find((rule) => rule.id === ruleId)?.memberNoun;
  return noun === undefined ? FOLDER_NOUN : { one: noun.one, many: noun.many };
}
