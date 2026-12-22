import { lstat, mkdir, readdir, readFile, symlink, writeFile } from 'node:fs/promises';
import path from 'node:path';

import {
  APP_SETTINGS_FILE,
  APP_USER_DATA_FOLDER,
  DEFAULT_RETENTION_DAYS,
  STALE_PROJECT_DAYS,
  STALE_PROJECT_DAYS_MAX,
  STALE_PROJECT_DAYS_MIN,
  STALE_WORKTREE_DAYS,
  STALE_WORKTREE_DAYS_MAX,
  STALE_WORKTREE_DAYS_MIN,
} from '@mac-cleaner/core';
import { UNUSED_APP_DAYS } from '@mac-cleaner/core/app-usage';
import { makeTempDir } from '@mac-cleaner/core/testing';
import { describe, expect, it } from 'vitest';

import { DEFAULT_SETTINGS, SETTING_RANGES } from '../shared/settings.ts';
import { sanitizeSettings, SettingsStore } from './settings.ts';

/** The settings folder of a fresh fake home: data files are written only below a data folder. */
async function tempFolder(): Promise<string> {
  const folder = path.join(await makeTempDir('mac-cleaner-settings-'), APP_USER_DATA_FOLDER);
  await mkdir(folder, { recursive: true });
  return folder;
}

describe('DEFAULT_SETTINGS (shared with the window, which cannot import core)', () => {
  it('counts an app as unused after core\'s UNUSED_APP_DAYS, as the command line does', () => {
    expect(DEFAULT_SETTINGS.unusedAfterDays).toBe(UNUSED_APP_DAYS);
  });

  it('uses core\'s inactive-project thresholds', () => {
    expect(DEFAULT_SETTINGS.staleProjectDays).toBe(STALE_PROJECT_DAYS);
    expect(DEFAULT_SETTINGS.staleWorktreeDays).toBe(STALE_WORKTREE_DAYS);
  });

  it('keeps quarantined items as long as core and the command line do by default', () => {
    expect(DEFAULT_SETTINGS.retentionDays).toBe(DEFAULT_RETENTION_DAYS);
  });

  it('offers the inactive-project ranges core accepts, each holding its default', () => {
    expect(SETTING_RANGES.staleProjectDays).toMatchObject({ min: STALE_PROJECT_DAYS_MIN, max: STALE_PROJECT_DAYS_MAX });
    expect(SETTING_RANGES.staleWorktreeDays)
      .toMatchObject({ min: STALE_WORKTREE_DAYS_MIN, max: STALE_WORKTREE_DAYS_MAX });
    for (const name of ['unusedAfterDays', 'staleProjectDays', 'staleWorktreeDays'] as const) {
      const { min, max } = SETTING_RANGES[name];
      expect(DEFAULT_SETTINGS[name]).toBeGreaterThanOrEqual(min);
      expect(DEFAULT_SETTINGS[name]).toBeLessThanOrEqual(max);
    }
  });
});

describe('sanitizeSettings', () => {
  it('keeps "unused after" days from 30 to 730, whole numbers only', () => {
    const unused = (value: unknown): number => (
      sanitizeSettings({ ...DEFAULT_SETTINGS, unusedAfterDays: value }).unusedAfterDays
    );
    expect([unused(30), unused(730), unused(95)]).toEqual([30, 730, 95]);
    expect([unused(29), unused(731), unused(90.5), unused('90')]).toEqual(Array(4).fill(DEFAULT_SETTINGS.unusedAfterDays));
  });

  it('keeps a valid inactive-projects threshold', () => {
    expect(sanitizeSettings({ ...DEFAULT_SETTINGS, staleProjectDays: 90 }).staleProjectDays).toBe(90);
  });

  it('falls back to 180 days for missing, out-of-range or fractional values', () => {
    for (const staleProjectDays of [undefined, 5, 1000, 90.5, '90']) {
      expect(sanitizeSettings({ ...DEFAULT_SETTINGS, staleProjectDays }).staleProjectDays).toBe(180);
    }
  });

  it('keeps a separate worktree threshold, 14 days by default', () => {
    expect(sanitizeSettings({}).staleWorktreeDays).toBe(14);
    expect(sanitizeSettings({ ...DEFAULT_SETTINGS, staleWorktreeDays: 30 }).staleWorktreeDays).toBe(30);
    for (const staleWorktreeDays of [undefined, 3, 400, 7.5, '30']) {
      expect(sanitizeSettings({ ...DEFAULT_SETTINGS, staleWorktreeDays }).staleWorktreeDays).toBe(14);
    }
  });

  it('keeps the date form, relative by default and for anything unknown', () => {
    expect(sanitizeSettings({}).dateForm).toBe('relative');
    expect(sanitizeSettings({ ...DEFAULT_SETTINGS, dateForm: 'absolute' }).dateForm).toBe('absolute');
    for (const dateForm of [undefined, 'ABSOLUTE', 1, null]) {
      expect(sanitizeSettings({ ...DEFAULT_SETTINGS, dateForm }).dateForm).toBe('relative');
    }
  });

  it('drops unknown keys', () => {
    expect(sanitizeSettings({ ...DEFAULT_SETTINGS, removalMode: 'permanent' })).not.toHaveProperty('removalMode');
  });
});

describe('SettingsStore', () => {
  it('writes saves in order, so the last value lands in the file, and leaves no temporary file', async () => {
    const folder = await tempFolder();
    const store = new SettingsStore(folder);
    await Promise.all([30, 40, 50, 60].map((days) => store.save({ ...DEFAULT_SETTINGS, unusedAfterDays: days })));
    expect(store.value.unusedAfterDays).toBe(60);
    const onDisk = JSON.parse(await readFile(path.join(folder, 'settings.json'), 'utf8')) as Record<string, unknown>;
    expect(onDisk['unusedAfterDays']).toBe(60);
    expect(await readdir(folder)).toEqual(['settings.json']);
  });

  it('falls back to the defaults when the file is broken', async () => {
    const folder = await tempFolder();
    await writeFile(path.join(folder, 'settings.json'), '{"retentionDays": 7,');
    expect(await new SettingsStore(folder).load()).toEqual(DEFAULT_SETTINGS);
  });

  it('reads back what it saved', async () => {
    const folder = await tempFolder();
    await new SettingsStore(folder).save({ ...DEFAULT_SETTINGS, retentionDays: 7 });
    expect((await new SettingsStore(folder).load()).retentionDays).toBe(7);
  });

  it('keeps the exclusions when a setting is saved, and the settings when exclusions are saved', async () => {
    const folder = await tempFolder();
    const store = new SettingsStore(folder);
    const exclusion = {
      kind: 'rule',
      id: 'package-caches/npm',
      ruleId: 'package-caches/npm',
      title: 'npm cache',
      ruleTitle: 'npm cache',
      displayPath: null,
      addedAt: '2026-12-04T10:00:00.000Z',
    };
    await Promise.all([
      store.saveExclusions([exclusion, { kind: 'bogus' }]),
      store.save({ ...DEFAULT_SETTINGS, retentionDays: 7 }),
    ]);
    const reloaded = new SettingsStore(folder);
    expect((await reloaded.load()).retentionDays).toBe(7);
    expect(reloaded.exclusions).toEqual([exclusion]);
    await reloaded.save({ ...DEFAULT_SETTINGS, retentionDays: 14 });
    const onDisk = JSON.parse(await readFile(path.join(folder, 'settings.json'), 'utf8')) as Record<string, unknown>;
    expect(onDisk['exclusions']).toEqual([exclusion]);
  });

  it('changes nothing when read only (a smoke run on the real home): saves are refused and no file is written', async () => {
    const folder = await tempFolder();
    const store = new SettingsStore(folder, { readOnly: true });
    await store.load();
    await expect(store.save({ ...DEFAULT_SETTINGS, retentionDays: 7 })).rejects.toThrow('does not change settings');
    await expect(store.saveExclusions([])).rejects.toThrow('does not change settings');
    expect(store.value).toEqual(DEFAULT_SETTINGS);
    expect(await readdir(folder)).toEqual([]);
  });

  it('never writes through a link at settings.json: the save is refused and the target keeps its content', async () => {
    const folder = await tempFolder();
    const protectedFile = path.join(path.dirname(folder), 'protected.db');
    await writeFile(protectedFile, 'PRECIOUS');
    await symlink(protectedFile, path.join(folder, 'settings.json'));
    const store = new SettingsStore(folder);
    // Read as damaged: the defaults, never the linked file's content.
    expect(await store.load()).toEqual(DEFAULT_SETTINGS);
    await expect(store.save({ ...DEFAULT_SETTINGS, retentionDays: 7 })).rejects.toThrow('is a link, or not a plain file of yours');
    await expect(store.saveExclusions([])).rejects.toThrow('is a link');
    expect(await readFile(protectedFile, 'utf8')).toBe('PRECIOUS');
    expect((await lstat(path.join(folder, 'settings.json'))).isSymbolicLink()).toBe(true);
  });

  it('never reads a linked settings.json, even one that holds valid settings', async () => {
    const folder = await tempFolder();
    const elsewhere = path.join(path.dirname(folder), 'other.json');
    await writeFile(elsewhere, JSON.stringify({ ...DEFAULT_SETTINGS, retentionDays: 7 }));
    await symlink(elsewhere, path.join(folder, 'settings.json'));
    expect((await new SettingsStore(folder).load()).retentionDays).toBe(DEFAULT_SETTINGS.retentionDays);
  });

  it('never writes into a linked settings folder', async () => {
    const home = await makeTempDir('mac-cleaner-settings-');
    const outside = path.join(home, 'outside');
    await mkdir(outside);
    await mkdir(path.join(home, 'Library/Application Support'), { recursive: true });
    await symlink(outside, path.join(home, APP_USER_DATA_FOLDER));
    const store = new SettingsStore(path.join(home, APP_USER_DATA_FOLDER));
    await expect(store.save(DEFAULT_SETTINGS)).rejects.toThrow('Mac Cleaner is a link, or not a plain folder of yours');
    expect(await readdir(outside)).toEqual([]);
  });

  it('is the file the command line reads exclusions from', () => {
    expect(APP_SETTINGS_FILE.endsWith('/Mac Cleaner/settings.json')).toBe(true);
  });
});
