// Removal, restore and purge. RemovalService validates every request again and runs them one at a
// time; this only connects it to the window.
import type { WebContents } from 'electron';

import { IPC } from '../../shared/api.ts';
import type { RemovalProgressView } from '../../shared/api.ts';
import type { RemovalService } from '../removalService.ts';
import type { Handle } from './trust.ts';

export function registerRemovalIpc(handle: Handle, removal: RemovalService, spaceChanged: () => void): void {
  // Every action that can free or take space ends with fresh disk numbers, also when it failed
  // halfway (moves to quarantine or the Trash on the same volume change nothing, which is fine).
  const thenSpace = <T>(work: Promise<T>): Promise<T> => work.finally(spaceChanged);
  // Progress goes back to the window that asked: titles and counts only, never paths.
  const progressTo = (sender: WebContents) => (progress: RemovalProgressView): void => {
    if (!sender.isDestroyed()) {
      sender.send(IPC.removalProgress, progress);
    }
  };
  handle(IPC.remove, (event, request: unknown) => {
    return thenSpace(removal.remove(request, progressTo(event.sender)));
  });
  handle(IPC.removeApp, (_event, request: unknown) => {
    return thenSpace(removal.removeApp(request));
  });
  handle(IPC.quarantine, () => {
    return removal.quarantine();
  });
  handle(IPC.restorePreview, (_event, runId: unknown, items: unknown) => {
    return removal.restorePreview(runId, items);
  });
  handle(IPC.restore, (_event, runId: unknown, items: unknown, confirmed: unknown) => {
    return thenSpace(removal.restore(runId, items, confirmed));
  });
  handle(IPC.purge, (event, selection: unknown, typed: unknown) => {
    return thenSpace(removal.purge(selection, typed, progressTo(event.sender)));
  });
}
