import type { MacCleanerApi } from '../../shared/api.ts';

declare global {
  interface Window {
    /** Exposed by the preload script. The only way the UI talks to the main process. */
    readonly macCleaner: MacCleanerApi;
  }
}
