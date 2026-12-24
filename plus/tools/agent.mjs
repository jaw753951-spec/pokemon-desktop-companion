// Scratch Electron entry: boots the "plus" build's main modules with a throwaway
// userData, opens one game window and a 127.0.0.1 control port for a driver.
//   electron agent.mjs --app <extracted asar dir> --user <dir> --port 9301 --x 0 --y 0 [--pdc-profile=2]
import { app , nativeImage } from 'electron';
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
  const saveModule = await mod('save.mjs');
  if (saveModule.prepareSaveDirectory) await saveModule.prepareSaveDirectory();
  registerHandlers();
  if (saveModule.cleanTemporaryFiles) await saveModule.cleanTemporaryFiles();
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
        let img = await win.webContents.capturePage();
        // Views laid over the page (the friend's screen) are not in the page's
        // picture: put them in, as the player sees them.
        const views = win.contentView.children.filter(v => v.webContents && v.webContents !== win.webContents && (v.getVisible?.() ?? true));
        if (views.length) {
          const { width: W, height: H } = img.getSize();
          const [cw] = win.getContentSize();
          const k = W / cw;
          const base = Buffer.from(img.toBitmap());
          for (const v of views) {
            const b = v.getBounds();
            let vi;
            try { vi = await v.webContents.capturePage(); if (vi.isEmpty()) throw 0; }
            catch { vi = nativeImage.createFromDataURL(await v.webContents.executeJavaScript('document.getElementById("c").toDataURL()')); }
            if (vi.isEmpty()) continue;
            const { width: vw, height: vh } = vi.getSize();
            const vb = vi.toBitmap();
            const dw = Math.round(b.width * k), dh = Math.round(b.height * k);
            for (let y = 0; y < dh; y++) for (let x = 0; x < dw; x++) {
              const tx = Math.round(b.x * k) + x, ty = Math.round(b.y * k) + y;
              if (tx < 0 || ty < 0 || tx >= W || ty >= H) continue;
              const si = (Math.floor(y * vh / dh) * vw + Math.floor(x * vw / dw)) * 4, di = (ty * W + tx) * 4;
              const al = vb[si + 3] / 255;
              for (let c = 0; c < 3; c++) base[di + c] = Math.round(vb[si + c] * al + base[di + c] * (1 - al));
            }
          }
          img = nativeImage.createFromBitmap(base, { width: W, height: H });
        }
        writeFileSync(u.searchParams.get('file'), img.toPNG());
        out = img.getSize();
      } else if (u.pathname === '/burst') {
        // Wait for a battle line, then take n pictures gap ms apart.
        const until = new RegExp(u.searchParams.get('until') ?? '.');
        for (let i = 0; i < 1500; i++) {
          const text = await win.webContents.executeJavaScript('document.querySelector(".battle-message")?.textContent ?? ""');
          if (until.test(text)) break;
          await new Promise(r => setTimeout(r, 5));
        }
        const n = Number(u.searchParams.get('n') ?? 8), gap = Number(u.searchParams.get('gap') ?? 100);
        const imgs = [];
        for (let i = 0; i < n; i++) { const t0 = Date.now(); imgs.push(await win.webContents.capturePage()); await new Promise(r => setTimeout(r, Math.max(0, gap - (Date.now() - t0)))); }
        imgs.forEach((img, i) => writeFileSync(u.searchParams.get('file') + '-' + i + '.png', img.toPNG()));
        out = imgs.length;
      } else if (u.pathname === '/viewshot') {
        const v = win.contentView.children.find(v => v.webContents && v.webContents !== win.webContents);
        if (!v) out = 'no view';
        else {
          const vi = nativeImage.createFromDataURL(await v.webContents.executeJavaScript('document.getElementById("c").toDataURL()'));
          writeFileSync(u.searchParams.get('file'), vi.toPNG());
          out = { size: vi.getSize(), bounds: v.getBounds(), visible: v.getVisible?.() };
        }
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
