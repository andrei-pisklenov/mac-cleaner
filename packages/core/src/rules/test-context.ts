// For the rule tests only: a scan context on a fresh fake home in the temp folder, never the real
// home, with a fake system probe, so every rule test starts the same way and never sees this Mac.
import { fakeSystem } from '../testing/fake-system.ts';
import type { FakeSystemOptions } from '../testing/fake-system.ts';
import { makeTempDir } from '../testing/fixture.ts';
import type { ScanContext } from './types.ts';

/** A context on a new, empty fake home (or `extra.home`), with what `system` describes. */
export async function testContext(
  system: FakeSystemOptions = {},
  extra: Partial<ScanContext> = {},
): Promise<ScanContext> {
  const home = extra.home ?? await makeTempDir('mac-cleaner-home-');
  return { env: {}, uid: process.getuid?.() ?? 0, system: fakeSystem(system), now: new Date(), ...extra, home };
}
