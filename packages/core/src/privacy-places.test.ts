import { describe, expect, it } from 'vitest';

import { PRIVACY_PLACES, privacyProtectedPlace } from './privacy-places.ts';

const home = '/Users/test';
const at = (relative: string): string => `${home}/${relative}`;

describe('privacyProtectedPlace', () => {
  it('names an app container and everything inside it', () => {
    expect(privacyProtectedPlace(at('Library/Containers/com.example.app'), home)).toBe('~/Library/Containers');
    expect(privacyProtectedPlace(at('Library/Containers/com.example.app/Data/Library'), home)).toBe('~/Library/Containers');
  });

  it('names an app group container and everything inside it', () => {
    expect(privacyProtectedPlace(at('Library/Group Containers/group.com.example'), home)).toBe('~/Library/Group Containers');
    expect(privacyProtectedPlace(at('Library/Group Containers/ABCDE12345.com.example/x'), home)).toBe('~/Library/Group Containers');
  });

  it('names the iPhone and iPad backups folder itself and everything inside it', () => {
    expect(privacyProtectedPlace(at('Library/Application Support/MobileSync'), home)).toBe('~/Library/Application Support/MobileSync');
    expect(privacyProtectedPlace(at('Library/Application Support/MobileSync/Backup/00008030-ABC'), home))
      .toBe('~/Library/Application Support/MobileSync');
  });

  it('does not name the two container folders themselves (they are never a candidate)', () => {
    expect(privacyProtectedPlace(at('Library/Containers'), home)).toBeNull();
    expect(privacyProtectedPlace(at('Library/Group Containers'), home)).toBeNull();
  });

  it('does not name a folder whose name only starts like a protected one', () => {
    expect(privacyProtectedPlace(at('Library/ContainersOld/com.example.app'), home)).toBeNull();
    expect(privacyProtectedPlace(at('Library/Group ContainersX/group.com.example'), home)).toBeNull();
    expect(privacyProtectedPlace(at('Library/Application Support/MobileSyncOld/Backup'), home)).toBeNull();
  });

  it('does not name places that a program without Full Disk Access can read', () => {
    for (const relative of [
      'Library/HTTPStorages/com.example.app',
      'Library/HTTPStorages/com.example.app.binarycookies',
      'Library/WebKit/com.example.app',
      'Library/Application Scripts/com.example.app',
      'Library/Caches/com.example.app',
      'Library/Application Support/com.example.app',
      'Downloads/Old-Installer.dmg',
    ]) {
      expect(privacyProtectedPlace(at(relative), home), relative).toBeNull();
    }
  });

  it('matches without regard to letter case, as the volume does', () => {
    expect(privacyProtectedPlace(at('library/containers/com.example.app'), home)).toBe('~/Library/Containers');
    expect(privacyProtectedPlace(at('Library/Application Support/mobilesync/Backup/x'), home))
      .toBe('~/Library/Application Support/MobileSync');
    expect(privacyProtectedPlace('/users/TEST/Library/Containers/com.example.app', home)).toBe('~/Library/Containers');
  });

  it('names nothing outside the home folder or for a relative path', () => {
    expect(privacyProtectedPlace('/Users/other/Library/Containers/com.example.app', home)).toBeNull();
    expect(privacyProtectedPlace('/Library/Containers/com.example.app', home)).toBeNull();
    expect(privacyProtectedPlace('Library/Containers/com.example.app', home)).toBeNull();
    // Not resolved against the working folder, even when that is the home folder.
    expect(privacyProtectedPlace('Library/Containers/com.example.app', process.cwd())).toBeNull();
  });
});

describe('the one list of protected places (restore-protected-places FR-016)', () => {
  it('marks for the warning exactly its three places, and every other place stays silent', () => {
    expect(PRIVACY_PLACES.filter((p) => p.warning !== undefined).map((p) => p.folder))
      .toEqual(['Library/Containers', 'Library/Group Containers', 'Library/Application Support/MobileSync']);
    for (const place of PRIVACY_PLACES.filter((p) => p.warning === undefined)) {
      expect(privacyProtectedPlace(at(`${place.folder}/x`), home), place.folder).toBeNull();
    }
  });
});
