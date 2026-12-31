#!/usr/bin/env electron
/**
 * One of the two games of a friend-room take, hidden, driven from outside:
 * the update reel's room, trade and battle are two of these, a host and a
 * guest, each in its own process (the friend room is one per process).
 *
 *   npx electron dev/tools/trailer/multi-drive.mjs --port 7801 [--game <game folder, default this repository>] [--lang en]
 *
 * It listens on 127.0.0.1 only:
 *   POST /eval         the body is run in the page (awaited); answers its value as JSON
 *   GET  /shot         a PNG of the window now
 *   POST /open?file=   start a film; POST /frame adds the window as it is now; POST /close ends it
 *   POST /quit
 * The page's clock is `update-director.js`'s once `window.__update.setup()`
 * has run, so a film is a frame at a time whatever the network does between.
 * Nothing here ships.
 */
import { app, BrowserWindow, screen } from 'electron';
import { spawn } from 'node:child_process';
import http from 'node:http';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..', '..', '..');
const args = process.argv.slice(2);
const option = (flag, fallback) => (args.includes(flag) ? args[args.indexOf(flag) + 1] : fallback);
const GAME = resolve(option('--game', join(HERE, '..', '..', '..')));
const PORT = Number(option('--port', '7801'));
const FFMPEG = option('--ffmpeg', join(ROOT, 'trailer', 'tools', 'ffmpeg.exe'));
const LANGUAGE = option('--lang', 'en');
const WIDTH = 1920;
const HEIGHT = 1080;
const DENSITY = 2;

const userData = await mkdtemp(join(tmpdir(), `pdc-multi-${PORT}-`));
app.setPath('userData', userData);
await writeFile(join(userData, 'settings.json'), JSON.stringify({ language: LANGUAGE }));
app.commandLine.appendSwitch('force-device-scale-factor', String(DENSITY));
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
process.on('uncaughtException', (error) => console.error('uncaught', error));
process.on('unhandledRejection', (error) => console.error('unhandled', error));

const game = (path) => import(pathToFileURL(join(GAME, path)).href);
const { registerHandlers, registerProtocolHandler, registerProtocolScheme } = await game('app/main/ipc.mjs');
const { RENDERER_DIR } = await game('app/main/paths.mjs');
registerProtocolScheme();

app.whenReady().then(async () => {
  registerProtocolHandler();
  registerHandlers();
  const size = { width: WIDTH / DENSITY, height: HEIGHT / DENSITY };
  const display = screen.getAllDisplays().find((entry) => entry.workArea.width >= size.width && entry.workArea.height >= size.height);
  const area = (display ?? screen.getPrimaryDisplay()).workArea;
  const window = new BrowserWindow({
    ...size, x: area.x, y: area.y, show: false, frame: false, skipTaskbar: true, useContentSize: true,
    webPreferences: { preload: join(RENDERER_DIR, '..', 'preload', 'bridge.cjs'), contextIsolation: true, sandbox: false, backgroundThrottling: false },
  });
  window.setContentSize(size.width, size.height);
  window.webContents.on('console-message', (event) => {
    const message = /** @type {any} */ (event).message;
    if (/rror|^turn:|^multi:/.test(message)) console.log(`[page ${PORT}] ${message}`);
  });
  await window.loadFile(join(RENDERER_DIR, 'index.html'));
  await window.webContents.executeJavaScript(`${await readFile(join(HERE, 'update-director.js'), 'utf8')};true`, true);

  let encoder = null;
  let finished = null;
  const shot = async () => {
    let image = await window.webContents.capturePage();
    const got = image.getSize();
    if (got.width !== WIDTH || got.height !== HEIGHT) image = image.resize({ width: WIDTH, height: HEIGHT, quality: 'best' });
    return image;
  };
  const body = (request) => new Promise((done) => { let text = ''; request.on('data', (chunk) => { text += chunk; }); request.on('end', () => done(text)); });
  http.createServer(async (request, response) => {
    const where = new URL(request.url, 'http://x');
    try {
      if (where.pathname === '/eval') {
        const value = await window.webContents.executeJavaScript(`(async () => { ${await body(request)} })()`, true);
        response.end(JSON.stringify(value ?? null));
      } else if (where.pathname === '/shot') {
        response.setHeader('content-type', 'image/png');
        response.end((await shot()).toPNG());
      } else if (where.pathname === '/open') {
        encoder = spawn(FFMPEG, ['-y', '-loglevel', 'error', '-f', 'rawvideo', '-pix_fmt', 'bgra', '-s', `${WIDTH}x${HEIGHT}`, '-r', '60', '-i', '-',
          '-c:v', 'libx264', '-preset', 'medium', '-crf', '14', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', resolve(where.searchParams.get('file'))], { stdio: ['pipe', 'inherit', 'inherit'], windowsHide: true });
        finished = new Promise((done) => encoder.on('close', done));
        response.end('"open"');
      } else if (where.pathname === '/frame') {
        await window.webContents.executeJavaScript('window.__update.painted()', true);
        const image = await shot();
        if (!encoder.stdin.write(image.toBitmap())) await new Promise((done) => encoder.stdin.once('drain', done));
        response.end('"ok"');
      } else if (where.pathname === '/close') {
        encoder?.stdin.end();
        await finished;
        encoder = null;
        response.end('"closed"');
      } else if (where.pathname === '/quit') {
        response.end('"bye"');
        app.quit();
      } else {
        response.statusCode = 404;
        response.end('null');
      }
    } catch (error) {
      response.statusCode = 500;
      response.end(JSON.stringify(String(error?.stack ?? error)));
    }
  }).listen(PORT, '127.0.0.1', () => console.log(`multi-drive ${PORT} ready`));
});
app.on('window-all-closed', () => app.quit());
