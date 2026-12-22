import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { APP_SETTINGS_FILE, CLI_PLAN_FOLDER } from './app-data.ts';
import { contentsDenied, DENY_ENTRIES, deniedReason, walkAccess } from './deny.ts';
import { actionLogFile, quarantineRoot } from './removal/journal.ts';

const home = '/Users/test';

describe('deniedReason', () => {
  it('allows ordinary cache folders', () => {
    expect(deniedReason('/Users/test/.npm/_cacache', home)).toBeNull();
    expect(deniedReason('/Users/test/Library/Caches/Yarn', home)).toBeNull();
    expect(deniedReason('/Users/test/Library/Caches/com.example.app', home)).toBeNull();
  });

  it('denies the home folder and its main folders themselves', () => {
    for (const p of ['/Users/test', '/Users/test/Documents', '/Users/test/Library', '/Users/test/Library/Caches', '/Users/test/Downloads', '/Users/test/.cache', '/Users/test/.Trash']) {
      expect(deniedReason(p, home), p).not.toBeNull();
    }
  });

  it('allows items inside folders that are only denied as a whole', () => {
    expect(deniedReason('/Users/test/Downloads/installer.dmg', home)).toBeNull();
    expect(deniedReason('/Users/test/.cache/uv', home)).toBeNull();
  });

  it('denies protected trees and everything inside', () => {
    for (const p of ['/Users/test/Library/Mail/V10', '/Users/test/Library/Keychains/login.keychain-db', '/Users/test/Library/Mobile Documents/com~apple~CloudDocs/x', '/Users/test/Library/CloudStorage/Dropbox', '/Users/test/Library/Application Support/MacCleaner/Quarantine/1', '/Users/test/Library/Application Support/Mac Cleaner/Preferences', '/Users/test/Library/Logs/MacCleaner/actions.jsonl']) {
      expect(deniedReason(p, home), p).not.toBeNull();
    }
  });

  it('denies the folders a cloud service syncs at the top of the home folder, and everything inside', () => {
    for (const p of ['/Users/test/Dropbox', '/Users/test/Dropbox/x', '/Users/test/Google Drive/x', '/Users/test/OneDrive - Acme/x', '/Users/test/Box Sync/a/b', '/users/TEST/DROPBOX/x']) {
      expect(deniedReason(p, home), p).toMatch(/which a cloud service syncs$/);
    }
  });

  it('denies a synced name only at the top of the home folder', () => {
    for (const p of ['/Users/test/.dropbox/x', '/Users/test/Projects/Dropbox/x', '/Users/test/Library/Caches/Dropbox', '/Users/test/Boxes/x', '/Users/test/megaproject/x']) {
      expect(deniedReason(p, home), p).toBeNull();
    }
  });

  it('denies the app\'s own data where the app and the command line actually write it', () => {
    const own = [
      quarantineRoot(home),
      path.join(quarantineRoot(home), 'run', 'items', '1'),
      actionLogFile(home),
      path.join(home, APP_SETTINGS_FILE),
      path.join(home, CLI_PLAN_FOLDER),
      path.join(home, CLI_PLAN_FOLDER, 'ABCD-1234.json'),
    ];
    for (const p of own) {
      expect(deniedReason(p, home), p).not.toBeNull();
    }
  });

  it('ignores case, so a differently typed path is still denied', () => {
    expect(deniedReason('/users/TEST/library/mail/x', home)).not.toBeNull();
    expect(deniedReason('/SYSTEM/Library', home)).not.toBeNull();
  });

  it('denies system locations, other users and other disks', () => {
    for (const p of ['/System/Library/Caches', '/usr/lib', '/usr/local/bin/x', '/private/var/db/x', '/bin/ls', '/Users/other/Library/Caches/x', '/Volumes/Backup/x', '/', '/Applications']) {
      expect(deniedReason(p, home), p).not.toBeNull();
    }
  });

  it('lists inside the System list\'s folders, never the folders themselves', () => {
    for (const p of ['/Library/Caches', '/Library/Logs', '/Library/Application Support', '/Library/LaunchAgents', '/Library/LaunchDaemons', '/private/var/log']) {
      expect(deniedReason(p, home), p).not.toBeNull();
      expect(deniedReason(`${p}/item`, home), p).toBeNull();
    }
  });

  it('denies folders System Integrity Protection guards', () => {
    for (const p of ['/Library/Apple/System/Library', '/Library/Updates', '/Library/Updates/index.plist']) {
      expect(deniedReason(p, home), p).not.toBeNull();
    }
  });

  it('denies photo and music libraries, git, ssh and gpg folders anywhere', () => {
    for (const p of ['/Users/test/Pictures/Photos Library.photoslibrary/x', '/Users/test/Music/Music.musiclibrary', '/Users/test/work/repo/.git/objects', '/Users/test/.ssh/id_ed25519', '/Users/test/.gnupg']) {
      expect(deniedReason(p, home), p).not.toBeNull();
    }
  });

  it('does not deny look-alike names', () => {
    expect(deniedReason('/Users/test/Library/Caches/Mail.cache', home)).toBeNull();
    expect(deniedReason('/Users/test/Library/Caches/com.github.desktop', home)).toBeNull();
  });

  it('gives reasons that read on after "it" in a refusal', () => {
    expect(deniedReason('/Users/test/p/.git/x', home)).toBe('is or is inside a .git folder, which is protected');
    for (const p of ['Library/x', '/', '/Users/test', '/Users/test/Documents', '/usr/lib', '/usr/local/bin', '/Users/test/Library/Mail/x', '/Users/test/Dropbox/x', '/Users/other/x', '/Users/test/Music/M.musiclibrary']) {
      expect(deniedReason(p, home), p).toMatch(/^is /);
    }
  });

  it('rejects relative paths', () => {
    expect(deniedReason('Library/Caches/x', home)).not.toBeNull();
  });
});

describe('contentsDenied', () => {
  it('is false for folders protected only as a whole, true inside protected trees', () => {
    for (const p of ['/Users/test', '/Users/test/Library', '/Users/test/Documents', '/Library/Caches']) {
      expect(contentsDenied(p, home), p).toBe(false);
    }
    for (const p of ['/Users/test/Library/Mail', '/Users/test/.ssh', '/Users/other', '/System']) {
      expect(contentsDenied(p, home), p).toBe(true);
    }
  });
});

describe('walkAccess', () => {
  it('enters ordinary folders and folders that are only protected as a whole', () => {
    for (const p of [home, `${home}/Library`, `${home}/Documents`, `${home}/Library/Caches`, `${home}/Projects/app`, `${home}/.cache`]) {
      expect(walkAccess(p, home), p).toBe('enter');
    }
  });

  it('sizes Photos and Music libraries and .git folders without entering them', () => {
    for (const p of [`${home}/Pictures/Photos Library.photoslibrary`, `${home}/Music/Music/Music Library.musiclibrary`, `${home}/Projects/app/.git`]) {
      expect(walkAccess(p, home), p).toBe('size-only');
    }
  });

  it('keeps every other protected tree and name closed', () => {
    for (const tree of DENY_ENTRIES.homeTrees) {
      expect(walkAccess(`${home}/${tree}`, home), tree).toBe('closed');
    }
    for (const name of DENY_ENTRIES.names.filter((n) => n !== '.git')) {
      expect(walkAccess(`${home}/${name}`, home), name).toBe('closed');
    }
    for (const tree of DENY_ENTRIES.systemTrees) {
      expect(walkAccess(tree, home), tree).toBe('closed');
    }
    expect(walkAccess('/Users/other', home)).toBe('closed');
    expect(walkAccess(`${home}/Dropbox`, home)).toBe('closed');
  });

  it('keeps a library or .git inside a closed tree closed', () => {
    expect(walkAccess(`${home}/Library/Mobile Documents/x.photoslibrary`, home)).toBe('closed');
    expect(walkAccess(`${home}/Library/CloudStorage/Dropbox/repo/.git`, home)).toBe('closed');
    expect(walkAccess(`${home}/Dropbox/repo/.git`, home)).toBe('closed');
  });
});
