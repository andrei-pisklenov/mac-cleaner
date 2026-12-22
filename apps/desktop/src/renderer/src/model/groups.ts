// Rows of a list. Findings that belong together (the node_modules folders of one project) are
// one row with one checkbox and one confirmation; removal still checks and moves each folder.
import type { FindingView, NounView } from '../../../shared/api.ts';
import { FOLDER_NOUN } from '../../../shared/nouns.ts';
import { insideLabel } from './bunch.ts';
import { groupDates } from './dates.ts';
import type { Dated } from './dates.ts';
import { countOf } from './nouns.ts';

export interface Entry {
  /** The group's ID, or the finding's own ID when it stands alone. */
  id: string;
  title: string;
  displayPath: string | null;
  /** The findings in this row, largest first. One for a finding that stands alone. */
  members: FindingView[];
  bytes: number;
}

/** A warning or fact, and the folders it applies to: empty when it applies to every one. */
interface Attributed {
  text: string;
  where: string[];
}

/** Rows for the findings, largest first. A group with one finding is shown like any finding. */
export function entriesOf(findings: readonly FindingView[]): Entry[] {
  const byId = new Map<string, FindingView[]>();
  for (const finding of findings) {
    const id = finding.group?.id ?? finding.id;
    const members = byId.get(id);
    if (members === undefined) {
      byId.set(id, [finding]);
    } else {
      members.push(finding);
    }
  }
  const entries = [...byId.entries()].map(([id, members]): Entry => {
    const sorted = [...members].sort((a, b) => b.bytes - a.bytes);
    const first = sorted[0];
    const group = sorted.length > 1 ? first?.group ?? null : null;
    return {
      id: group === null ? first?.id ?? id : id,
      title: group?.title ?? first?.title ?? '',
      displayPath: group?.displayPath ?? first?.displayPath ?? null,
      members: sorted,
      bytes: sorted.reduce((sum, f) => sum + f.bytes, 0),
    };
  });
  return entries.sort((a, b) => b.bytes - a.bytes);
}

/** The entry that shows this finding or group ID. */
export function entryFor(entries: readonly Entry[], id: string | null): Entry | null {
  if (id === null) {
    return null;
  }
  return entries.find((e) => e.id === id || e.members.some((m) => m.id === id)) ?? null;
}

/** Where a member lies inside its group's folder ("packages/app/node_modules"). */
export function memberLabel(entry: Entry, finding: FindingView): string {
  const own = finding.displayPath;
  return own === null ? finding.title : insideLabel(entry.displayPath ?? undefined, own);
}

/** Each distinct text once, in first-seen order, with the members it belongs to. */
export function attribute(entry: Entry, pick: (finding: FindingView) => readonly string[]): Attributed[] {
  const where = new Map<string, string[]>();
  for (const member of entry.members) {
    for (const text of new Set(pick(member))) {
      const list = where.get(text);
      if (list === undefined) {
        where.set(text, [memberLabel(entry, member)]);
      } else {
        list.push(memberLabel(entry, member));
      }
    }
  }
  return [...where.entries()].map(([text, list]) => ({
    text,
    where: list.length === entry.members.length ? [] : list,
  }));
}

/** A warning with the folders it applies to, when it does not apply to every folder in the row. */
export function attributedText(item: Attributed): string {
  return item.where.length === 0 ? item.text : `${item.text} (in ${item.where.join(', ')})`;
}

export function memberIds(entries: readonly Entry[]): string[] {
  return entries.flatMap((e) => e.members.map((m) => m.id));
}

/** The noun of a row's group (folder when it stands alone or the rule names none). */
export function entryNoun(entry: Entry): NounView {
  return entry.members[0]?.group?.noun ?? FOLDER_NOUN;
}

/** What a group's members are: one project's folders, or one System folder's files. */
export function memberNoun(entry: Entry, count: number): string {
  return countOf(count, entryNoun(entry));
}

/** A row's size, dates and title, as the list orders it. */
export function entryDated(entry: Entry): Dated {
  return { bytes: entry.bytes, title: entry.title, ...groupDates(entry.members) };
}
