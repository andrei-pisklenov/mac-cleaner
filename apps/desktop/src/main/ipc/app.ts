// App information and the links the window may open: Full Disk Access settings and rule sources.
import { RULES_VERSION } from '@mac-cleaner/core';

import { IPC } from '../../shared/api.ts';
import type { AppInfo, DiskSpace, FullDiskAccess } from '../../shared/api.ts';
import type { Desktop } from '../desktop.ts';
import type { ScanService } from '../scanService.ts';
import type { Handle } from './trust.ts';

const FULL_DISK_ACCESS_SETTINGS = 'x-apple.systempreferences:com.apple.preference.security?Privacy_AllFiles';

export function registerAppIpc(
  handle: Handle,
  scanner: ScanService,
  desktop: Desktop,
  fullDiskAccess: () => Promise<FullDiskAccess>,
  readDisk: () => Promise<DiskSpace | null>,
): void {
  handle(IPC.info, async (): Promise<AppInfo> => {
    return {
      node: process.versions.node,
      rulesVersion: RULES_VERSION,
      fullDiskAccess: await fullDiskAccess(),
      disk: await readDisk(),
    };
  });

  handle(IPC.openSource, async (_event, url: unknown): Promise<boolean> => {
    if (typeof url !== 'string' || !scanner.allowedSourceUrls.has(url) || !url.startsWith('https://')) {
      return false;
    }
    return desktop.openUrl(url);
  });

  handle(IPC.openFullDiskAccessSettings, async () => {
    await desktop.openUrl(FULL_DISK_ACCESS_SETTINGS);
  });
}
