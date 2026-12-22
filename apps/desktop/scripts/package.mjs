// Packages Mac Cleaner.app for this Mac (no installer, nothing published).
//
// macOS ties Full Disk Access to the app's code signature. An ad hoc signature changes with
// every build, so the permission is lost after each rebuild. When the local signing identity
// from the repository's scripts/create-signing-identity.sh exists, it is used instead, and the
// permission stays.
import { execFileSync, spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const IDENTITY = 'Mac Cleaner Local Signing';
const appDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function hasLocalIdentity() {
  try {
    const out = execFileSync('/usr/bin/security', ['find-identity', '-v', '-p', 'codesigning'], { encoding: 'utf8' });
    return out.includes(`"${IDENTITY}"`);
  } catch {
    return false;
  }
}

const identity = hasLocalIdentity() ? IDENTITY : '-';
console.log(identity === '-'
  ? 'Signing ad hoc. Full Disk Access must be granted again after each rebuild.\n'
  + 'Run ./scripts/create-signing-identity.sh once from the repository root to keep it across rebuilds.'
  : `Signing with "${IDENTITY}".`);

const result = spawnSync(
  'yarn',
  ['electron-builder', '--mac', '--dir', `-c.mac.identity=${identity}`],
  {
    cwd: appDir,
    stdio: 'inherit',
    env: { ...process.env, CSC_IDENTITY_AUTO_DISCOVERY: 'false' },
  },
);
process.exit(result.status ?? 1);
