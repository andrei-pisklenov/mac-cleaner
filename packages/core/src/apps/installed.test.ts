import { symlink } from 'node:fs/promises';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { makeTempDir, writeTree } from '../testing/fixture.ts';
import { listInstalledBundleIds, nestedBundles, parseLaunchServicesDump, readBundleId } from './installed.ts';
import type { RunResult, Runner } from './installed.ts';

const plist = (id: string): string => `<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0"><dict>
  <key>CFBundleName</key><string>X</string>
  <key>CFBundleIdentifier</key>
  <string>${id}</string>
</dict></plist>`;

const SEPARATOR = '-'.repeat(80);

function dump(records: { kind?: string; id: string; path: string; mount?: string }[]): string {
  return ['Checking data integrity......done.', ...records.map((r) => [
    SEPARATOR,
    `${r.kind ?? 'bundle id'}:                  Something (0x1234)`,
    `mount state:                ${r.mount ?? 'mounted'}`,
    `path:                       ${r.path} (0x3da4)`,
    `identifier:                 ${r.id}`,
    'infoDictionary:             3 values',
    '                            {',
    '                                CFBundleIdentifier = "nested.should.not.count";',
    '                            }',
  ].join('\n'))].join('\n');
}

describe('LaunchServices dump', () => {
  it('reads bundle and plug-in records, with path, ID and mount state, and nothing nested', () => {
    const records = parseLaunchServicesDump(dump([
      { id: 'org.webkit.Playwright', path: '/Users/x/Library/Caches/ms-playwright/webkit-1/Playwright.app' },
      { kind: 'plugin id', id: 'com.vendor.app.extension', path: '/Applications/Vendor.app/Contents/PlugIns/E.appex' },
      { id: 'com.vendor.external', path: '/Volumes/Disk/External.app', mount: 'unmounted' },
    ]) + `\n${SEPARATOR}\nvolume id:  1\npath: /\nidentifier: not.a.bundle\n`);
    expect(records).toEqual([
      { id: 'org.webkit.Playwright', path: '/Users/x/Library/Caches/ms-playwright/webkit-1/Playwright.app', mounted: true },
      { id: 'com.vendor.app.extension', path: '/Applications/Vendor.app/Contents/PlugIns/E.appex', mounted: true },
      { id: 'com.vendor.external', path: '/Volumes/Disk/External.app', mounted: false },
    ]);
  });
});

describe('bundles inside apps', () => {
  it('finds helpers, login items, extensions and services, without following links', async () => {
    const root = await makeTempDir('mac-cleaner-apps-');
    const app = path.join(root, 'Vendor.app');
    await writeTree(app, {
      'Contents/Info.plist': plist('com.vendor.app'),
      'Contents/Library/LoginItems/Helper.app/Contents/Info.plist': plist('com.vendor.app.helper'),
      'Contents/PlugIns/Share.appex/Contents/Info.plist': plist('com.vendor.app.share'),
      'Contents/XPCServices/Worker.xpc/Contents/Info.plist': plist('com.vendor.app.worker'),
      'Contents/MacOS/Inner.app/Contents/Frameworks/Inner Helper.app/Contents/Info.plist': plist('com.vendor.inner.helper'),
      'Contents/Resources/Ignored.app/Contents/Info.plist': plist('ignored'),
    });
    await symlink(path.join(app, 'Contents/PlugIns'), path.join(app, 'Contents/Linked'));
    const found = (await nestedBundles(app)).map((p) => path.relative(app, p)).sort();
    expect(found).toEqual([
      'Contents/Library/LoginItems/Helper.app',
      'Contents/MacOS/Inner.app',
      'Contents/MacOS/Inner.app/Contents/Frameworks/Inner Helper.app',
      'Contents/PlugIns/Share.appex',
      'Contents/XPCServices/Worker.xpc',
    ]);
  });

  it('reads XML Info.plist directly and binary ones through plutil', async () => {
    const root = await makeTempDir('mac-cleaner-apps-');
    await writeTree(root, { 'A.app/Contents/Info.plist': plist('com.a.app'), 'B.app/Contents/Info.plist': 'bplist00binary' });
    const calls: string[] = [];
    const run: Runner = (file, args) => {
      calls.push([file, ...args].join(' '));
      return Promise.resolve({ exitCode: 0, stdout: 'com.b.app\n' });
    };
    expect(await readBundleId(path.join(root, 'A.app'), run)).toBe('com.a.app');
    expect(await readBundleId(path.join(root, 'B.app'), run)).toBe('com.b.app');
    expect(await readBundleId(path.join(root, 'Missing.app'), run)).toBeNull();
    expect(calls).toHaveLength(1);
  });
});

describe('installed bundle IDs', () => {
  async function setup(): Promise<{ home: string; apps: string; spotlightOnly: string }> {
    const home = await makeTempDir('mac-cleaner-home-');
    const apps = await makeTempDir('mac-cleaner-apps-');
    const elsewhere = await makeTempDir('mac-cleaner-elsewhere-');
    await writeTree(apps, {
      'Vendor.app/Contents/Info.plist': plist('com.vendor.app'),
      'Vendor.app/Contents/PlugIns/Ext.appex/Contents/Info.plist': plist('com.vendor.app.ext'),
    });
    await writeTree(elsewhere, { 'Db Admin.app/Contents/Info.plist': plist('org.dbadmin.app') });
    await writeTree(home, {
      'Library/Caches/ms-playwright/chromium-1/chrome-mac/Chromium.app/Contents/Info.plist': plist('org.chromium.Chromium'),
    });
    return { home, apps, spotlightOnly: path.join(elsewhere, 'Db Admin.app') };
  }

  function runner(answers: { mdfind: RunResult; lsregister: RunResult }): Runner {
    return (file) => Promise.resolve(
      file.endsWith('mdfind') ? answers.mdfind : file.endsWith('lsregister') ? answers.lsregister : { exitCode: 1, stdout: '' },
    );
  }

  it('joins the apps folder, nested bundles, Spotlight, LaunchServices and Playwright', async () => {
    const { home, apps, spotlightOnly } = await setup();
    const vendor = path.join(apps, 'Vendor.app');
    const ids = await listInstalledBundleIds({
      home,
      appFolders: [apps],
      run: runner({
        mdfind: { exitCode: 0, stdout: `${vendor}\n${spotlightOnly}\n${vendor}/Contents/PlugIns/x.app\n` },
        lsregister: {
          exitCode: 0,
          stdout: dump([
            { id: 'org.webkit.Playwright', path: vendor },
            { id: 'com.gone.app', path: '/Applications/Gone.app' },
            { id: 'com.external.app', path: '/Volumes/Disk/External.app', mount: 'unmounted' },
          ]),
        },
      }),
    });
    expect([...ids ?? []].sort()).toEqual([
      'com.external.app',
      'com.vendor.app',
      'com.vendor.app.ext',
      'org.chromium.chromium',
      'org.dbadmin.app',
      'org.webkit.playwright',
    ]);
  });

  it('is unknown when Spotlight fails, is switched off, or LaunchServices fails', async () => {
    const { home, apps } = await setup();
    const vendor = path.join(apps, 'Vendor.app');
    const ls = { exitCode: 0, stdout: dump([]) };
    const ask = (mdfind: RunResult, lsregister: RunResult): Promise<ReadonlySet<string> | null> =>
      listInstalledBundleIds({ home, appFolders: [apps], run: runner({ mdfind, lsregister }) });
    expect(await ask({ exitCode: 1, stdout: '' }, ls)).toBeNull();
    // Indexing off: mdfind answers with nothing, so the app in Applications is missing.
    expect(await ask({ exitCode: 0, stdout: '' }, ls)).toBeNull();
    expect(await ask({ exitCode: 0, stdout: `${vendor}\n` }, { exitCode: 1, stdout: '' })).toBeNull();
    expect(await ask({ exitCode: 0, stdout: `${vendor}\n` }, { exitCode: 0, stdout: '' })).toBeNull();
    expect(await ask({ exitCode: 0, stdout: `${vendor}\n` }, ls)).not.toBeNull();
  });
});
