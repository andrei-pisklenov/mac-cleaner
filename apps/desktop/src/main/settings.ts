import path from 'node:path';

import { readDataFile, sanitizeExclusions, writeDataFile } from '@mac-cleaner/core';
import type { Exclusion } from '@mac-cleaner/core';

import type { SettingsView } from '../shared/api.ts';
import { DEFAULT_SETTINGS, RETENTION_CHOICES, SETTING_RANGES } from '../shared/settings.ts';

/** A whole number within the slider's range, or the default. */
function dayValue(value: unknown, name: keyof typeof SETTING_RANGES): number {
  const { min, max } = SETTING_RANGES[name];
  return typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max ? value : DEFAULT_SETTINGS[name];
}

/** Keeps only known keys with valid values; anything else falls back to the default. */
export function sanitizeSettings(input: unknown): SettingsView {
  const raw = (typeof input === 'object' && input !== null ? input : {}) as Record<string, unknown>;
  const retention = raw['retentionDays'];
  return {
    retentionDays: typeof retention === 'number' && (RETENTION_CHOICES as readonly number[]).includes(retention)
      ? retention
      : DEFAULT_SETTINGS.retentionDays,
    unusedAfterDays: dayValue(raw['unusedAfterDays'], 'unusedAfterDays'),
    staleProjectDays: dayValue(raw['staleProjectDays'], 'staleProjectDays'),
    staleWorktreeDays: dayValue(raw['staleWorktreeDays'], 'staleWorktreeDays'),
    dateForm: raw['dateForm'] === 'absolute' ? 'absolute' : 'relative',
  };
}

/**
 * Settings live in the app's own data folder (deny-listed for every rule). The same file holds the
 * exclusions ("Never suggest this"), which the command line reads too (core's APP_SETTINGS_FILE).
 * They are kept apart from SettingsView, so saving a slider never sends or overwrites them.
 */
export class SettingsStore {
  private readonly file: string;
  private current: SettingsView = DEFAULT_SETTINGS;
  private currentExclusions: Exclusion[] = [];
  /** The end of the queue of writes: one at a time, in order, so an older value never lands last. */
  private writing: Promise<void> = Promise.resolve();

  /** Read only (a smoke run on the real home): saves are refused before anything changes. */
  private readonly readOnly: boolean;

  constructor(userDataFolder: string, options: { readOnly?: boolean } = {}) {
    this.file = path.join(userDataFolder, 'settings.json');
    this.readOnly = options.readOnly === true;
  }

  private refuseWhenReadOnly(): void {
    if (this.readOnly) {
      throw new Error('A smoke test on the real home folder does not change settings');
    }
  }

  async load(): Promise<SettingsView> {
    try {
      // Never through a link or a second name (core's data-files.ts): such a file counts as
      // damaged, and a later save is refused instead of replacing it.
      const text = await readDataFile(this.file);
      if (text === null) {
        throw new Error('no settings file yet');
      }
      const raw: unknown = JSON.parse(text);
      this.current = sanitizeSettings(raw);
      this.currentExclusions = sanitizeExclusions(typeof raw === 'object' && raw !== null
        ? (raw as Record<string, unknown>)['exclusions']
        : undefined);
    } catch {
      this.current = DEFAULT_SETTINGS;
      this.currentExclusions = [];
    }
    return this.current;
  }

  get value(): SettingsView {
    return this.current;
  }

  get exclusions(): readonly Exclusion[] {
    return this.currentExclusions;
  }

  /** Replaces the exclusions (checked again here); they count at once, like settings. */
  async saveExclusions(input: unknown): Promise<readonly Exclusion[]> {
    this.refuseWhenReadOnly();
    this.currentExclusions = sanitizeExclusions(input);
    await this.enqueueWrite();
    return this.currentExclusions;
  }

  /** The new value counts at once (the next scan reads it); the file is written after earlier saves. */
  async save(input: unknown): Promise<SettingsView> {
    this.refuseWhenReadOnly();
    this.current = sanitizeSettings(input);
    await this.enqueueWrite();
    return this.current;
  }

  /** Writes the values current now, after the writes queued before. */
  private async enqueueWrite(): Promise<void> {
    const content = { ...this.current, exclusions: this.currentExclusions };
    const write = this.writing.then(() => this.write(content));
    // A failed write must not stop the later ones.
    this.writing = write.catch(() => undefined);
    await write;
  }

  /**
   * Writes a new file under a random name next to settings.json and renames it over the old one,
   * in the settings folder reached by identity (core's data-files.ts), so a crash or a full disk
   * leaves the old file or the new one, and a link planted there is refused, never followed.
   */
  private async write(value: SettingsView & { exclusions: readonly Exclusion[] }): Promise<void> {
    await writeDataFile(this.file, JSON.stringify(value, null, 2));
  }
}
