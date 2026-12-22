// The services as the unit tests build them, on a fake home in the temporary folder. Their system
// probe is always isolated, so no test asks this Mac about its processes, Spotlight or tools
// (constitution, Principle VI). Imported by tests only.
import path from 'node:path';

import { APP_USER_DATA_FOLDER } from '@mac-cleaner/core';

import { RemovalService } from './removalService.ts';
import type { RemovalServiceOptions } from './removalService.ts';
import { ScanService } from './scanService.ts';
import type { ScanServiceOptions } from './scanService.ts';
import { SettingsStore } from './settings.ts';
import { refusingTrash } from './trash.ts';

export function testScanner(home: string, extra: Partial<ScanServiceOptions> = {}): ScanService {
  return new ScanService({
    home,
    env: {},
    uid: process.getuid?.() ?? -1,
    ownPid: process.pid,
    checkFullDiskAccess: () => Promise.resolve('granted'),
    ...extra,
    isolated: true,
  });
}

/** A removal service on `home`, with its own scanner and settings unless given, and a Trash that refuses. */
export function testRemoval(home: string, extra: Partial<RemovalServiceOptions> = {}): RemovalService {
  return new RemovalService({
    home,
    uid: -1,
    env: {},
    ownPid: process.pid,
    scanner: testScanner(home),
    settings: new SettingsStore(path.join(home, APP_USER_DATA_FOLDER)),
    trash: refusingTrash,
    ...extra,
    isolated: true,
  });
}
