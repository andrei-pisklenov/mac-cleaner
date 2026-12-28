// Scanning, and what the window may do with a finding of the latest scan: show it in Finder or
// copy its command. The window names findings by ID; the path or command comes from the scan.
import { clipboard } from 'electron';

import { IPC } from '../../shared/api.ts';
import type { ScanResult } from '../../shared/api.ts';
import type { Desktop } from '../desktop.ts';
import type { ScanService } from '../scanService.ts';
import type { Handle } from './trust.ts';
import { idString } from './validate.ts';

export function registerScanIpc(
  handle: Handle,
  scanner: ScanService,
  desktop: Desktop,
  otherWork: () => boolean,
): void {
  handle(IPC.scan, async (event): Promise<ScanResult> => {
    // Never at the same time as a Large folders measurement: both walk the disk.
    if (otherWork()) {
      return { status: 'busy' };
    }
    const { sender } = event;
    return scanner.run((progress) => {
      if (!sender.isDestroyed()) {
        sender.send(IPC.scanProgress, progress);
      }
    });
  });

  handle(IPC.cancelScan, () => {
    scanner.cancel();
  });

  handle(IPC.revealFinding, (_event, input: unknown): boolean => {
    const findingId = idString(input);
    if (findingId === null) {
      return false;
    }
    const target = scanner.pathOf(findingId);
    return target !== null && desktop.reveal(target);
  });

  handle(IPC.copyCommand, async (_event, input: unknown, option: unknown): Promise<boolean> => {
    const findingId = idString(input);
    const optionId = option === null ? null : idString(option);
    if (findingId === null || (option !== null && optionId === null)) {
      return false;
    }
    // The command comes from the latest scan, never from the window.
    const command = scanner.commandOf(findingId, optionId);
    if (command === null) {
      return false;
    }
    await clipboard.writeText(command);
    return true;
  });
}
