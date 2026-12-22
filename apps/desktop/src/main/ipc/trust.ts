// Only the app's own page may call the main process. Every IPC handler is registered through
// `handle`, which checks the sender frame before the handler runs, so a new handler cannot forget it.
import type { IpcMain, IpcMainInvokeEvent } from 'electron';

/**
 * The app's own page: the built page on the app's own scheme (appProtocol.ts), or the dev server's
 * origin when run from source (`yarn dev`).
 */
export interface AppPage {
  pageUrl: string;
  devServerUrl: string | undefined;
}

/** True only for a frame showing the app's own page. */
export function isTrustedSender(frameUrl: string | undefined, page: AppPage): boolean {
  if (frameUrl === undefined) {
    return false;
  }
  let url: URL;
  try {
    url = new URL(frameUrl);
  } catch {
    return false;
  }
  if (page.devServerUrl !== undefined) {
    return url.origin === new URL(page.devServerUrl).origin;
  }
  // app: is not a scheme the URL parser knows, so its origin reads "null": compare the parts.
  const own = new URL(page.pageUrl);
  return url.protocol === own.protocol && url.host === own.host && url.pathname === own.pathname;
}

type Handler = (event: IpcMainInvokeEvent, ...args: unknown[]) => unknown;
/** Registers a handler for `channel` that runs only for requests from the app's own page. */
export type Handle = (channel: string, handler: Handler) => void;

export function trustedHandle(ipc: Pick<IpcMain, 'handle'>, page: AppPage): Handle {
  return (channel, handler) => {
    ipc.handle(channel, (event, ...args: unknown[]) => {
      if (!isTrustedSender(event.senderFrame?.url, page)) {
        throw new Error('Refused: request did not come from the app window');
      }
      return handler(event, ...args);
    });
  };
}
