// appEnv lives next to the fixture home (e2e/fixtureHome.ts), which scripts/smoke.mjs imports;
// the test sits here because Vitest runs only tests under src/.
import { afterEach, describe, expect, it, vi } from 'vitest';

import { appEnv } from '../../../e2e/fixtureHome.ts';

describe('appEnv (the environment of a smoke or end-to-end start)', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('drops every MAC_CLEANER_* variable and the dev server URL left in the shell, keeps the rest', () => {
    vi.stubEnv('MAC_CLEANER_E2E', '1');
    vi.stubEnv('MAC_CLEANER_SMOKE_SCREENSHOTS', '/tmp/shots');
    vi.stubEnv('ELECTRON_RENDERER_URL', 'http://localhost:5173/');
    const env = appEnv({ MAC_CLEANER_SMOKE: '1' });
    expect(Object.keys(env).filter((key) => key.startsWith('MAC_CLEANER_'))).toEqual(['MAC_CLEANER_SMOKE']);
    expect(env).not.toHaveProperty('ELECTRON_RENDERER_URL');
    expect(env['PATH']).toBe(process.env['PATH']);
  });
});
