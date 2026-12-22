// The window's page comes from the app's own scheme, app://mac-cleaner/, not from file://.
// Chromium gives file: pages extra rights (reading other file: URLs, universal access for file:
// frames); with a scheme of its own the packaged app turns them off (the
// grantFileProtocolExtraPrivileges fuse in electron-builder.yml). The scheme serves the files of
// the built renderer folder and nothing else.
import { readFile } from 'node:fs/promises';
import path from 'node:path';

import { isStrictlyInside } from '@mac-cleaner/core';
import { protocol } from 'electron';
import type { Session } from 'electron';

const SCHEME = 'app';
const HOST = 'mac-cleaner';

/** The page the window loads in the built app. */
export const APP_PAGE_URL = `${SCHEME}://${HOST}/index.html`;

/** What the renderer build holds; any other file is refused. */
const CONTENT_TYPES: Readonly<Record<string, string>> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
};

/**
 * Makes app: a standard, secure scheme, so the page has a real origin (`'self'` in its Content
 * Security Policy) and can load its module scripts. Electron accepts this only before the app is
 * ready.
 */
export function registerAppScheme(): void {
  protocol.registerSchemesAsPrivileged([
    { scheme: SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true } },
  ]);
}

/**
 * The file inside `root` that a request names, or null: another scheme or host, a path that leaves
 * `root` (also when encoded), or a file type the renderer build does not hold.
 */
export function appFileFor(requestUrl: string, root: string): string | null {
  let pathname: string;
  try {
    const url = new URL(requestUrl);
    if (url.protocol !== `${SCHEME}:` || url.host !== HOST) {
      return null;
    }
    pathname = decodeURIComponent(url.pathname);
  } catch {
    return null;
  }
  const file = path.join(root, pathname);
  return isStrictlyInside(file, root) && Object.hasOwn(CONTENT_TYPES, path.extname(file)) ? file : null;
}

/**
 * Answers app: requests with the files of `root` (the built renderer), in the window's session.
 * Call once the app is ready.
 */
export function serveAppScheme(root: string, windowSession: Session): void {
  windowSession.protocol.handle(SCHEME, async (request) => {
    const file = appFileFor(request.url, root);
    if (file === null) {
      return new Response('Not found', { status: 404 });
    }
    try {
      return new Response(await readFile(file), { headers: { 'content-type': CONTENT_TYPES[path.extname(file)] ?? '' } });
    } catch {
      return new Response('Not found', { status: 404 });
    }
  });
}
