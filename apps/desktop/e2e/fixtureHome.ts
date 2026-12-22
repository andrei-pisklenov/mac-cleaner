// The fake home folder of the end-to-end tests and of the smoke test (scripts/smoke.mjs imports
// this file), in the system temporary folder. The app accepts it only there and outside the real
// home folder (checkFixtureHome in src/main/runMode.ts).
import { existsSync } from 'node:fs';
// eslint-disable-next-line no-restricted-imports -- removes only the temporary fake home created below
import { lstat, mkdir, mkdtemp, realpath, rm, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { SMOKE_CUSTOM_FOLDER, SMOKE_CUSTOM_MARKER } from '../src/shared/smokeFixture.ts';

const DAY = 86_400_000;

/** Display paths (as the app shows them) of the fixture's items. */
export const ITEMS = {
  npm: '~/.npm/_cacache',
  pip: '~/Library/Caches/pip',
  installer: '~/Downloads/Old-Installer.dmg',
  oldApp: '~/workspace/old-app',
  oldTool: '~/workspace/old-tool/node_modules',
  /** Found only by the fixture custom rule (src/main/smoke/customRule.ts). */
  custom: `~/${SMOKE_CUSTOM_FOLDER}`,
} as const;

async function file(home: string, relative: string, bytes: number): Promise<void> {
  const target = path.join(home, relative);
  await mkdir(path.dirname(target), { recursive: true });
  await writeFile(target, 'x'.repeat(bytes));
}

/** Sets the times of `relatives` (inside `base`) to `date`, deepest first as listed. */
async function age(base: string, relatives: readonly string[], date: Date): Promise<void> {
  for (const relative of relatives) {
    await utimes(path.join(base, relative), date, date);
  }
}

/**
 * The folder the fixture custom rule finds (src/main/smoke/customRule.ts): one Custom item in
 * Needs review. The smoke test's fixture has it; an end-to-end spec adds it where it needs it.
 */
export async function addCustomRuleFolder(home: string): Promise<void> {
  await file(home, `${SMOKE_CUSTOM_FOLDER}/${SMOKE_CUSTOM_MARKER}`, 2500);
}

/** The older iPhone backup addIosBackups writes: offered in Needs review (backups/ios-old). */
export const OLD_BACKUP = {
  displayPath: '~/Library/Application Support/MobileSync/Backup/00008030-FIXTURE-20240102-100000',
  title: 'Backup of Test iPhone from 2024-01-02',
} as const;

/**
 * Two Finder backups of one iPhone in MobileSync, a place macOS privacy protection guards: the
 * newest is kept, the older (archived) one is offered. An end-to-end spec adds them where it needs
 * them (the other specs' counts are written without them).
 */
export async function addIosBackups(home: string): Promise<void> {
  const backups = 'Library/Application Support/MobileSync/Backup';
  for (const [name, date] of [['00008030-FIXTURE', '2025-06-01T10:00:00Z'], ['00008030-FIXTURE-20240102-100000', '2024-01-02T10:00:00Z']] as const) {
    await file(home, `${backups}/${name}/Manifest.db`, 4000);
    await writeFile(
      path.join(home, backups, name, 'Info.plist'),
      '<?xml version="1.0" encoding="UTF-8"?>\n<plist version="1.0"><dict>'
      + '<key>Device Name</key><string>Test iPhone</string>'
      + `<key>Last Backup Date</key><date>${date}</date>`
      + '<key>Unique Identifier</key><string>00008030-FIXTURE</string></dict></plist>\n',
    );
  }
}

/** The folder name prefixes of fixture homes; removeFixtureHome removes nothing else. */
const PREFIXES = ['mac-cleaner-e2e-home-', 'mac-cleaner-smoke-home-'] as const;

interface FixtureHomeOptions {
  /** The folder name prefix in the temporary folder: e2e by default. */
  prefix?: (typeof PREFIXES)[number];
  /**
   * The smoke test's extra items: an inactive Python project with its virtual environment, a
   * leftover cache of an app no Mac has, the fixture custom rule's folder and a second rotated
   * system log. Off for the end-to-end specs, whose expected rows and counts are written for the
   * items without them.
   */
  smokeExtras?: boolean;
}

export async function createFixtureHome(options: FixtureHomeOptions = {}): Promise<string> {
  const home = await realpath(await mkdtemp(path.join(tmpdir(), options.prefix ?? 'mac-cleaner-e2e-home-')));
  const sixtyDaysAgo = new Date(Date.now() - 60 * DAY);
  const longAgo = new Date(Date.now() - 400 * DAY);

  // Safe: the npm cache and pip's cache.
  await file(home, '.npm/_cacache/index-v5/entry', 10_000);
  await file(home, 'Library/Caches/pip/http-v2/entry', 5000);

  // Needs review: an installer downloaded 60 days ago.
  await file(home, 'Downloads/Old-Installer.dmg', 20_000);
  await age(home, ['Downloads/Old-Installer.dmg'], sixtyDaysAgo);

  // Needs review: a workspace untouched for 400 days, whose two node_modules are one group.
  await file(home, 'workspace/old-app/node_modules/leftpad/index.js', 4000);
  await file(home, 'workspace/old-app/packages/lib/node_modules/rightpad/index.js', 4000);
  await writeFile(
    path.join(home, 'workspace/old-app/package.json'),
    '{"name":"old-app","workspaces":["packages/*"],"dependencies":{"leftpad":"^1.0.0"}}',
  );
  await writeFile(path.join(home, 'workspace/old-app/package-lock.json'), '{"lockfileVersion":3}');
  await writeFile(path.join(home, 'workspace/old-app/packages/lib/package.json'), '{"name":"lib"}');
  await age(path.join(home, 'workspace/old-app'), [
    'node_modules/leftpad/index.js',
    'node_modules/leftpad',
    'node_modules',
    'packages/lib/node_modules/rightpad/index.js',
    'packages/lib/node_modules/rightpad',
    'packages/lib/node_modules',
    'packages/lib/package.json',
    'packages/lib',
    'packages',
    'package.json',
    'package-lock.json',
    '',
  ], longAgo);

  // Needs review: a second inactive project.
  await file(home, 'workspace/old-tool/node_modules/rightpad/index.js', 6000);
  await writeFile(path.join(home, 'workspace/old-tool/package.json'), '{"name":"old-tool","dependencies":{"rightpad":"^1.0.0"}}');
  await writeFile(path.join(home, 'workspace/old-tool/package-lock.json'), '{"lockfileVersion":3}');
  await age(path.join(home, 'workspace/old-tool'), [
    'node_modules/rightpad/index.js',
    'node_modules/rightpad',
    'node_modules',
    'package.json',
    'package-lock.json',
    '',
  ], longAgo);

  // A system root standing for /, so the System list never reads the real /Library.
  await file(home, 'SystemRoot/private/var/log/system.log', 2000);
  await file(home, 'SystemRoot/private/var/log/system.log.0.gz', 3000);

  // For Large folders: a protected tree it never opens and a Photos library it only sizes.
  await file(home, 'Library/Mail/V10/message.emlx', 8000);
  await file(home, 'Pictures/Fixture.photoslibrary/originals/photo.heic', 12_000);

  // A fake app, so the app inventory never measures the real /Applications.
  await file(home, 'Applications/Fixture.app/Contents/MacOS/Fixture', 1000);
  // Its bundle ID: without one, whether it runs is unknown and removal refuses it (FR-011). Not
  // com.example.*: the leftovers rule would then take the smoke leftover below for this app's.
  await writeFile(
    path.join(home, 'Applications/Fixture.app/Contents/Info.plist'),
    '<?xml version="1.0" encoding="UTF-8"?>\n<plist version="1.0"><dict><key>CFBundleIdentifier</key>'
    + '<string>org.mac-cleaner-fixture.Fixture</string></dict></plist>\n',
  );

  if (options.smokeExtras === true) {
    // Needs review: an inactive Python project with its virtual environment (project-artifacts/python-venv).
    await file(home, 'workspace/old-py/.venv/lib/six.py', 3000);
    await writeFile(path.join(home, 'workspace/old-py/pyproject.toml'), '[project]\nname = "old-py"\n');
    await writeFile(path.join(home, 'workspace/old-py/uv.lock'), 'version = 1\n');
    await writeFile(path.join(home, 'workspace/old-py/.venv/pyvenv.cfg'), 'home = /usr/bin\n');
    await age(path.join(home, 'workspace/old-py'), [
      '.venv/lib/six.py',
      '.venv/lib',
      '.venv/pyvenv.cfg',
      '.venv',
      'pyproject.toml',
      'uv.lock',
      '',
    ], longAgo);
    // A 60-day-old cache of an app no Mac has: a leftover. Not asserted, because the leftover rules
    // offer nothing where Spotlight is off (as on some CI machines); it shows in the findings when it runs.
    await file(home, 'Library/Caches/com.example.mac-cleaner-smoke-leftover/Cache.db', 3000);
    await age(home, ['Library/Caches/com.example.mac-cleaner-smoke-leftover/Cache.db', 'Library/Caches/com.example.mac-cleaner-smoke-leftover'], sixtyDaysAgo);
    await addCustomRuleFolder(home);
    // A second rotated archive of system.log: the System list shows both as one row.
    await file(home, 'SystemRoot/private/var/log/system.log.1.gz', 2000);
  }
  return home;
}

/**
 * Writes into the fake home's quarantine a run as versions before
 * specs/20261219-235718-restore-safety/ left it: the item at `displayPath` was removed and
 * restored (it stands at its place), and what an older restore moved aside from that place waits
 * in quarantine as a "replaced on restore" entry, titled "<title> (replaced on restore)". The
 * run's retention ends far in the future, so the purge at start leaves it. Returns the run ID.
 */
export async function writeLegacyRun(home: string, displayPath: string, title: string): Promise<string> {
  const runId = '20261201-120000Z-legacy';
  const run = path.join(home, 'Library', 'Application Support', 'MacCleaner', 'Quarantine', runId);
  await file(run, 'items/2/replaced.bin', 1000);
  const originalPath = inHome(home, displayPath);
  const restored = await lstat(originalPath);
  const replaced = await lstat(path.join(run, 'items', '2'));
  const item = { ruleVersion: 1, originalPath, kind: 'folder', bytes: 4096 };
  const manifest = {
    version: 1,
    runId,
    createdAt: '2026-12-01T12:00:00.000Z',
    purgeAfter: '2099-01-01T00:00:00.000Z',
    mode: 'quarantine',
    items: [
      {
        ...item,
        n: 1,
        findingId: 'safe:legacy:1',
        ruleId: 'legacy',
        list: 'safe',
        title,
        device: restored.dev,
        inode: restored.ino,
        state: 'restored',
        origin: 'removal',
        movedAt: '2026-12-01T12:00:00.000Z',
        restoredAt: '2026-12-02T12:00:00.000Z',
      },
      {
        ...item,
        n: 2,
        findingId: 'safe:legacy:1#replaced-2',
        ruleId: 'legacy',
        list: 'review',
        title: `${title} (replaced on restore)`,
        device: replaced.dev,
        inode: replaced.ino,
        state: 'moved',
        origin: 'replaced-on-restore',
        movedAt: '2026-12-02T12:00:00.000Z',
      },
    ],
  };
  await writeFile(path.join(run, 'manifest.json'), JSON.stringify(manifest, null, 2), { mode: 0o600 });
  return runId;
}

/**
 * The environment for a test start of the app: this process's environment without any
 * MAC_CLEANER_* variable and without ELECTRON_RENDERER_URL, plus `extra`. A variable left over in
 * the shell (MAC_CLEANER_E2E=1, an old fixture home, a dev server URL) could otherwise change what
 * the run does, or leave a hidden app running that nobody can see or quit.
 */
export function appEnv(extra: Readonly<Record<string, string>>): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (value !== undefined && !key.startsWith('MAC_CLEANER_') && key !== 'ELECTRON_RENDERER_URL') {
      env[key] = value;
    }
  }
  return { ...env, ...extra };
}

/** The absolute path in the fake home of a display path such as `~/Library/Caches/pip`. */
export function inHome(home: string, displayPath: string): string {
  return path.join(home, displayPath.replace(/^~\//, ''));
}

export function exists(home: string, displayPath: string): boolean {
  return existsSync(inHome(home, displayPath));
}

/** Removes a fake home this file created, and refuses any other folder. */
export async function removeFixtureHome(home: string): Promise<void> {
  const name = path.basename(home);
  if (path.dirname(home) !== await realpath(tmpdir()) || !PREFIXES.some((prefix) => name.startsWith(prefix))) {
    throw new Error(`Not a fixture home: ${home}`);
  }
  await rm(home, { recursive: true, force: true, maxRetries: 5 });
}
