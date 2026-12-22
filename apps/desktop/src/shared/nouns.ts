// What one item of a group is called, shared by the main process and the window (no Node code).
import type { NounView } from './api.ts';

/** The default: a group is a set of folders unless its rule names its items (Rule.memberNoun). */
export const FOLDER_NOUN: NounView = { one: 'folder', many: 'folders' };
