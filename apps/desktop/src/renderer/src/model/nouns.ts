// What a group's items are called: the rule's noun ("reports"), or folders.
import type { NounView } from '../../../shared/api.ts';
import { FOLDER_NOUN } from '../../../shared/nouns.ts';
import { plural } from './format.ts';

/** "3 folders", "12 reports": a group's items counted with the group's own noun. */
export function countOf(count: number, noun: NounView | undefined): string {
  const n = noun ?? FOLDER_NOUN;
  return plural(count, n.one, n.many);
}

/**
 * "9 folders" when every item is a group of folders ("40 reports" when all are groups of reports),
 * else "10 folders and files": items standing alone may be files (an installer). Each entry gives
 * an item's member count and its group's noun.
 */
export function pathsLabel(items: readonly { size: number; noun?: NounView | undefined }[]): string {
  const total = items.reduce((sum, item) => sum + item.size, 0);
  const nouns = new Set(items.map((item) => (item.noun ?? FOLDER_NOUN).many));
  const first = items[0]?.noun ?? FOLDER_NOUN;
  return items.every((item) => item.size > 1) && nouns.size === 1
    ? plural(total, first.one, first.many)
    : plural(total, 'folder or file', 'folders and files');
}
