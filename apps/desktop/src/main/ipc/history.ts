// History and the cleanup statistics: both only read the quarantine records and the action log of
// this home folder; nothing leaves the Mac.
import { IPC } from '../../shared/api.ts';
import type { RemovalService } from '../removalService.ts';
import type { ScanService } from '../scanService.ts';
import { cleanupStatsView } from '../statsService.ts';
import type { Handle } from './trust.ts';

export function registerHistoryIpc(
  handle: Handle,
  home: string,
  removal: RemovalService,
  scanner: ScanService,
  isolated: boolean,
): void {
  handle(IPC.history, () => {
    return removal.history();
  });
  handle(IPC.stats, () => {
    return cleanupStatsView(home, scanner.rules, new Date(), isolated);
  });
}
