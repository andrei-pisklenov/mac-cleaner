// The Settings page's values. SettingsStore checks every value again before it counts or is saved.
import { IPC } from '../../shared/api.ts';
import type { SettingsStore } from '../settings.ts';
import type { Handle } from './trust.ts';

export function registerSettingsIpc(handle: Handle, settings: SettingsStore): void {
  handle(IPC.settings, () => {
    return settings.value;
  });
  handle(IPC.saveSettings, (_event, input: unknown) => {
    return settings.save(input);
  });
}
