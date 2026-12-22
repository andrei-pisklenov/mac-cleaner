// What each findings list is called and how it looks, the same in the sidebar, the lists, Large
// folders and the statistics.
import type { ListName } from '../../../shared/api.ts';

/** The list's name everywhere it is shown. */
export const LIST_TITLE: Record<ListName, string> = {
  safe: 'Safe to remove',
  review: 'Needs review',
  system: 'System',
};

/** The colour class suffix of the list's tiles, chips and sidebar icon (`tone-…`, `chip …`). */
export const LIST_TONE: Record<ListName, string> = {
  safe: 'safe',
  review: 'review',
  system: 'sys',
};

/** Each list's page texts. */
export const LIST_TEXT: Record<ListName, {
  title: string;
  sub: string;
  /** What a scan puts into the list, shown before the first one. */
  empty: string;
  why: string;
  tone: string;
  icon: 'safe' | 'review' | 'system';
}> = {
  safe: {
    title: LIST_TITLE.safe,
    sub: 'Each item matches a fixed rule backed by the tool’s own documentation.',
    empty: 'A scan lists the caches and downloads that tools and apps rebuild by themselves, each with the documentation that proves it.',
    why: 'Why it is safe',
    tone: LIST_TONE.safe,
    icon: 'safe',
  },
  review: {
    title: LIST_TITLE.review,
    sub: 'Probably not needed, but you decide. Each item says what you accept by removing it.',
    empty: 'A scan lists what you probably no longer need, such as old installers and leftovers of removed apps, each with what you accept by removing it.',
    why: 'Why it is listed',
    tone: LIST_TONE.review,
    icon: 'review',
  },
  system: {
    title: LIST_TITLE.system,
    sub: 'Found outside your home folder, where removing needs an admin password. Shown only: Mac Cleaner '
      + 'does not remove these.',
    empty: 'A scan lists what it finds outside your home folder. These items are shown only.',
    why: 'Why it is listed',
    tone: LIST_TONE.system,
    icon: 'system',
  },
};
