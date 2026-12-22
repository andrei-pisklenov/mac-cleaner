// Every check of data-files.ts has a test here that fails without it
// (specs/20261221-122204-data-files-no-links/). All on fake homes in the temporary folder; the
// "protected" file stands for one another program cannot reach on its own.
import { execFileSync } from 'node:child_process';
import { createServer } from 'node:net';
import { existsSync, linkSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { ACTION_LOG_FILE, APP_SETTINGS_FILE, CLI_PLAN_FOLDER, QUARANTINE_FOLDER } from '../app-data.ts';
import {
  appendDataFile,
  createDataFile,
  createDataFolder,
  dataFileHooks,
  DataPlaceRefused,
  ensureDataFolderSync,
  listDataFolder,
  readDataFile,
  removeDataFile,
  removeDataFolder,
  writeDataFile,
} from './data-files.ts';

const PRECIOUS = 'PRECIOUS DATA';

let base: string;
let home: string;
let outside: string;
let secret: string;

beforeEach(() => {
  base = mkdtempSync(path.join(tmpdir(), 'mc-data-files-'));
  home = path.join(base, 'home');
  outside = path.join(base, 'Protected');
  secret = path.join(outside, 'chat.db');
  mkdirSync(home);
  mkdirSync(outside);
  writeFileSync(secret, PRECIOUS);
});

afterEach(() => {
  delete dataFileHooks.uid;
  delete dataFileHooks.fileUid;
  delete dataFileHooks.afterLook;
  delete dataFileHooks.volRoot;
  delete dataFileHooks.tempSuffix;
  delete dataFileHooks.beforeRename;
  rmSync(base, { recursive: true, force: true });
});

const at = (relative: string): string => path.join(home, relative);
const settings = (): string => at(APP_SETTINGS_FILE);
const log = (): string => at(ACTION_LOG_FILE);
const plan = (): string => at(`${CLI_PLAN_FOLDER}/ABCD1234.json`);
const manifest = (): string => at(`${QUARANTINE_FOLDER}/run-1/manifest.json`);

function untouched(): void {
  expect(readFileSync(secret, 'utf8')).toBe(PRECIOUS);
  expect(readdirSync(outside)).toEqual(['chat.db']);
}

describe('without links', () => {
  it('writes, appends, creates, reads, lists and removes, with folders only the user can open', async () => {
    await writeDataFile(settings(), '{"a":1}');
    await writeDataFile(settings(), '{"a":2}');
    expect(await readDataFile(settings())).toBe('{"a":2}');
    await appendDataFile(log(), 'one\n');
    await appendDataFile(log(), 'two\n');
    expect(await readDataFile(log())).toBe('one\ntwo\n');
    expect(await createDataFile(at(`${CLI_PLAN_FOLDER}/ABCD1234.used`), 'x', { makeFolders: true })).toBe(true);
    expect(await createDataFile(at(`${CLI_PLAN_FOLDER}/ABCD1234.used`), 'y')).toBe(false);
    expect(await listDataFolder(at(CLI_PLAN_FOLDER))).toEqual(['ABCD1234.used']);
    expect(await removeDataFile(at(`${CLI_PLAN_FOLDER}/ABCD1234.used`))).toBe(true);
    expect(await removeDataFile(at(`${CLI_PLAN_FOLDER}/ABCD1234.used`))).toBe(false);
    await createDataFolder(at(`${QUARANTINE_FOLDER}/run-1`));
    await expect(createDataFolder(at(`${QUARANTINE_FOLDER}/run-1`))).rejects.toMatchObject({ code: 'EEXIST' });
    await removeDataFolder(at(`${QUARANTINE_FOLDER}/run-1`));
    expect(lstatSync(at(QUARANTINE_FOLDER)).mode & 0o777).toBe(0o700);
    expect(lstatSync(settings()).mode & 0o777).toBe(0o600);
    // No temporary file is left next to the settings.
    expect(readdirSync(path.dirname(settings()))).toEqual(['settings.json']);
  });

  it('takes its new file back when the rename fails, and leaves what stands at the name', async () => {
    await writeDataFile(settings(), '{"old":true}');
    dataFileHooks.beforeRename = () => {
      // Another program puts a folder with something in it at the name: the rename cannot replace it.
      rmSync(settings());
      mkdirSync(settings());
      writeFileSync(path.join(settings(), 'keep'), 'x');
    };
    await expect(writeDataFile(settings(), '{"new":true}')).rejects.toThrow();
    expect(readdirSync(path.dirname(settings()))).toEqual(['settings.json']);
    expect(readdirSync(settings())).toEqual(['keep']);
  });

  it('reads a missing file or folder as null, and lists a missing folder as null', async () => {
    expect(await readDataFile(settings())).toBeNull();
    expect(await listDataFolder(at(QUARANTINE_FOLDER))).toBeNull();
  });

  it('refuses any path outside the three data folders before touching the disk', async () => {
    await expect(writeDataFile(at('Documents/x.json'), 'x')).rejects.toThrow('Not a Mac Cleaner data path');
    await expect(writeDataFile(`${at(APP_SETTINGS_FILE)}/../../Mac Cleaner2/x`, 'x')).rejects.toThrow('Not a Mac Cleaner data path');
    expect(existsSync(at('Documents'))).toBe(false);
  });

  it('returns the data folder\'s device', () => {
    expect(ensureDataFolderSync(at(QUARANTINE_FOLDER)).dev).toBe(lstatSync(home).dev);
  });
});

describe('a link at a data file', () => {
  it.each([
    ['settings (whole-file write)', settings, (file: string) => writeDataFile(file, '{"version":1}')],
    ['a manifest (whole-file write)', manifest, (file: string) => writeDataFile(file, '{"manifest":1}')],
    ['a plan (whole-file write)', plan, (file: string) => writeDataFile(file, '{}')],
    ['the action log (append)', log, (file: string) => appendDataFile(file, '{"event":"x"}\n')],
    ['a read', settings, (file: string) => readDataFile(file)],
  ])('is refused for %s, the link stays and its target keeps its content', async (_name, file, run) => {
    mkdirSync(path.dirname(file()), { recursive: true });
    symlinkSync(secret, file());
    await expect(run(file())).rejects.toBeInstanceOf(DataPlaceRefused);
    expect(lstatSync(file()).isSymbolicLink()).toBe(true);
    untouched();
  });

  it('says where, with ~, and what to do', async () => {
    mkdirSync(path.dirname(settings()), { recursive: true });
    symlinkSync(secret, settings());
    await expect(writeDataFile(settings(), '{}')).rejects.toThrow(
      '~/Library/Application Support/Mac Cleaner/settings.json is a link, or not a plain file of yours. '
      + 'Mac Cleaner never follows links in its own data folders. Move it away in Finder, then try again.',
    );
  });

  it('counts as taken for a new file (a run lock, a plan claim), even when it points nowhere', async () => {
    mkdirSync(at(CLI_PLAN_FOLDER), { recursive: true });
    symlinkSync(path.join(outside, 'new-file'), at(`${CLI_PLAN_FOLDER}/ABCD1234.used`));
    expect(await createDataFile(at(`${CLI_PLAN_FOLDER}/ABCD1234.used`), 'x')).toBe(false);
    untouched();
  });

  it('is removed as a link, never followed', async () => {
    mkdirSync(path.dirname(manifest()), { recursive: true });
    symlinkSync(secret, at(`${QUARANTINE_FOLDER}/run-1/.lock`));
    expect(await removeDataFile(at(`${QUARANTINE_FOLDER}/run-1/.lock`))).toBe(true);
    untouched();
  });
});

describe('a link in place of a folder on the way', () => {
  it.each([
    ['Library', 'Library'],
    ['Application Support', 'Library/Application Support'],
    ['MacCleaner', 'Library/Application Support/MacCleaner'],
    ['Quarantine', QUARANTINE_FOLDER],
    ['a run folder', `${QUARANTINE_FOLDER}/run-1`],
  ])('refuses every write and read below %s, and creates nothing where it points', async (_name, folder) => {
    mkdirSync(path.dirname(at(folder)), { recursive: true });
    symlinkSync(outside, at(folder));
    await expect(writeDataFile(manifest(), '{}')).rejects.toBeInstanceOf(DataPlaceRefused);
    await expect(appendDataFile(at(`${QUARANTINE_FOLDER}/run-1/x.jsonl`), 'x')).rejects.toBeInstanceOf(DataPlaceRefused);
    await expect(createDataFolder(at(`${QUARANTINE_FOLDER}/run-1/items`))).rejects.toBeInstanceOf(DataPlaceRefused);
    await expect(readDataFile(manifest())).rejects.toBeInstanceOf(DataPlaceRefused);
    await expect(listDataFolder(at(`${QUARANTINE_FOLDER}/run-1`))).rejects.toBeInstanceOf(DataPlaceRefused);
    untouched();
  });

  it('refuses the action log below a linked ~/Library/Logs/MacCleaner', async () => {
    mkdirSync(at('Library/Logs'), { recursive: true });
    symlinkSync(outside, at('Library/Logs/MacCleaner'));
    await expect(appendDataFile(log(), 'x\n')).rejects.toBeInstanceOf(DataPlaceRefused);
    untouched();
  });

  it('refuses a plain file in place of a folder', async () => {
    mkdirSync(at('Library/Application Support'), { recursive: true });
    writeFileSync(at('Library/Application Support/Mac Cleaner'), 'not a folder');
    await expect(writeDataFile(settings(), '{}')).rejects.toBeInstanceOf(DataPlaceRefused);
  });

  it('refuses a data folder of another owner, but not Library above it', async () => {
    mkdirSync(at(QUARANTINE_FOLDER), { recursive: true });
    dataFileHooks.uid = (process.getuid?.() ?? 0) + 1;
    await expect(writeDataFile(manifest(), '{}')).rejects.toThrow('~/Library/Application Support/MacCleaner is a link, or not a plain folder');
  });
});

describe('the folder, once checked, is reached by what it is', () => {
  it('writes into Mac Cleaner\'s own folder even when the path is swapped for a link right after the check', async () => {
    mkdirSync(at(CLI_PLAN_FOLDER), { recursive: true });
    const real = at('Library/Application Support/MacCleaner');
    const aside = at('Library/Application Support/MacCleaner-moved');
    dataFileHooks.afterLook = (folder) => {
      if (folder === real) {
        renameSync(real, aside);
        symlinkSync(outside, real);
      }
    };
    await writeDataFile(plan(), '{"plan":1}');
    untouched();
    expect(readFileSync(path.join(aside, 'cli-plans/ABCD1234.json'), 'utf8')).toBe('{"plan":1}');
  });

  it('appends to its own log even when the log folder is swapped right after the check', async () => {
    await appendDataFile(log(), 'one\n');
    const real = at('Library/Logs/MacCleaner');
    const aside = at('Library/Logs/MacCleaner-moved');
    writeFileSync(path.join(outside, 'actions.jsonl'), PRECIOUS);
    dataFileHooks.afterLook = (folder) => {
      if (folder === real) {
        renameSync(real, aside);
        symlinkSync(outside, real);
      }
    };
    await appendDataFile(log(), 'two\n');
    expect(readFileSync(path.join(outside, 'actions.jsonl'), 'utf8')).toBe(PRECIOUS);
    expect(readFileSync(path.join(aside, 'actions.jsonl'), 'utf8')).toBe('one\ntwo\n');
  });

  it('makes a new folder in its own checked folder even when the path is swapped right after the check', async () => {
    mkdirSync(at(QUARANTINE_FOLDER), { recursive: true });
    const real = at(QUARANTINE_FOLDER);
    dataFileHooks.afterLook = (folder) => {
      if (folder === real) {
        renameSync(real, `${real}-moved`);
        symlinkSync(outside, real);
      }
    };
    await createDataFolder(at(`${QUARANTINE_FOLDER}/run-1`));
    untouched();
    expect(lstatSync(`${real}-moved/run-1`).isDirectory()).toBe(true);
  });

  it('refuses to work on a disk where folders cannot be reached by identity', async () => {
    dataFileHooks.volRoot = path.join(base, 'no-vol');
    await expect(writeDataFile(settings(), '{}')).rejects.toThrow('cannot reach its data folders by their identity');
    expect(existsSync(at('Library'))).toBe(false);
  });
});

describe('a data file that is not a plain file of the user\'s', () => {
  it('refuses an append to a second name (hard link) of another file', async () => {
    mkdirSync(path.dirname(log()), { recursive: true });
    linkSync(secret, log());
    await expect(appendDataFile(log(), 'x\n')).rejects.toBeInstanceOf(DataPlaceRefused);
    untouched();
  });

  it('refuses a read of a second name of another file', async () => {
    mkdirSync(path.dirname(settings()), { recursive: true });
    linkSync(secret, settings());
    await expect(readDataFile(settings())).rejects.toBeInstanceOf(DataPlaceRefused);
  });

  it('refuses to replace a second name of another file', async () => {
    mkdirSync(path.dirname(settings()), { recursive: true });
    linkSync(secret, settings());
    await expect(writeDataFile(settings(), '{}')).rejects.toBeInstanceOf(DataPlaceRefused);
    expect(lstatSync(settings()).nlink).toBe(2);
  });

  it('refuses a file of another owner', async () => {
    await writeDataFile(settings(), '{}');
    await appendDataFile(log(), 'x\n');
    dataFileHooks.fileUid = (process.getuid?.() ?? 0) + 1;
    await expect(readDataFile(settings())).rejects.toBeInstanceOf(DataPlaceRefused);
    await expect(appendDataFile(log(), 'y\n')).rejects.toBeInstanceOf(DataPlaceRefused);
    await expect(writeDataFile(settings(), '{"b":1}')).rejects.toBeInstanceOf(DataPlaceRefused);
    delete dataFileHooks.fileUid;
    expect(await readDataFile(log())).toBe('x\n');
  });

  it('never writes the new file into a name planted for it in advance (a second name of another file)', async () => {
    mkdirSync(path.dirname(settings()), { recursive: true });
    dataFileHooks.tempSuffix = 'guessed';
    linkSync(secret, `${settings()}.guessed.tmp`);
    await expect(writeDataFile(settings(), '{"overwrite":true}')).rejects.toMatchObject({ code: 'EEXIST' });
    expect(readFileSync(secret, 'utf8')).toBe(PRECIOUS);
    expect(existsSync(settings())).toBe(false);
  });

  it('refuses a Unix socket at a data file with the message, not a raw error', async () => {
    mkdirSync(path.dirname(log()), { recursive: true });
    // A socket's path must be short: made next to the fake home, then moved into place.
    const short = path.join(base, 's');
    const server = createServer();
    await new Promise<void>((resolve) => server.listen(short, resolve));
    try {
      renameSync(short, log());
      await expect(appendDataFile(log(), 'x\n')).rejects.toThrow('is a link, or not a plain file of yours');
      await expect(readDataFile(log())).rejects.toThrow('is a link, or not a plain file of yours');
      await expect(writeDataFile(log(), 'x')).rejects.toThrow('is a link, or not a plain file of yours');
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  });

  it('returns at once from a named pipe, for a read and an append', { timeout: 3_000 }, async () => {
    mkdirSync(path.dirname(settings()), { recursive: true });
    mkdirSync(path.dirname(log()), { recursive: true });
    execFileSync('/usr/bin/mkfifo', [settings()]);
    execFileSync('/usr/bin/mkfifo', [log()]);
    await expect(readDataFile(settings())).rejects.toBeInstanceOf(DataPlaceRefused);
    await expect(appendDataFile(log(), 'x\n')).rejects.toBeInstanceOf(DataPlaceRefused);
    await expect(writeDataFile(settings(), '{}')).rejects.toBeInstanceOf(DataPlaceRefused);
  });
});
