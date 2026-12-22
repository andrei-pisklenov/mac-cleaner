// Test helpers for core and the apps' tests (`@mac-cleaner/core/testing`): fixture folders in the
// temporary folder and a fake system probe. Never imported by production code.
export { fakeSystem } from './fake-system.ts';
export { makeTempDir, writeTree } from './fixture.ts';
