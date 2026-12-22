// Starts the app without a window or Dock icon, runs a scan of a temporary fake home folder
// through the page's bridge, checks the result, then quits. Exit code 0 means it passed.
// Without --screenshots, your real home folder is never scanned.
//
//   node scripts/smoke.mjs             uses the electron-vite build in out/
//   node scripts/smoke.mjs --packaged  uses the packaged app in release/
//   node scripts/smoke.mjs --screenshots <dir>
//       a developer tool, not a test, and from source only: scans YOUR home folder through the UI
//       and saves screenshots of the hidden window, light and dark, to <dir>. Without a fixture home
//       the app is read only (runMode.ts): it refuses every removal, restore, purge and settings
//       change, and the scripted removal checks do not run.
//   node scripts/smoke.mjs --fixture-screenshots <dir>
//       runs the normal fixture checks (removal included, on the fake home only), then saves
//       screenshots of the cleanup statistics on Overview and History to <dir>; from source only
//
// The app gets this process's environment without any MAC_CLEANER_* variable or dev server URL
// (appEnv), plus the variables of this run.
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import electronPath from 'electron';

import { appEnv, createFixtureHome, removeFixtureHome } from '../e2e/fixtureHome.ts';

const appDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const packaged = process.argv.includes('--packaged');
const shotsIndex = process.argv.indexOf('--screenshots');
const screenshotDir = shotsIndex === -1 ? undefined : process.argv[shotsIndex + 1];
if (shotsIndex !== -1 && screenshotDir === undefined) {
  console.error('--screenshots needs a folder');
  process.exit(2);
}
const fixtureShotsIndex = process.argv.indexOf('--fixture-screenshots');
const fixtureScreenshotDir = fixtureShotsIndex === -1 ? undefined : process.argv[fixtureShotsIndex + 1];
if (fixtureShotsIndex !== -1 && (fixtureScreenshotDir === undefined || screenshotDir !== undefined)) {
  console.error('--fixture-screenshots needs a folder and cannot be combined with --screenshots');
  process.exit(2);
}

const arch = process.arch === 'arm64' ? 'mac-arm64' : 'mac';
const packagedBinary = path.join(appDir, 'release', arch, 'Mac Cleaner.app', 'Contents', 'MacOS', 'Mac Cleaner');

// The packaged app refuses a smoke run without a fixture home and never writes screenshots
// (runMode.ts), so both screenshot runs work only from source.
if (packaged && (screenshotDir !== undefined || fixtureScreenshotDir !== undefined)) {
  console.error('--screenshots and --fixture-screenshots run only from source, not with --packaged');
  process.exit(2);
}

if (packaged && !existsSync(packagedBinary)) {
  console.error(`No packaged app at ${packagedBinary}. Run "yarn package" first.`);
  process.exit(1);
}

// The fake home: the end-to-end tests' fixture with the smoke test's extra items. Screenshots
// show real results, so that run scans the real home folder (read only) and needs none.
const fakeHome = screenshotDir === undefined
  ? await createFixtureHome({ prefix: 'mac-cleaner-smoke-home-', smokeExtras: true })
  : undefined;

const [command, args] = packaged ? [packagedBinary, []] : [electronPath, [appDir]];
const child = spawn(command, args, {
  env: appEnv({
    MAC_CLEANER_SMOKE: '1',
    ...(fakeHome === undefined
      ? { MAC_CLEANER_SMOKE_SCREENSHOTS: path.resolve(screenshotDir) }
      : {
          MAC_CLEANER_SMOKE_HOME: fakeHome,
          MAC_CLEANER_SMOKE_EXPECT: '~/.npm/_cacache',
          ...(fixtureScreenshotDir === undefined
            ? {}
            : { MAC_CLEANER_SMOKE_SCREENSHOTS: path.resolve(fixtureScreenshotDir) }),
        }),
  }),
  stdio: ['ignore', 'pipe', 'inherit'],
});

let output = '';
child.stdout.on('data', (chunk) => {
  output += String(chunk);
  process.stdout.write(chunk);
});

child.on('exit', (code) => {
  void (fakeHome === undefined ? Promise.resolve() : removeFixtureHome(fakeHome)).finally(() => {
    if (code === 0 && output.includes('SMOKE OK')) {
      console.log(`Smoke test passed (${packaged ? 'packaged app' : 'dev build'}).`);
      process.exit(0);
    }
    console.error(`Smoke test failed (exit code ${String(code)}).`);
    process.exit(1);
  });
});
