import { contextBridge, ipcRenderer } from 'electron';
import type { IpcRendererEvent } from 'electron';

import { IPC, LOCALE_SWITCH, LOCALE_TAG } from '../shared/api.ts';
import type {
  AppInfo,
  AppRemovalResultView,
  CleanupStatsView,
  ExclusionChangeView,
  ExclusionView,
  LargeFoldersProgress,
  LargeFoldersResult,
  DiskSpace,
  HeldSpace,
  HistoryEntryView,
  MacCleanerApi,
  QuarantineView,
  RemovalProgressView,
  RemovalResultView,
  ScanProgress,
  ScanResult,
  SettingsView,
} from '../shared/api.ts';

/**
 * A subscription to one push channel. The page gets the value only, never the IPC event object;
 * the returned function unsubscribes.
 */
// T is the type of the channel's values, named at each use.
// eslint-disable-next-line @typescript-eslint/no-unnecessary-type-parameters
function subscribe<T>(channel: string): (listener: (value: T) => void) => () => void {
  return (listener) => {
    const handler = (_event: IpcRendererEvent, value: T): void => {
      listener(value);
    };
    ipcRenderer.on(channel, handler);
    return () => {
      ipcRenderer.removeListener(channel, handler);
    };
  };
}

/** The display locale main passed as a switch of this renderer process (window.ts), if well formed. */
function passedLocale(): string | undefined {
  const value = process.argv.find((arg) => arg.startsWith(LOCALE_SWITCH))?.slice(LOCALE_SWITCH.length);
  return value !== undefined && LOCALE_TAG.test(value) ? value : undefined;
}

const api: MacCleanerApi = {
  locale: passedLocale(),
  info: () => ipcRenderer.invoke(IPC.info) as Promise<AppInfo>,
  scan: () => ipcRenderer.invoke(IPC.scan) as Promise<ScanResult>,
  cancelScan: () => ipcRenderer.invoke(IPC.cancelScan) as Promise<void>,
  onScanProgress: subscribe<ScanProgress>(IPC.scanProgress),
  revealFinding: (findingId) => ipcRenderer.invoke(IPC.revealFinding, findingId) as Promise<boolean>,
  copyCommand: (findingId, optionId) => ipcRenderer.invoke(IPC.copyCommand, findingId, optionId) as Promise<boolean>,
  openSource: (url) => ipcRenderer.invoke(IPC.openSource, url) as Promise<boolean>,
  openFullDiskAccessSettings: () => ipcRenderer.invoke(IPC.openFullDiskAccessSettings) as Promise<void>,
  remove: (request) => ipcRenderer.invoke(IPC.remove, request) as Promise<RemovalResultView>,
  removeApp: (request) => ipcRenderer.invoke(IPC.removeApp, request) as Promise<AppRemovalResultView>,
  quarantine: () => ipcRenderer.invoke(IPC.quarantine) as Promise<QuarantineView>,
  restorePreview: (runId, items) => ipcRenderer.invoke(IPC.restorePreview, runId, items) as ReturnType<MacCleanerApi['restorePreview']>,
  restore: (runId, items, confirmed) => ipcRenderer.invoke(IPC.restore, runId, items, confirmed) as ReturnType<MacCleanerApi['restore']>,
  purge: (selection, typed) => ipcRenderer.invoke(IPC.purge, selection, typed) as ReturnType<MacCleanerApi['purge']>,
  onRemovalProgress: subscribe<RemovalProgressView>(IPC.removalProgress),
  onDiskSpace: subscribe<DiskSpace>(IPC.diskSpace),
  heldSpace: () => ipcRenderer.invoke(IPC.heldSpace) as Promise<HeldSpace>,
  onHeldSpace: subscribe<HeldSpace>(IPC.heldSpaceChanged),
  openTrash: () => ipcRenderer.invoke(IPC.openTrash) as Promise<boolean>,
  history: () => ipcRenderer.invoke(IPC.history) as Promise<HistoryEntryView[]>,
  settings: () => ipcRenderer.invoke(IPC.settings) as Promise<SettingsView>,
  saveSettings: (settings) => ipcRenderer.invoke(IPC.saveSettings, settings) as Promise<SettingsView>,
  stats: () => ipcRenderer.invoke(IPC.stats) as Promise<CleanupStatsView>,
  exclusions: () => ipcRenderer.invoke(IPC.exclusions) as Promise<ExclusionView[]>,
  addExclusion: (target) => ipcRenderer.invoke(IPC.addExclusion, target) as Promise<ExclusionChangeView>,
  removeExclusion: (target) => ipcRenderer.invoke(IPC.removeExclusion, target) as Promise<ExclusionChangeView>,
  largeFolders: (id, fresh) => ipcRenderer.invoke(IPC.largeFolders, id, fresh) as Promise<LargeFoldersResult>,
  cancelLargeFolders: () => ipcRenderer.invoke(IPC.cancelLargeFolders) as Promise<void>,
  onLargeFoldersProgress: subscribe<LargeFoldersProgress>(IPC.largeFoldersProgress),
  revealLargeFolder: (id) => ipcRenderer.invoke(IPC.revealLargeFolder, id) as Promise<boolean>,
};

contextBridge.exposeInMainWorld('macCleaner', api);
