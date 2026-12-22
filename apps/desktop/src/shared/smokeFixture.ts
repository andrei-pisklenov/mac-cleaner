// Names shared by the fixture custom rule (src/main/smoke/customRule.ts) and the fixture home that
// holds what it finds (e2e/fixtureHome.ts), so the two cannot drift apart. No imports and plain
// constants only: scripts/smoke.mjs loads fixtureHome.ts, and this file with it, through Node's
// type stripping.

/** The fixture custom rule's folder, directly in the fixture home. */
export const SMOKE_CUSTOM_FOLDER = '.mac-cleaner-custom-fixture';
/** The marker file that folder must hold. */
export const SMOKE_CUSTOM_MARKER = 'fixture-cache.marker';
