// What the main process asks macOS to show: an item in Finder, a web page or System Settings, a
// folder. Each brings another app to the front, so a test run (smoke and end-to-end tests, which
// must never take the user's focus) gets one that does nothing and answers false.
import { shell } from 'electron';

export interface Desktop {
  /** Shows the item in a Finder window. */
  reveal: (target: string) => boolean;
  /** Opens a URL in its app: the browser, or System Settings for an x-apple.systempreferences URL. */
  openUrl: (url: string) => Promise<boolean>;
  /** Opens a folder in Finder (the Trash). */
  openFolder: (folder: string) => Promise<boolean>;
}

const macDesktop: Desktop = {
  reveal: (target) => {
    shell.showItemInFolder(target);
    return true;
  },
  openUrl: async (url) => {
    await shell.openExternal(url);
    return true;
  },
  openFolder: async (folder) => (await shell.openPath(folder)) === '',
};

const testDesktop: Desktop = {
  reveal: () => false,
  openUrl: () => Promise.resolve(false),
  openFolder: () => Promise.resolve(false),
};

/** Finder and the browser in the app; nothing at all in a test run. */
export function desktopFor(test: boolean): Desktop {
  return test ? testDesktop : macDesktop;
}
