// The sections of a findings list (ready now or "You can choose", waits until an app quits,
// removed by its own tool or shown only) and what their headers say. A section can be closed;
// its header still counts its items and, while closed, how many of them are ticked.
import type { FindingView, ListName } from '../../../shared/api.ts';
import { canRunCommand, isSelectable, totalBytes } from './findings.ts';
import { formatBytes, formatNumber, plural } from './format.ts';
import type { Entry } from './groups.ts';

/** The sections in the order the list shows them. */
export const SECTION_KEYS = ['ready', 'waiting', 'byTool'] as const;
export type SectionKey = typeof SECTION_KEYS[number];

/** The section a finding is listed in. */
export function sectionOf(finding: FindingView): SectionKey {
  if (finding.removal !== 'quarantine') {
    return 'byTool';
  }
  return finding.blockedBy.length > 0 ? 'waiting' : 'ready';
}

/** The findings of each section of a list. */
export interface ListSections {
  /** Moved by the app and ready now (Safe: "Ready"; Needs review: "You can choose"). */
  ready: FindingView[];
  /** Moved by the app once an app quits. */
  waiting: FindingView[];
  /** Removed by its own tool, or shown only. */
  byTool: FindingView[];
}

/** One list's findings, split as the list shows them, each section in the findings' order. */
export function listSections(findings: readonly FindingView[]): ListSections {
  const sections: ListSections = { ready: [], waiting: [], byTool: [] };
  for (const finding of findings) {
    sections[sectionOf(finding)].push(finding);
  }
  return sections;
}

/** Rows with at least one ticked item that can be ticked: the count the footer gives. */
export function selectedRows(rows: readonly Entry[], checkedIds: ReadonlySet<string>): Entry[] {
  return rows.filter((e) => e.members.some((m) => checkedIds.has(m.id) && isSelectable(m)));
}

/** A section's name, with what decides how its items go for the tool section. */
function sectionName(list: ListName, key: SectionKey, members: readonly FindingView[]): string {
  switch (key) {
    case 'ready':
      return list === 'safe' ? 'Ready' : 'You can choose';
    case 'waiting':
      return 'Waits until an app quits';
    case 'byTool':
      if (list === 'system') {
        return 'Shown only';
      }
      return `Removed by its own tool · ${members.some(canRunCommand) ? 'one at a time' : 'you run the command'}`;
  }
}

/**
 * A section's header: its name, item count (a project's folders are one item) and size, and
 * " · N selected" when `selected` is above 0 (given only while the section is closed).
 */
export function sectionHeader(list: ListName, key: SectionKey, rows: readonly Entry[], selected = 0): string {
  const members = rows.flatMap((e) => e.members);
  const bytes = totalBytes(members);
  const count = selected > 0 ? ` · ${formatNumber(selected)} selected` : '';
  // No size when something else counts all of it: "0 bytes" beside a row with a size would look wrong.
  const size = members.length > 0 && members.every((f) => f.countedElsewhere) ? '' : ` · ${formatBytes(bytes)}`;
  return `${sectionName(list, key, members)} · ${plural(rows.length, 'item', 'items')}${size}${count}`;
}
