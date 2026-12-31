/**
 * The macOS menu bar's way to the second window.
 *
 * Opening an app that is already running only brings it forward on macOS, so
 * starting the game again, the way to a second window elsewhere, cannot be done
 * from the Finder or the Dock there. The rest of the menu is Electron's own.
 */
import { Menu, MenuItem } from 'electron';
import { spawn } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { defaultLanguage, findLanguage } from '../shared/languages.mjs';
import { loadLanguages } from './languages.mjs';
import { AUTHORED_DIR, SECOND_WINDOW_ARGS, WINDOW_SLOT } from './paths.mjs';

const ITEM = 'second-window';

/** @param {string} code the language the game is in */
async function label(code) {
  const languages = await loadLanguages();
  const language = findLanguage(languages, code) ?? defaultLanguage(languages);
  const strings = JSON.parse(await readFile(join(AUTHORED_DIR, language?.strings ?? 'i18n/en.json'), 'utf8'));
  return strings['menu.secondWindow'];
}

/** A second one already open comes forward instead: see `WINDOW_SLOT`. */
function openSecondWindow() {
  spawn(process.execPath, SECOND_WINDOW_ARGS, { detached: true, stdio: 'ignore' }).unref();
}

/**
 * Put the item in the first window's File menu, in the game's language. Called
 * again when that language changes.
 * @param {string} code
 */
export async function placeMenu(code) {
  if (process.platform !== 'darwin' || WINDOW_SLOT !== 1) return;
  const text = await label(code);
  const menu = Menu.getApplicationMenu();
  const file = menu?.items.find((item) => item.role?.toLowerCase() === 'filemenu')?.submenu;
  if (!menu || !file) return;
  // A menu item's label is fixed once made: the old one is hidden.
  for (const item of file.items) if (item.id === ITEM) item.visible = false;
  file.insert(0, new MenuItem({ id: ITEM, label: text, click: openSecondWindow }));
  Menu.setApplicationMenu(menu);
}
