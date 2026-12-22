import { spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { chmod, mkdir, open, realpath, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { afterEach, describe, expect, it, vi } from 'vitest';

import { makeTempDir, writeTree } from '../testing/fixture.ts';
import { isInUse } from '../paths.ts';
import { appBundleOf, exitCodeOf, lsofCaretForm, ownProcessTree, parseLsofNames, parsePidColumn, parseSnapshotDates } from './parse.ts';
import { bundleIdQuery, createMacSystemProbe } from './probe.ts';

// The installed-apps list asks Spotlight and LaunchServices; the isolated probe test only needs to
// see that the probe still passes this Mac's answer through.
vi.mock('../apps/installed.ts', () => ({
  listInstalledBundleIds: () => Promise.resolve(new Set(['com.example.installed-on-this-mac'])),
}));

describe('runTool', () => {
  it('runs the tool in the home folder, with its own folder first on PATH and no corepack downloads', async () => {
    const home = await makeTempDir('mac-cleaner-home-');
    const bin = await makeTempDir('mac-cleaner-bin-');
    const tool = path.join(bin, 'tool');
    await writeFile(tool, '#!/bin/sh\npwd -P\necho "$COREPACK_ENABLE_NETWORK"\necho "$PATH"\n');
    await chmod(tool, 0o755);
    const result = await createMacSystemProbe(home).runTool([path.join(bin, 'missing'), tool], []);
    const [cwd, corepack, pathVar] = (result?.stdout ?? '').split('\n');
    expect(result?.exitCode).toBe(0);
    expect(cwd).toBe(home);
    expect(corepack).toBe('0');
    expect(pathVar?.split(':')[0]).toBe(bin);
  });

  it('returns null when no candidate exists', async () => {
    const home = await makeTempDir('mac-cleaner-home-');
    expect(await createMacSystemProbe(home).runTool([path.join(home, 'nope')], [])).toBeNull();
  });

  it('fails soon after its time limit when the tool ignores the request to stop', async () => {
    const home = await makeTempDir('mac-cleaner-home-');
    const tool = path.join(home, 'stubborn');
    // Ends by itself after about 12 seconds, so a failing test leaves nothing running.
    await writeFile(tool, '#!/bin/sh\ntrap "" TERM\nfor i in 1 2 3 4 5 6 7 8 9 10 11 12; do sleep 1; done\n');
    await chmod(tool, 0o755);
    const started = Date.now();
    const result = await createMacSystemProbe(home).runTool([tool], [], 200);
    expect(result?.exitCode).toBe(-1);
    expect(Date.now() - started).toBeLessThan(8000);
  }, 20_000);
});

describe('parsePidColumn', () => {
  it('reads pid and full executable path, including spaces', () => {
    const out = '  1 /sbin/launchd\n 812 /Applications/Google Chrome.app/Contents/MacOS/Google Chrome\n\n';
    const map = parsePidColumn(out);
    expect(map.get(1)).toBe('/sbin/launchd');
    expect(map.get(812)).toBe('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome');
  });
});

describe('appBundleOf', () => {
  it('returns the outermost app bundle', () => {
    expect(appBundleOf('/Applications/Slack.app/Contents/Frameworks/Slack Helper.app/Contents/MacOS/Slack Helper'))
      .toBe('/Applications/Slack.app');
    expect(appBundleOf('/usr/bin/node')).toBeNull();
  });
});

describe('ownProcessTree', () => {
  it('follows parents up to, but not including, launchd', () => {
    const parents = '    1     0\n  500     1\n  600   500\n  700   600\n  800   500\n';
    expect([...ownProcessTree(parents, 700)].sort()).toEqual([500, 600, 700]);
  });

  it('stops on a loop', () => {
    expect([...ownProcessTree('10 20\n20 10\n', 10)].sort()).toEqual([10, 20]);
  });
});

describe('parseLsofNames', () => {
  it('keeps file and folder names, drops other fields and notes', () => {
    const out = 'p123\nfcwd\nn/Users/test/project\nftxt\nn/usr/bin/node\nf5\nn/Users/test/.npm/_cacache/x (deleted)\nf6\nnlocalhost:3000\n';
    expect(parseLsofNames(out)).toEqual(['/Users/test/project', '/usr/bin/node', '/Users/test/.npm/_cacache/x']);
  });

  // Recorded from /usr/sbin/lsof 4.91 on macOS with the probe's environment (LANG=en_US.UTF-8).
  it('decodes the backslash escapes lsof writes and keeps its caret forms', () => {
    const out = [
      'n/t/plain.txt',
      'n/t/é 日本.txt',
      'n/t/tab\\there',
      'n/t/new\\nline',
      'n/t/back\\\\slash',
      'n/t/q\\\\x41',
      'n/t/cr\\rx bs\\bx ff\\fx',
      'n/t/del\\x7fx',
      'n/t/zw\\xe2\\x80\\x8bsp',
      'n/t/ctl^Aa',
      'n/t/esc^[x',
      '',
    ].join('\n');
    expect(parseLsofNames(out)).toEqual([
      '/t/plain.txt',
      '/t/é 日本.txt',
      '/t/tab\there',
      '/t/new\nline',
      '/t/back\\slash',
      '/t/q\\x41',
      '/t/cr\rx bs\bx ff\fx',
      '/t/del\x7fx',
      '/t/zw\u200bsp',
      '/t/ctl^Aa',
      '/t/esc^[x',
    ]);
  });

  // The same names without LANG: every non-ASCII byte is escaped, and decodes to the same path.
  it('decodes non-ASCII names lsof printed without a UTF-8 locale', () => {
    const out = 'n/t/\\xc3\\xa9 \\xe6\\x97\\xa5\\xe6\\x9c\\xac.txt\nn/t/emoji\\xf0\\x9f\\x98\\x80\n';
    expect(parseLsofNames(out)).toEqual(['/t/é 日本.txt', '/t/emoji😀']);
  });
});

describe('lsofCaretForm', () => {
  it('writes the control characters lsof shows in caret form that way, and nothing else', () => {
    expect(lsofCaretForm('/t/ctl\x01a/esc\x1bx/vt\x0bx')).toBe('/t/ctl^Aa/esc^[x/vt^Kx');
    expect(lsofCaretForm('/t/tab\there/new\nline/del\x7fx/é')).toBe('/t/tab\there/new\nline/del\x7fx/é');
  });
});

describe('exitCodeOf', () => {
  it('keeps real exit codes and fails tools that did not finish by themselves', () => {
    expect(exitCodeOf(null)).toBe(0);
    expect(exitCodeOf({ code: 1 })).toBe(1);
    // Killed after the timeout: lsof's listing is cut off, so it must not read as "exit 1, some entries unreadable".
    expect(exitCodeOf({ code: null, killed: true, signal: 'SIGTERM' })).toBe(-1);
    expect(exitCodeOf({ code: 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER', killed: true, signal: 'SIGTERM' })).toBe(-1);
    expect(exitCodeOf({ code: 'ENOENT' })).toBe(-1);
  });
});

describe('parseSnapshotDates', () => {
  it('reads tmutil\'s dates in local time, oldest first, and skips the header and noise', () => {
    const dates = parseSnapshotDates('Snapshot dates for disk /:\n2026-12-04-102003\n2026-10-02-085515\nnot a date\n');
    expect(dates.map((d) => [d.getFullYear(), d.getMonth() + 1, d.getDate(), d.getHours(), d.getMinutes()])).toEqual([
      [2026, 10, 2, 8, 55],
      [2026, 12, 4, 10, 20],
    ]);
    expect(parseSnapshotDates('')).toEqual([]);
  });
});

describe('bundleIdQuery', () => {
  it('asks Spotlight for the bundle ID without case', () => {
    expect(bundleIdQuery('com.example.App')).toBe('kMDItemCFBundleIdentifier == "com.example.App"c');
  });
});

describe('isolated probe (fake homes in the smoke and end-to-end tests)', () => {
  it('runs tools inside the fake home only with homeTools, and asks nothing else about this Mac', async () => {
    const home = await makeTempDir('mac-cleaner-home-');
    const tool = path.join(home, 'bin', 'tool');
    await writeFile(path.join(home, 'placeholder'), '');
    await mkdir(path.dirname(tool), { recursive: true });
    await writeFile(tool, '#!/bin/sh\necho inside\n');
    await chmod(tool, 0o755);
    const probe = createMacSystemProbe(home, { isolated: true, homeTools: true });
    // A real tool of this Mac (the shell) is never started; one inside the fake home is.
    expect(await probe.runTool(['/bin/echo'], ['outside'])).toBeNull();
    expect((await probe.runTool([tool], []))?.stdout.trim()).toBe('inside');
    // Only when asked for: by default an isolated probe runs no tool from the fake home either.
    expect(await createMacSystemProbe(home, { isolated: true }).runTool([tool], [])).toBeNull();
    expect(await probe.processes()).toEqual([]);
    expect(await probe.runningBundleIds()).toEqual(new Set());
    expect(await probe.appsWithBundleId('com.apple.Safari')).toEqual([]);
    expect(await probe.localSnapshotDates()).toEqual([]);
  });

  it('still reads two things from this Mac: the installed apps and the open files', async () => {
    const home = await makeTempDir('mac-cleaner-home-');
    const probe = createMacSystemProbe(home, { isolated: true });
    // Read only, and both only make the app offer less (see MacSystemProbeOptions.isolated).
    expect(await probe.installedBundleIds()).toEqual(new Set(['com.example.installed-on-this-mac']));
    const file = path.join(home, 'held-open.txt');
    await writeFile(file, 'x');
    const handle = await open(file, 'r');
    try {
      const listed = await probe.openFiles();
      expect(listed).toContain(file);
      // Files outside the fake home too: this test's own Node binary.
      expect(listed).toContain(await realpath(process.execPath));
    } finally {
      await handle.close();
    }
  });

  it('finds open files in folders whose names lsof escapes or that hold non-ASCII characters', async () => {
    const home = await makeTempDir('mac-cleaner-home-');
    const names = ['é 日本', 'tab\there', 'new\nline', 'back\\slash', 'ctl\x01a', 'zw\u200bsp'];
    const handles = [];
    try {
      for (const name of names) {
        await mkdir(path.join(home, name));
        await writeFile(path.join(home, name, 'held-open.txt'), 'x');
        handles.push(await open(path.join(home, name, 'held-open.txt'), 'r'));
      }
      await writeFile(path.join(home, 'closed.txt'), 'x');
      const listed = await createMacSystemProbe(home, { isolated: true }).openFiles();
      for (const name of names) {
        expect(isInUse(path.join(home, name), listed ?? []), JSON.stringify(name)).toBe(true);
      }
      expect(isInUse(path.join(home, 'closed.txt'), listed ?? [])).toBe(false);
    } finally {
      for (const handle of handles) {
        await handle.close();
      }
    }
  });
});

describe('open files (real lsof)', () => {
  const children: ChildProcess[] = [];
  afterEach(() => {
    for (const child of children.splice(0)) {
      child.kill();
    }
  });

  /** A Node process running `script`, resolved once it prints "ready" (no fixed wait). */
  function ready(script: string, cwd?: string): Promise<void> {
    const child = spawn(process.execPath, ['-e', `${script}; process.stdout.write('ready\\n'); setTimeout(() => {}, 60000)`], {
      stdio: ['ignore', 'pipe', 'inherit'],
      ...(cwd === undefined ? {} : { cwd }),
    });
    children.push(child);
    return new Promise((resolve, reject) => {
      child.stdout.on('data', (data: Buffer) => {
        if (data.toString().includes('ready')) {
          resolve();
        }
      });
      child.on('exit', (code) => {
        reject(new Error(`the child exited early (${String(code)})`));
      });
    });
  }

  it('sees a file a process holds open and a folder it works in', async () => {
    // makeTempDir deletes the folder after this file's tests.
    const dir = await makeTempDir('mac-cleaner-lsof-');
    await writeTree(dir, { 'held.bin': 'x', 'workdir/x': 'x' });
    const held = path.join(dir, 'held.bin');
    await Promise.all([
      ready(`require('fs').openSync(${JSON.stringify(held)}, 'r')`),
      ready('0', path.join(dir, 'workdir')),
    ]);
    const open = await createMacSystemProbe(dir).openFiles();
    expect(open).not.toBeNull();
    expect(open).toContain(held);
    expect(open).toContain(path.join(dir, 'workdir'));
  }, 60_000);
});
