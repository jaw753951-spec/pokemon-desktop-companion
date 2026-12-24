/**
 * The renderer's whole view of the system.
 *
 * Everything the game needs from Node — settings, save slots, window control —
 * goes through these channels, so the renderer itself stays plain DOM, Canvas
 * and WebAudio. Game data and assets are served over the `pdc://` protocol
 * instead, so the renderer can `fetch` them like any web app.
 */
import { app, clipboard, ipcMain, net, protocol } from 'electron';
import { readFileSync } from 'node:fs';
import { join, normalize, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { placeMenu } from './menu.mjs';
import { ASSET_DIR, AUTHORED_DIR, DATA_DIR, RENDERER_DIR } from './paths.mjs';
import { deleteSlot, listSlots, readSlot, writeSlot, issueOwnership } from './save.mjs';
import { loadSettings, saveSettings, SCALE_STEPS } from './settings.mjs';
import { applyScale, beginDrag, dragTo, endDrag } from './window.mjs';
import { friendCommand, placeFriendScreen, shareScreen, tradeAcquisitionIndex } from './friends.mjs';

/** Roots the `pdc://` protocol will serve, by host name. */
const ROOTS = { assets: ASSET_DIR, data: DATA_DIR, authored: AUTHORED_DIR };

/**
 * The build's version, from the project's own package.json — which the
 * packaged app carries beside this code. Not `app.getVersion()`: a harness
 * booting these modules from another entry point gets Electron's version
 * from that.
 */
const VERSION = JSON.parse(readFileSync(fileURLToPath(new URL('../../package.json', import.meta.url)), 'utf8')).version;

/** Must run before `app.ready`. */
export function registerProtocolScheme() {
  protocol.registerSchemesAsPrivileged([
    {
      scheme: 'pdc',
      privileges: {
        standard: true,
        secure: true,
        supportFetchAPI: true,
        stream: true,
        // The renderer is a file:// page, so every pdc:// read is cross-origin.
        corsEnabled: true,
      },
    },
  ]);
}

export function registerProtocolHandler() {
  protocol.handle('pdc', async (request) => {
    const url = new URL(request.url);
    const root = ROOTS[url.hostname];
    if (!root) return new Response('Unknown asset root', { status: 404 });

    // Reject anything that escapes its root, however it was encoded.
    const relative = normalize(decodeURIComponent(url.pathname)).replace(/^[/\\]+/, '');
    if (relative.split(sep).includes('..')) return new Response('Forbidden', { status: 403 });

    const response = await net.fetch(pathToFileURL(join(root, relative)).toString());
    if (!response.ok) return response;

    // Re-issue with the CORS header the file:// renderer needs to read it.
    const headers = new Headers(response.headers);
    headers.set('access-control-allow-origin', '*');
    return new Response(response.body, { status: response.status, headers });
  });
}

export function registerHandlers() {
  handle('friends:command', (command) => friendCommand(command));
  // The screen trade needs the window that asked, which the plain handlers drop.
  ipcMain.handle('friends:share', (event, on) => {
    if (!gameFrame(event)) throw new Error('friends:share: Unauthorized game window.');
    shareScreen(event.sender, !!on);
  });
  ipcMain.handle('friends:place', (event, rect) => {
    if (!gameFrame(event)) throw new Error('friends:place: Unauthorized game window.');
    const ok = rect && ['x', 'y', 'width', 'height'].every(k => Number.isFinite(rect[k])) && rect.width > 0 && rect.height > 0;
    placeFriendScreen(event.sender, ok ? rect : null);
  });
  handle('friends:copy', (code) => {
    if (typeof code !== 'string' || code.length > 80) throw new Error('초대 코드 오류');
    clipboard.writeText(code);
  });
  handle('settings:get', () => loadSettings());

  handle('settings:set', async (patch) => {
    const before = await loadSettings();
    const settings = await saveSettings(patch);
    if (settings.scale !== before.scale) applyScale(settings.scale);
    if (settings.language !== before.language) placeMenu(settings.language).catch(() => {});
    return settings;
  });

  handle('settings:scaleSteps', () => SCALE_STEPS);

  handle('saves:list', () => listSlots());
  handle('saves:read', (slot) => readSlot(slot));
  handle('saves:write', ({ slot, save }) => writeSlot(slot, save));
  handle('saves:ownership', ({ slot, pokemon, origin, tradeId }) => {
    if (origin==='trade') {
      const position=tradeAcquisitionIndex(tradeId,pokemon);
      if(position<0)throw Error('확정된 교환 기록이 없습니다.');
      return issueOwnership(slot,pokemon,origin,tradeId+':'+position);
    }
    return issueOwnership(slot,pokemon,origin);
  });
  handle('saves:delete', (slot) => deleteSlot(slot));

  // One message per pointer move rather than a throttled timer: the moves
  // arrive at the frame rate the pointer itself does, and a timer coarse
  // enough to batch them makes the drag feel like it is being pulled through
  // sand. Each one carries the whole distance from where the drag began, so
  // an out-of-order or late message is harmless rather than a step too many.
  handle('window:dragStart', () => beginDrag());
  handle('window:dragTo', ({ dx, dy }) => dragTo(Number(dx), Number(dy)));
  handle('window:dragEnd', async () => {
    const at = endDrag();
    if (at) await saveSettings({ windowX: at.x, windowY: at.y });
    return at;
  });

  handle('app:version', () => VERSION);

  handle('app:quit', async (/** @type {{slot?: string, save?: any}} */ { slot, save } = {}) => {
    // "Save and quit" must not lose the run if the write fails.
    if (Number.isInteger(slot) && save) await writeSlot(slot, save);
    app.quit();
    return true;
  });
}

/**
 * Wrap a handler so a thrown error reaches the renderer as a rejected promise
 * with a readable message rather than Electron's opaque serialization error.
 * @param {string} channel
 * @param {(payload: any) => any} fn
 */
/** Whether a message came from the game's own page, not a frame or other page. */
function gameFrame(event) {
  const sender=event.senderFrame;
  return Boolean(sender && !sender.parent && sender.url===pathToFileURL(join(RENDERER_DIR,'index.html')).href);
}
function handle(channel, fn) {
  ipcMain.handle(channel, async (event, payload) => {
    try {
      if (!gameFrame(event)) throw Error('Unauthorized game window.');
      return await fn(payload);
    } catch (error) {
      throw new Error(`${channel}: ${error instanceof Error ? error.message : String(error)}`);
    }
  });
}
