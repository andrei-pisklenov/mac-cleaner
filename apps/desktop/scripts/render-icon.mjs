// Renders build/icon.svg to build/icon.png (1024 px) and build/icon.icns, the app icon.
// Runs inside Electron (which the project already has) so the SVG renders exactly, with
// transparency; then uses macOS's own sips and iconutil. Run with `yarn icon`.
import { execFileSync } from 'node:child_process';
// eslint-disable-next-line no-restricted-imports -- removes only the temporary iconset folder created below
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { app, BrowserWindow } from 'electron';

const buildDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'build');
const SIZE = 1024;

// Render without a Dock icon or focus change.
app.setActivationPolicy?.('prohibited');

async function render() {
  const svg = await readFile(path.join(buildDir, 'icon.svg'), 'utf8');
  const win = new BrowserWindow({
    width: SIZE,
    height: SIZE,
    show: false,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    webPreferences: { offscreen: true, sandbox: true, contextIsolation: true },
  });
  win.webContents.setFrameRate(1);
  const style = 'html,body{margin:0;padding:0;overflow:hidden;background:transparent}svg{display:block}';
  const html = `<!doctype html><html><head><style>${style}</style></head><body>${svg}</body></html>`;
  await win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
  await new Promise((resolve) => setTimeout(resolve, 500));
  const image = await win.webContents.capturePage({ x: 0, y: 0, width: SIZE, height: SIZE });
  const png = path.join(buildDir, 'icon.png');
  await writeFile(png, image.resize({ width: SIZE, height: SIZE, quality: 'best' }).toPNG());

  // The iconset macOS expects, then the .icns file.
  const temp = await mkdtemp(path.join(tmpdir(), 'mac-cleaner-icon-'));
  try {
    const iconset = path.join(temp, 'icon.iconset');
    await mkdir(iconset);
    for (const size of [16, 32, 128, 256, 512]) {
      for (const scale of [1, 2]) {
        const name = `icon_${size}x${size}${scale === 2 ? '@2x' : ''}.png`;
        const pixels = String(size * scale);
        execFileSync('/usr/bin/sips', ['-z', pixels, pixels, png, '--out', path.join(iconset, name)], { stdio: 'ignore' });
      }
    }
    execFileSync('/usr/bin/iconutil', ['-c', 'icns', iconset, '-o', path.join(buildDir, 'icon.icns')]);
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
  console.log(`Wrote ${path.join(buildDir, 'icon.png')} and icon.icns`);
}

app.whenReady().then(render).then(() => app.exit(0), (error) => {
  console.error(error);
  app.exit(1);
});
