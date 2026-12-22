// Older iPhone and iPad backups in ~/Library/Application Support/MobileSync/Backup. The newest
// backup of each device is always kept; older ones are usually archived copies, so every one is
// offered with a warning. Evidence: docs/rules-evidence.md, section 27.
import { lstat, readdir } from 'node:fs/promises';
import path from 'node:path';

import { deniedReason } from '../../deny.ts';
import { isoDay, plistValue, plural } from '../helpers.ts';
import { EVIDENCE } from '../sources.ts';
import type { Candidate, Rule, RuleOutcome, ScanContext } from '../types.ts';

const BACKUPS = ['Library', 'Application Support', 'MobileSync', 'Backup'];

/**
 * Archived copies usually carry the date and time after the device's folder name (community
 * sources only; Apple documents no naming). Shown as a fact, never relied on.
 */
const ARCHIVED_SUFFIX = /-(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})(\d{2})$/;

interface BackupInfo {
  folder: string;
  name: string;
  device: string;
  deviceName: string;
  date: Date;
  archived: boolean;
}

/**
 * The backup in `folder`, or null when its Info.plist does not say whose and from when it is. The
 * file also holds the phone number, serial number and IMEI: only these keys are read.
 */
async function readBackup(ctx: ScanContext, folder: string): Promise<BackupInfo | null> {
  const info = path.join(folder, 'Info.plist');
  const shownName = (await plistValue(ctx, info, 'Device Name'))?.trim();
  const deviceName = shownName === undefined || shownName === '' ? null : shownName;
  const dateText = await plistValue(ctx, info, 'Last Backup Date');
  const device = await plistValue(ctx, info, 'Unique Identifier') ?? await plistValue(ctx, info, 'Target Identifier');
  const date = dateText === null ? null : new Date(dateText);
  if (deviceName === null || device === null || date === null || Number.isNaN(date.getTime())) {
    return null;
  }
  const name = path.basename(folder);
  return { folder, name, device: device.toLowerCase(), deviceName, date, archived: ARCHIVED_SUFFIX.test(name) };
}

/** The backups to offer: all but the newest of each device. */
export function olderBackups(
  backups: readonly BackupInfo[],
): { offered: BackupInfo[]; newest: Map<string, BackupInfo> } {
  const newest = new Map<string, BackupInfo>();
  for (const backup of backups) {
    const current = newest.get(backup.device);
    if (current === undefined || backup.date.getTime() > current.date.getTime()) {
      newest.set(backup.device, backup);
    }
  }
  return { offered: backups.filter((b) => newest.get(b.device) !== b), newest };
}

export const iosBackupsOld: Rule = {
  id: 'backups/ios-old',
  version: 1,
  list: 'review',
  title: 'Older iPhone or iPad backup',
  why: 'A backup Finder made of an iPhone or iPad. A newer backup of the same device is kept; this one is '
    + 'older, usually because it was archived so later backups would not replace it.',
  after: 'The device can no longer be restored to the state of this backup. The newest backup of the device '
    + 'stays.',
  risk: 'Apple: after you delete a backup, you can’t recover it. An older or archived backup may be the only copy '
    + 'of photos, messages or app data you deleted from the device since. In Finder, Manage Backups shows the '
    + 'same backups.',
  action: { kind: 'quarantine' },
  sources: [{
    kind: 'official',
    title: 'Locate and manage backups of your iPhone, iPad, and iPod touch | Apple Support',
    url: 'https://support.apple.com/108809',
  }],
  evidence: `${EVIDENCE}#27-iphoneipad-backups-libraryapplication-supportmobilesyncbackup`,
  roots: (ctx) => [path.join(ctx.home, ...BACKUPS)],
  find: async (ctx): Promise<RuleOutcome> => {
    const root = path.join(ctx.home, ...BACKUPS);
    let names: string[];
    try {
      names = await readdir(root);
    } catch (error: unknown) {
      return (error as NodeJS.ErrnoException).code === 'ENOENT'
        ? { status: 'none', reason: 'There are no iPhone or iPad backups' }
        : { status: 'not-checked', reason: 'The iPhone and iPad backups could not be read; this needs Full Disk Access' };
    }
    const backups: BackupInfo[] = [];
    let unknown = 0;
    /** Folders not looked into: links, another user's or protected ones. */
    let skipped = 0;
    for (const name of names.sort()) {
      ctx.signal?.throwIfAborted();
      if (name.startsWith('.')) {
        continue;
      }
      const folder = path.join(root, name);
      const stats = await lstat(folder).catch(() => null);
      if (stats === null || !(stats.isDirectory() || stats.isSymbolicLink())) {
        continue; // Gone, or a plain file: not a backup.
      }
      if (stats.isSymbolicLink() || stats.uid !== ctx.uid || deniedReason(folder, ctx.home) !== null) {
        skipped += 1;
        continue;
      }
      const backup = await readBackup(ctx, folder);
      if (backup === null) {
        unknown += 1; // Whose and from when unknown: never offered, and it may be some device's newest.
        continue;
      }
      backups.push(backup);
    }
    if (unknown > 0) {
      // A backup that could not be read may be the newest of a device: offer nothing.
      return { status: 'not-checked', reason: `${plural(unknown, 'backup', 'backups')} could not be read, so it is not clear which backup is the newest of each device` };
    }
    const { offered, newest } = olderBackups(backups);
    // Harmless for what is offered (a backup is offered only next to a newer one of the same device
    // that was read), but the user should know these were not looked at.
    const skippedNote = skipped === 0
      ? ''
      : skipped === 1
        ? '1 backup folder that is a link or belongs to another user was not read'
        : `${plural(skipped, 'backup folder', 'backup folders')} that are links or belong to another user were not read`;
    const candidates: Candidate[] = offered.map((backup) => {
      const kept = newest.get(backup.device);
      return {
        key: path.relative(ctx.home, backup.folder),
        title: `Backup of ${backup.deviceName} from ${isoDay(backup.date)}`,
        path: backup.folder,
        facts: [
          `Backup of ${backup.deviceName}, made on ${isoDay(backup.date)} (Info.plist)`,
          ...(kept === undefined ? [] : [`A newer backup of this device, from ${isoDay(kept.date)}, is kept`]),
          ...(backup.archived ? ['Its folder name ends with a date and time, as archived copies usually do'] : []),
          ...(skippedNote === '' ? [] : [skippedNote]),
        ],
        blockedBy: [],
        // No source says how Finder marks an archived backup, so every older one gets the warning.
        warnings: ['An older backup is usually an archived one: you or Finder kept it on purpose so later backups would '
          + 'not replace it.'],
      };
    });
    return candidates.length > 0
      ? { status: 'found', candidates }
      : {
          status: 'none',
          reason: (backups.length === 0 ? 'No readable backups' : 'Only the newest backup of each device is there')
            + (skippedNote === '' ? '' : ` (${skippedNote})`),
        };
  },
};
