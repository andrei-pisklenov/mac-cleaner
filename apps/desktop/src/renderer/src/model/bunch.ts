// Items of one group shown together in History, Quarantine and the removal results (a project's
// folders as one line), and the folder they share.
import type { NounView } from '../../../shared/api.ts';

/** A group as journal entries and log lines carry it. */
interface GroupRef {
  id: string;
  title: string;
  displayPath?: string;
  noun?: NounView;
}

/** Items of one group together, or one item standing alone (`group` null). */
export interface Bunch<T> {
  key: string;
  group: GroupRef | null;
  members: T[];
}

/**
 * Bunches items by `keyOf` (null: the item stands alone), in first-seen order. With `adjacent`,
 * only neighbours are joined, so History keeps separate actions on the same group apart.
 * A group with one member stands alone.
 */
export function bunch<T>(
  items: readonly T[],
  keyOf: (item: T) => string | null,
  groupOf: (item: T) => GroupRef | null,
  options: { adjacent?: boolean } = {},
): Bunch<T>[] {
  const bunches: Bunch<T>[] = [];
  const rawKeys: (string | null)[] = [];
  const open = new Map<string, Bunch<T>>();
  items.forEach((item, index) => {
    const key = keyOf(item);
    let target: Bunch<T> | undefined;
    if (key !== null) {
      target = options.adjacent === true ? (rawKeys.at(-1) === key ? bunches.at(-1) : undefined) : open.get(key);
    }
    if (target !== undefined) {
      target.members.push(item);
      return;
    }
    // Unique React key: the same group can appear again in History, for a later action.
    const created: Bunch<T> = { key: `${key ?? ''}#${String(index)}`, group: key === null ? null : groupOf(item), members: [item] };
    bunches.push(created);
    rawKeys.push(key);
    if (key !== null) {
      open.set(key, created);
    }
  });
  return bunches.map((b) => (b.members.length > 1 ? b : { ...b, group: null }));
}

/** Where a path lies inside a group's folder, or the path itself. */
export function insideLabel(groupPath: string | undefined, own: string): string {
  return groupPath !== undefined && own.startsWith(`${groupPath}/`) ? own.slice(groupPath.length + 1) : own;
}

/** The folder all paths share ("~/work/app" for its node_modules folders), shown once. */
export function commonFolder(paths: readonly string[]): string | undefined {
  const split = paths.map((p) => p.split('/'));
  const first = split[0];
  if (first === undefined) {
    return undefined;
  }
  let length = 0;
  while (length < first.length - 1 && split.every((parts) => parts[length] === first[length])) {
    length += 1;
  }
  return length === 0 ? undefined : first.slice(0, length).join('/');
}
