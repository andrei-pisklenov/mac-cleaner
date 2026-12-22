// The per-user temporary folder macOS defines (confstr's _CS_DARWIN_USER_TEMP_DIR), read with
// `getconf`. Unlike os.tmpdir() (TMPDIR) and Electron's temp path (which follows
// MAC_CHROMIUM_TMPDIR), it does not come from the environment, which whoever starts the packaged
// app can set (`open --env`). Only a packaged test run with a fixture home asks for it (runMode.ts,
// specs/20261221-122204-data-files-no-links/).
import { execFileSync } from 'node:child_process';
import path from 'node:path';

export function darwinUserTempFolder(): string {
  // A fixed path, no shell, no environment, a timeout (constitution, system commands).
  const folder = execFileSync('/usr/bin/getconf', ['DARWIN_USER_TEMP_DIR'], {
    env: {},
    encoding: 'utf8',
    timeout: 5_000,
    maxBuffer: 4096,
  }).trim();
  if (!path.isAbsolute(folder)) {
    throw new Error('macOS did not name a temporary folder for this user');
  }
  return folder;
}
