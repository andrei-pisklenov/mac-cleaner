import react from '@vitejs/plugin-react';
import { defineConfig } from 'electron-vite';
import type { Plugin } from 'vite';

// Strict Content Security Policy for the built app. Not used by the dev server, because
// React Fast Refresh needs an inline script there.
const CSP = [
  'default-src \'none\'',
  'script-src \'self\'',
  'style-src \'self\'',
  'img-src \'self\' data:',
  'font-src \'self\'',
  'connect-src \'none\'',
  'base-uri \'none\'',
  'form-action \'none\'',
].join('; ');

/** Puts the CSP first in <head>, and fails the build when there is no <head> to put it in. */
function contentSecurityPolicy(): Plugin {
  const head = /<head(?:\s[^>]*)?>/;
  return {
    name: 'mac-cleaner-csp',
    apply: 'build',
    transformIndexHtml: {
      order: 'post',
      handler: (html) => {
        if (!head.test(html)) {
          throw new Error('mac-cleaner-csp: index.html has no <head>, so the built page would have no Content Security Policy');
        }
        return html.replace(head, (tag) => `${tag}\n    <meta http-equiv="Content-Security-Policy" content="${CSP}">`);
      },
    },
  };
}

export default defineConfig({
  main: {
    build: {
      // The scan process, the measuring processes it uses and the deleting process of a purge
      // (utilityProcess) run their own entries.
      rolldownOptions: {
        input: {
          index: 'src/main/index.ts',
          scanWorker: 'src/main/scanWorker.ts',
          measureWorker: 'src/main/measureWorker.ts',
          deleteWorker: 'src/main/deleteWorker.ts',
        },
      },
    },
  },
  preload: {
    build: {
      // Sandboxed preload scripts must be CommonJS.
      rolldownOptions: {
        output: { format: 'cjs', entryFileNames: '[name].cjs' },
      },
    },
  },
  renderer: {
    plugins: [react(), contentSecurityPolicy()],
    // electron-vite leaves every bundle unminified; the window's (React and the app) loads much faster minified.
    build: { minify: true },
  },
});
