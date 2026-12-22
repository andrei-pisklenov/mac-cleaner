// Before the run: waits until Electron is unpacked and starts (the first run after `yarn install`).
// Logs the frontmost app before and after the whole run (`lsappinfo info -only name $(lsappinfo front)`).
// A difference alone is no failure, since the user may switch apps meanwhile; each test checks
// that the test app itself is never frontmost, and this fails if one of its Electrons is at the end.
import { frontmostApp, isTestElectron, waitForElectron } from './app.ts';

export default async function globalSetup(): Promise<() => void> {
  console.log(`Electron ${await waitForElectron()} starts`);
  const before = frontmostApp();
  console.log(`Frontmost app before the e2e run: ${before.name}`);
  return () => {
    const after = frontmostApp();
    const note = after.name === before.name ? '' : ' (changed; the tests never activate the app)';
    console.log(`Frontmost app after the e2e run: ${after.name}${note}`);
    if (isTestElectron(after)) {
      throw new Error(`The test app is frontmost after the e2e run: ${JSON.stringify(after)}`);
    }
  };
}
