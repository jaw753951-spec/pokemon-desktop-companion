// Scratch Electron entry: boots the "plus" build's main modules with a throwaway
// userData, opens one game window and a 127.0.0.1 control port for a driver.
//   electron agent.mjs --app <extracted asar dir> --user <dir> --port 9301 --x 0 --y 0 [--pdc-profile=2]
import { app } from 'electron';
import http from 'node:http';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const args = process.argv.slice(2);
const opt = (f, d) => { const i = args.indexOf(f); return i >= 0 ? args[i + 1] : d; };
const APP = opt('--app');
const USER = opt('--user');
const PORT = Number(opt('--port', '9301'));
const X = Number(opt('--x', '0'));
const Y = Number(opt('--y', '0'));
mkdirSync(USER, { recursive: true });
// An error in the main process is logged, never shown as a dialog on the user's screen.
const fails = [];
process.on('uncaughtException', (error) => { fails.push(String(error?.stack ?? error)); console.error('[main error]', error); });
process.on('unhandledRejection', (error) => { fails.push(String(error?.stack ?? error)); console.error('[main rejection]', error); });
app.setPath('userData', USER);

const mod = (p) => import(pathToFileURL(join(APP, 'app', 'main', p)).href);
const { registerHandlers, registerProtocolHandler, registerProtocolScheme } = await mod('ipc.mjs');
const { loadSettings } = await mod('settings.mjs');
const { createWindow } = await mod('window.mjs');

registerProtocolScheme();
app.whenReady().then(async () => {
  // The game only ever learns about one display, far off every real one, so
  // its window opens there and never on the user's screen.
  const { screen } = await import('electron');
  const fake = { id: 1, scaleFactor: 1, rotation: 0, bounds: { x: -6000, y: -3000, width: 1920, height: 1080 }, workArea: { x: -6000, y: -3000, width: 1920, height: 1080 }, size: { width: 1920, height: 1080 }, workAreaSize: { width: 1920, height: 1080 } };
  screen.getPrimaryDisplay = () => fake;
  screen.getAllDisplays = () => [fake];
  screen.getDisplayMatching = () => fake;
  screen.getDisplayNearestPoint = () => fake;
  registerProtocolHandler();
  registerHandlers();
  // Kept off every display and out of the taskbar: tests never show on the user's screen.
  const win = createWindow({ ...(await loadSettings()), scale: 2, windowX: -6000 + X, windowY: -3000 + Y });
  win.setSkipTaskbar(true);
  win.webContents.setBackgroundThrottling(false);
  const park = () => { const b = win.getBounds(); if (b.x > -5000) win.setPosition(-6000 + X, -3000 + Y); };
  win.on('show', park); win.on('move', park); park();
  win.blur?.();
  win.webContents.on('console-message', (_e, _l, m) => console.log(`[r${PORT}] ${m}`));
  http.createServer(async (req, res) => {
    let body = '';
    for await (const c of req) body += c;
    try {
      const u = new URL(req.url, 'http://x');
      let out;
      if (u.pathname === '/eval') {
        out = await win.webContents.executeJavaScript(`(async () => { ${body} })()`, true);
      } else if (u.pathname === '/shot') {
        const img = await win.webContents.capturePage();
        writeFileSync(u.searchParams.get('file'), img.toPNG());
        out = img.getSize();
      } else if (u.pathname === '/errors') {
        out = fails;
      } else if (u.pathname === '/bounds') {
        out = win.getBounds();
      } else if (u.pathname === '/quit') {
        res.end('{}');
        app.quit();
        return;
      }
      res.end(JSON.stringify({ ok: true, out }));
    } catch (e) {
      res.statusCode = 500;
      res.end(JSON.stringify({ ok: false, error: String(e?.stack ?? e) }));
    }
  }).listen(PORT, '127.0.0.1', () => console.log(`agent ready ${PORT}`));
});
app.on('window-all-closed', () => app.quit());
