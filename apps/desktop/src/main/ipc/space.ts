// The sidebar's disk numbers and its Trash and quarantine lines: numbers only, never paths. Main
// pushes them to the window after every change (see diskSpace.ts and heldSpace.ts).
import path from 'node:path';

import { BrowserWindow } from 'electron';

import { IPC } from '../../shared/api.ts';
import type { DiskSpace, HeldSpace } from '../../shared/api.ts';
import type { Desktop } from '../desktop.ts';
import type { Handle } from './trust.ts';

function broadcast(channel: string, value: unknown): void {
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.webContents.isDestroyed()) {
      win.webContents.send(channel, value);
    }
  }
}

/** Sends the disk space to every open window. */
export function broadcastDiskSpace(disk: DiskSpace): void {
  broadcast(IPC.diskSpace, disk);
}

/** Sends what the Trash and quarantine hold to every open window. */
export function broadcastHeldSpace(held: HeldSpace): void {
  broadcast(IPC.heldSpaceChanged, held);
}

/**
 * The Trash and quarantine lines. Open Trash shows the home's Trash in Finder; a test run's
 * Desktop opens nothing (it would take focus) and answers false.
 */
export function registerSpaceIpc(
  handle: Handle,
  read: () => Promise<HeldSpace | null>,
  desktop: Desktop,
  home: string,
): void {
  handle(IPC.heldSpace, async (): Promise<HeldSpace> => {
    // A long Trash walk goes on in the background; its result arrives through onHeldSpace.
    return (await read()) ?? { trash: null, quarantineBytes: 0 };
  });
  handle(IPC.openTrash, () => {
    return desktop.openFolder(path.join(home, '.Trash'));
  });
}
