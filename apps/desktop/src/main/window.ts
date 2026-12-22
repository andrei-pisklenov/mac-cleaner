// The app's one window: how it is created and shown, the packaged app's menu, and the hold that
// keeps a removal from being stopped halfway by closing the window or quitting.
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { app, BrowserWindow, dialog, Menu } from 'electron';

import { LOCALE_SWITCH } from '../shared/api.ts';
import { APP_PAGE_URL } from './appProtocol.ts';
import type { AppPage } from './ipc/trust.ts';
import { QuitGuard } from './quitGuard.ts';
import type { RemovalService } from './removalService.ts';

const here = path.dirname(fileURLToPath(import.meta.url));

/** The built renderer, served on the app's own scheme (appProtocol.ts). */
export const rendererFolder = path.join(here, '../renderer');

/** The page the window shows: the built page, or the dev server when run from source (`yarn dev`). */
export const appPage: AppPage = {
  pageUrl: APP_PAGE_URL,
  devServerUrl: app.isPackaged ? undefined : process.env['ELECTRON_RENDERER_URL'],
};

/** The app's one window, once it exists. */
let mainWindow: BrowserWindow | null = null;
/** Holds a close or quit while a removal runs (holdWhileRemoving), once the window exists. */
let quitGuard: QuitGuard | null = null;

function showMainWindow(): void {
  if (mainWindow === null || mainWindow.isDestroyed()) {
    return;
  }
  if (mainWindow.isMinimized()) {
    mainWindow.restore();
  }
  mainWindow.show();
  mainWindow.focus();
}

/** A second launch of the app, or a click on its Dock icon, brings the window back. */
export function showWindowOnReopen(): void {
  app.on('second-instance', () => {
    // Opened again while waiting to quit: stay open after all.
    quitGuard?.reopen();
    showMainWindow();
  });
  app.on('activate', () => {
    // A Dock click shows the window only when "Quit When Done" hid it.
    if (quitGuard?.reopen() === true) {
      showMainWindow();
    }
  });
}

/** A packaged app gets its icon from build/icon.icns; when run from source, set it for the Dock. */
export function setDevDockIcon(): void {
  if (!app.isPackaged && process.platform === 'darwin') {
    app.dock?.setIcon(path.join(here, '../../build/icon.png'));
  }
}

/**
 * The packaged app's menu: Electron's default menus (app, File with Close Window, Edit, Window,
 * Help) without the View menu's Reload, Force Reload and Toggle Developer Tools. A reload would
 * drop a confirmation dialog or the progress of a running removal.
 */
export function setPackagedMenu(): void {
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { role: 'appMenu' },
    { role: 'fileMenu' },
    { role: 'editMenu' },
    { role: 'windowMenu' },
    { role: 'help', submenu: [] },
  ]));
}

/**
 * While a removal, restore or purge runs, closing the window or quitting would stop it halfway
 * (the dialogs say to keep the app open). Both wait instead: the user keeps the app open, or lets
 * it quit by itself once the queue is empty (quitGuard.ts). A test run shows no native dialog: it
 * quits by itself once the work is done.
 */
export function holdWhileRemoving(win: BrowserWindow, removal: RemovalService, test: boolean): void {
  const ask = async (): Promise<boolean> => {
    const { response } = await dialog.showMessageBox(win, {
      type: 'warning',
      buttons: ['Keep Open', 'Quit When Done'],
      defaultId: 0,
      cancelId: 0,
      message: 'Mac Cleaner is still moving or deleting items',
      detail: 'Quitting now would stop it in the middle. Keep the app open until it is done, or let it quit by itself when it has finished.',
    });
    return response === 1;
  };
  const guard = new QuitGuard({
    busy: () => removal.busy,
    whenIdle: () => removal.whenIdle(),
    ask: test ? () => Promise.resolve(true) : ask,
    hide: () => {
      win.hide();
    },
    quit: () => {
      app.quit();
    },
  });
  quitGuard = guard;
  win.on('close', (event) => {
    guard.hold(event);
  });
  app.on('before-quit', (event) => {
    guard.hold(event);
  });
}

/**
 * The window's session: in memory (no `persist:` prefix), because the page keeps nothing between
 * starts, so Chromium writes no cookies, storage or code caches for it into a folder another
 * program could plant links in (specs/20261221-122204-data-files-no-links/, FR-012).
 */
export const WINDOW_PARTITION = 'mac-cleaner';

/**
 * Creates the window. A hidden one (smoke and end-to-end tests) is never shown. `locale` is the
 * display locale (locale.ts), handed to the preload as a switch of the renderer process.
 */
export function createWindow(hidden: boolean, locale: string): BrowserWindow {
  const win = new BrowserWindow({
    width: 1240,
    height: 820,
    minWidth: 960,
    minHeight: 620,
    show: false,
    titleBarStyle: 'hiddenInset',
    webPreferences: {
      preload: path.join(here, '../preload/index.cjs'),
      partition: WINDOW_PARTITION,
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      webSecurity: true,
      spellcheck: false,
      additionalArguments: [`${LOCALE_SWITCH}${locale}`],
      // The built app has no developer tools: they could run code with the page's access.
      devTools: !app.isPackaged,
    },
  });

  // The window shows only our own page: no new windows, no navigation away.
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (event) => {
    event.preventDefault();
  });

  if (!hidden) {
    win.once('ready-to-show', () => {
      win.show();
    });
  }

  void win.loadURL(appPage.devServerUrl ?? appPage.pageUrl);
  mainWindow = win;
  return win;
}
