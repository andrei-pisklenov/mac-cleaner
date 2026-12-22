// electron-builder's beforeBuild hook (see electron-builder.yml). Returning false tells it that
// node_modules are handled outside it, so it skips its node_modules search. That holds while the
// app has no runtime dependencies: electron-vite bundles everything into out/.
import { readFile } from 'node:fs/promises';
import path from 'node:path';

export default async function beforeBuild({ appDir }) {
  const pkg = JSON.parse(await readFile(path.join(appDir, 'package.json'), 'utf8'));
  return Object.keys(pkg.dependencies ?? {}).length > 0;
}
