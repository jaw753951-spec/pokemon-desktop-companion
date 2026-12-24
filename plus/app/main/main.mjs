/**
 * Application entry point.
 *
 * An always-on-top companion window. A second launch opens a second window,
 * with a save of its own, for playing with a friend on one PC; a third opens
 * nothing and brings the second forward (see `WINDOW_SLOT`).
 */
import { app, BrowserWindow, dialog } from 'electron';

import { registerHandlers, registerProtocolHandler, registerProtocolScheme } from './ipc.mjs';
import { placeMenu } from './menu.mjs';
import { WINDOW_SLOT } from './paths.mjs';
import { cleanTemporaryFiles, prepareSaveDirectory } from './save.mjs';
import { loadSettings } from './settings.mjs';
import { createWindow, getWindow } from './window.mjs';

registerProtocolScheme();

if (!WINDOW_SLOT) {
  app.quit();
} else {
  app.on('second-instance', (_event, _argv, _directory, data) => {
    // A launch passing by on its way to the second window's place.
    if (/** @type {any} */ (data)?.pdc === 'probe') return;
    const window = getWindow();
    if (window) {
      window.show();
      window.focus();
    }
  });

  app.whenReady().then(async () => {
    registerProtocolHandler();
    await prepareSaveDirectory();
    registerHandlers();
    await cleanTemporaryFiles();
    const settings = await loadSettings();
    createWindow(settings);
    await placeMenu(settings.language).catch((error) => console.warn('Could not add to the menu', error));

    app.on('activate', async () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow(await loadSettings());
    });
  }).catch(error=>{
    console.error(error);
    dialog.showErrorBox('Pokémon Desktop Companion', '저장 폴더를 준비하지 못했습니다. / Could not prepare the save directory.');
    app.quit();
  });

  // The companion is the whole app: closing its window ends the session on
  // every platform, macOS included.
  app.on('window-all-closed', () => app.quit());
}
