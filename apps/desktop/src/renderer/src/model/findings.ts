// How the lists treat a finding: whether it can be ticked, which removal buttons apply, and the
// texts that say so. Pure, so the rows, the details and the dialogs say the same.
import type { FindingView, ListName, RemovalMode } from '../../../shared/api.ts';
import { FOLDER_NOUN } from '../../../shared/nouns.ts';
import { formatSize, plural } from './format.ts';
import { entryNoun, memberNoun } from './groups.ts';
import type { Entry } from './groups.ts';

/** Text for System items: shown only, removing them needs an admin password. */
const SYSTEM_REMOVAL = 'Shown only. Removing it needs an admin password; Mac Cleaner does not do that';

/**
 * Path items that nothing waits for: they go to the Trash or quarantine with the footer buttons.
 * Tool-command items (Docker build cache) are never selected; each runs on its own from its details.
 */
export function isSelectable(finding: FindingView): boolean {
  return finding.removal === 'quarantine' && finding.blockedBy.length === 0;
}

/** A Safe tool-command item that nothing waits for: the app can run its tool's command. */
export function canRunCommand(finding: FindingView): boolean {
  return finding.removal === 'permanent' && finding.list === 'safe' && finding.toolCommand !== null && finding.blockedBy.length === 0;
}

/**
 * The footer's buttons, most prominent first. Safe items: the Trash, quarantine, or delete for
 * good. Needs review items: quarantine or the Trash; they are deleted for good only from Quarantine.
 */
export const LIST_MODES: Record<ListName, readonly RemovalMode[]> = {
  safe: ['trash', 'quarantine', 'permanent'],
  review: ['quarantine', 'trash'],
  system: [],
};

export const MODE_LABEL: Record<RemovalMode, string> = {
  trash: 'Move to Trash',
  quarantine: 'Move to Quarantine',
  permanent: 'Delete for good',
};

/**
 * A size the scan does not know (FindingView.sizeUnknown): a tool that cannot say beforehand how
 * much it frees (pnpm store prune), a System item macOS does not size (Time Machine local
 * snapshots), or a report item that could not be measured (a macOS installer).
 */
export function sizeUnknown(finding: FindingView): boolean {
  return finding.sizeUnknown;
}

/** The findings' sizes added up, without those something else already counts (Docker's disk). */
export function totalBytes(findings: readonly FindingView[]): number {
  return findings.reduce((sum, f) => sum + (f.countedElsewhere ? 0 : f.bytes), 0);
}

export function sizeLabel(finding: FindingView): string {
  if (sizeUnknown(finding)) {
    return 'Size unknown';
  }
  return formatSize(finding.bytes, finding.partial);
}

/** A group's total size: unknown when every member's is, else a lower bound when any member's is or is unknown. */
export function entrySize(entry: Entry): string {
  if (entry.members.every(sizeUnknown)) {
    return 'Size unknown';
  }
  return formatSize(entry.bytes, entry.members.some((m) => m.partial || sizeUnknown(m)));
}

/** The line under the details' title: the size, and how many items and files it holds. */
export function entrySummary(entry: Entry): string {
  const only = entry.members.length === 1 ? entry.members[0] : undefined;
  if (only !== undefined) {
    return `${sizeLabel(only)}${only.files === null ? '' : ` · ${plural(only.files, 'file', 'files')}`}`;
  }
  const head = `${entrySize(entry)} · ${memberNoun(entry, entry.members.length)}`;
  // Files are counted inside folders; a group of files (reports) says it with its own count.
  if (!membersAreFolders(entry)) {
    return head;
  }
  const files = entry.members.reduce((sum, m) => sum + (m.files ?? 0), 0);
  return `${head} · ${plural(files, 'file', 'files')}`;
}

/** A report-only item that shows at least one command for the user to run. */
function userRunsCommand(finding: FindingView): boolean {
  return finding.command !== null || finding.cleanup.length > 0;
}

/** What a row adds when its item has cleanup commands: they are in the details, never one of them alone. */
export const COMMANDS_NOTE = 'Commands in its details';

/** The tooltip of a row without a checkbox: why it cannot be ticked. */
export function notSelectableReason(finding: FindingView): string {
  if (finding.list === 'system') {
    return 'Shown only';
  }
  switch (finding.removal) {
    case 'quarantine':
      return 'Waits until an app quits';
    case 'permanent':
      return 'Removed on its own, from its details';
    case 'report':
      // The same words as the row's note: the Trash and installers have no command to run.
      return userRunsCommand(finding) ? 'You run the command yourself' : 'Shown only; you remove it yourself';
  }
}

/** The tooltip of a group row without a checkbox. */
export function groupNotSelectableReason(entry: Entry): string {
  return entry.members[0]?.list === 'system' ? 'Shown only' : 'Waits until an app quits';
}

/** The line under a row's title when it has no path to show: its command, or how it goes. */
export function rowNote(finding: FindingView): string {
  if (finding.cleanup.length > 0) {
    return COMMANDS_NOTE;
  }
  if (finding.command !== null) {
    return finding.command;
  }
  if (finding.toolCommand !== null) {
    return finding.toolCommand;
  }
  return finding.removal === 'report' ? 'Shown only; you remove it yourself' : 'Removed with the tool’s own command';
}

/** "Move to Trash, Move to Quarantine (…) or Delete for good": the list's buttons, in their order. */
function choicesText(kind: ListName): string {
  const labels = LIST_MODES[kind].map((mode) => (mode === 'quarantine'
    ? `${MODE_LABEL[mode]} (restorable for the time set in Settings)`
    : MODE_LABEL[mode]));
  const last = labels.pop();
  const choices = labels.length === 0 ? last ?? '' : `${labels.join(', ')} or ${last ?? ''}`;
  return kind === 'review' ? `${choices}; deleted for good only from Quarantine` : choices;
}

/** The details' "Removal" line for one finding. */
export function removalText(finding: FindingView, kind: ListName): string {
  if (kind === 'system') {
    return SYSTEM_REMOVAL;
  }
  switch (finding.removal) {
    case 'permanent':
      return 'Deleted for good by the tool itself; it cannot go to the Trash or quarantine';
    case 'report':
      return userRunsCommand(finding) ? 'Shown only; you run the command yourself' : 'Shown only; you remove it yourself';
    case 'quarantine':
      return choicesText(kind);
  }
}

/** The details' "Removal" line for a group: how each member goes, with the list's own buttons. */
export function groupRemovalText(entry: Entry, kind: ListName): string {
  if (kind === 'system') {
    return SYSTEM_REMOVAL;
  }
  return `Each ${entryNoun(entry).one} goes on its own, with the buttons below the list: ${choicesText(kind)}`;
}

/** The heading over a group's members in the details, named with the group's noun ("Reports"). */
export function membersHeading(entry: Entry, kind: ListName): string {
  const many = entryNoun(entry).many;
  const title = `${many.charAt(0).toUpperCase()}${many.slice(1)}`;
  return kind === 'system' ? title : `${title} · each one is checked again and moved on its own`;
}

/** Whether a group's members are folders (a project's node_modules) or files (crash reports, logs). */
export function membersAreFolders(entry: Entry): boolean {
  return entryNoun(entry).many === FOLDER_NOUN.many;
}
