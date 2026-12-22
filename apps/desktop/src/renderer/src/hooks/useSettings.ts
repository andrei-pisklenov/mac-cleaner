import { useEffect, useRef, useState } from 'react';

import type { SettingsView } from '../../../shared/api.ts';
import { DEFAULT_SETTINGS } from '../../../shared/settings.ts';

interface SettingsControl {
  /** What the window shows: the saved settings, or a slider's value while it moves. */
  settings: SettingsView;
  /** Shows a value while a slider moves; nothing is saved until it is let go. */
  preview: (next: SettingsView) => void;
  /** Shows and saves a value; an unchanged value is not sent again. */
  save: (next: SettingsView) => void;
  /**
   * Switches every item date between "3 months ago" and the date. Saved on top of the settings
   * last saved, so a slider value still being dragged is never stored with it.
   */
  toggleDateForm: () => void;
}

function sameSettings(a: SettingsView, b: SettingsView): boolean {
  return (Object.keys(a) as (keyof SettingsView)[]).every((key) => a[key] === b[key]);
}

/**
 * The settings, read once at start (the defaults until then) and saved through the main process.
 * `onError` gets what the user should see when they cannot be read or saved.
 */
export function useSettings(onError: (message: string) => void): SettingsControl {
  const [settings, setSettings] = useState<SettingsView>(DEFAULT_SETTINGS);
  /** The settings last read from or sent to the main process, so an unchanged value is not saved again. */
  const savedSettings = useRef<SettingsView>(DEFAULT_SETTINGS);
  /** Counts changes, so the answer to an older save never overwrites a newer value on screen. */
  const settingsChange = useRef(0);
  const reportError = useRef(onError);
  useEffect(() => {
    reportError.current = onError;
  });

  useEffect(() => {
    void window.macCleaner.settings().then((loaded) => {
      savedSettings.current = loaded;
      setSettings(loaded);
    }).catch((error: unknown) => {
      reportError.current(`Your settings could not be read, so the defaults are shown: ${String(error)}`);
    });
  }, []);

  const preview = (next: SettingsView): void => {
    settingsChange.current += 1;
    setSettings(next);
  };

  const save = (next: SettingsView): void => {
    settingsChange.current += 1;
    const change = settingsChange.current;
    setSettings(next);
    if (sameSettings(next, savedSettings.current)) {
      return;
    }
    const before = savedSettings.current;
    savedSettings.current = next;
    void window.macCleaner.saveSettings(next).then((saved) => {
      savedSettings.current = saved;
      if (change === settingsChange.current) {
        setSettings(saved);
      }
    }).catch((error: unknown) => {
      // Not saved: the same value chosen again must be sent again.
      if (savedSettings.current === next) {
        savedSettings.current = before;
      }
      // The screen goes back to what is saved (the main process still uses it), unless a newer
      // value came meanwhile.
      if (change === settingsChange.current) {
        setSettings(before);
      }
      reportError.current(`Your settings could not be saved: ${String(error)}`);
    });
  };

  const toggleDateForm = (): void => {
    save({ ...savedSettings.current, dateForm: settings.dateForm === 'relative' ? 'absolute' : 'relative' });
  };

  return { settings, preview, save, toggleDateForm };
}
