import { listTrash, sizeTrash } from '../../trash.ts';
import { plural } from '../helpers.ts';
import { EVIDENCE } from '../sources.ts';
import type { Rule } from '../types.ts';

/**
 * The Trash, report only (rules-evidence.md section 33): Mac Cleaner shows how much space it holds
 * and never empties it. Emptying deletes for good, and items the app moved there (Needs review items
 * too) are promised to stay until the user empties the Trash in Finder.
 */
export const trash: Rule = {
  id: 'trash',
  version: 1,
  list: 'safe',
  title: 'Trash',
  why: 'Files and folders you moved to the Trash, in Finder or with Mac Cleaner\'s "Move to Trash". They '
    + 'still use their space until the Trash is emptied.',
  after: 'Empty it in Finder (Finder › Empty Trash); Apple warns that emptied items are permanently deleted. '
    + 'Until then, File › Put Back returns an item to where it was. Mac Cleaner never empties the Trash.',
  action: { kind: 'report' },
  sources: [
    { kind: 'official', title: 'Delete files and folders on Mac | Apple Support', url: 'https://support.apple.com/guide/mac-help/delete-files-and-folders-on-mac-mchlp1093/mac' },
  ],
  evidence: `${EVIDENCE}#33-the-trash-trash-report-only`,
  roots: () => [],
  find: async (ctx) => {
    const listing = await listTrash(ctx.home);
    if (listing.status === 'missing') {
      return { status: 'none', reason: 'There is no Trash folder' };
    }
    if (listing.status === 'unreadable') {
      return { status: 'not-checked', reason: 'The Trash could not be read; it needs Full Disk Access' };
    }
    const { names } = listing;
    if (names.length === 0) {
      return { status: 'none', reason: 'The Trash is empty' };
    }
    const { bytes, unreadable } = await sizeTrash(listing, ctx.signal);
    return {
      status: 'found',
      candidates: [{
        key: 'home',
        bytes,
        facts: [
          `${plural(names.length, 'item', 'items')} in ~/.Trash`,
          ...(unreadable > 0 ? [`${plural(unreadable, 'entry', 'entries')} could not be read, so it may hold more`] : []),
          'The Trash of other drives is not counted',
        ],
        blockedBy: [],
      }],
    };
  },
};
