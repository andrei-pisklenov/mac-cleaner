// The Large folders view: read only, never during a scan. The window names folders by the IDs of
// an earlier view; their paths stay here.
import { IPC } from '../../shared/api.ts';
import type { Desktop } from '../desktop.ts';
import type { LargeFoldersService } from '../largeFoldersService.ts';
import type { Handle } from './trust.ts';

export function registerLargeFoldersIpc(handle: Handle, largeFolders: LargeFoldersService, desktop: Desktop): void {
  handle(IPC.largeFolders, (event, id: unknown, fresh: unknown) => {
    const { sender } = event;
    return largeFolders.open(id, fresh, (progress) => {
      if (!sender.isDestroyed()) {
        sender.send(IPC.largeFoldersProgress, progress);
      }
    });
  });
  handle(IPC.cancelLargeFolders, () => {
    largeFolders.cancel();
  });
  handle(IPC.revealLargeFolder, (_event, id: unknown): boolean => {
    const target = largeFolders.pathOf(id);
    return target !== null && desktop.reveal(target);
  });
}
