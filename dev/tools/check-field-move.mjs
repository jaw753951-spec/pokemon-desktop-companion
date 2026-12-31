/** Use a move on the road in a hidden window and photograph it: electron dev/tools/check-field-move.mjs <out folder> [move] */
// Needs the road-move hooks the game does not have: run it from a checkout with
// dev/tools/trailer/christmas-reel-app.patch applied (see the patch's notes).
import { app, BrowserWindow } from 'electron';
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const fail = (error) => { console.error('FAILED', error); app.exit(1); };
process.on('uncaughtException', fail);
process.on('unhandledRejection', fail);
setTimeout(() => fail('timed out'), 90000);
const [out, move = 'thunderbolt'] = process.argv.slice(2);
app.setPath('userData', await mkdtemp(join(tmpdir(), 'pdc-cast-')));
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
const ipc = await import('../../app/main/ipc.mjs');
const { RENDERER_DIR } = await import('../../app/main/paths.mjs');
ipc.registerProtocolScheme();
app.whenReady().then(async () => {
  ipc.registerProtocolHandler();
  ipc.registerHandlers();
  await mkdir(out, { recursive: true });
  const window = new BrowserWindow({ width: 960, height: 540, show: false, frame: false, skipTaskbar: true, useContentSize: true,
    webPreferences: { preload: join(RENDERER_DIR, '..', 'preload', 'bridge.cjs'), contextIsolation: true, sandbox: false, backgroundThrottling: false } });
  window.webContents.setAudioMuted(true);
  window.webContents.on('console-message', (event) => console.log('[page]', event.message));
  await window.loadFile(join(RENDERER_DIR, 'index.html'));
  const run = (code) => window.webContents.executeJavaScript(code, true);
  await new Promise((resolve) => setTimeout(resolve, 3000));
  const result = await run(`(async () => {
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const { startRun } = await import('./scenes/field.mjs');
    const { createPokemon } = await import('./engine/pokemon.mjs');
    const { Rng } = await import('./core/rng.mjs');
    const { gameData } = await import('./core/data.mjs');
    const app = window.__pdcApp;
    const rng = new Rng(1);
    const save = (await import('./scenes/starter.mjs')).newSave(rng, createPokemon(rng, 25, 30, { ivFloor: 20 }), {});
    startRun(app, { slot: 0, save });
    app.session.area = gameData().areas.find((entry) => entry.id === 'route103');
    app.session.eventTimer = 1e9;
    app.scene.prepareMove('${move}', app);
    await wait(3000);
    window.requestAnimationFrame = () => 0;
    await wait(100);
    window.__cast = { done: false };
    return 'ready';
  })().catch((error) => 'page error: ' + (error?.stack ?? error))`);
  console.log(result);
  if (result !== 'ready') return fail(result);
  const tick = (count) => run(`for (let i = 0; i < ${count}; i++) window.__pdcApp.tick(50); true`);
  const shot = async (name) => {
    // A hidden window is a photograph behind: the first one is thrown away.
    for (let i = 0; i < 2; i++) {
      await new Promise((resolve) => setTimeout(resolve, 60));
      const image = await window.webContents.capturePage();
      if (i) await writeFile(join(out, name + '.png'), image.toPNG());
    }
  };
  const offset = () => run('window.__pdcApp.scene.offset');
  await tick(1);
  await shot('before');
  const from = await offset();
  const started = await run(`window.__pdcApp.scene.useMove('${move}', window.__pdcApp, { onDone: () => { window.__cast.done = true; } })`);
  let ticks = 0;
  while (ticks < 80 && !(await run('window.__cast.done'))) {
    await tick(1);
    if (ticks++ % 5 === 2) await shot('cast-' + String(ticks).padStart(2, '0'));
  }
  const held = await offset();
  const done = await run('window.__cast.done');
  await tick(20);
  await shot('after');
  console.log(JSON.stringify({ started, done, ticks, stoodStill: held - from, walkedAfter: (await offset()) - held }));
  app.exit(0);
});
