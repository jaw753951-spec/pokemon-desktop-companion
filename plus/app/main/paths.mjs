/**
 * Where the app's files live, in development and inside a packaged build.
 *
 * `npm run assets` writes into the repository, while `electron-builder` copies
 * the same directories into `process.resourcesPath` via `extraResources`, so
 * every lookup checks the packaged location first and falls back to the repo.
 */
import { app } from 'electron';
import { existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

// Derived from this module rather than `app.getAppPath()`, which points at
// whichever entry file Electron was handed — not the project root when a tool
// such as the screenshot harness boots the app itself.
const REPO_ROOT = fileURLToPath(new URL('../../', import.meta.url));

/** @param {string} name a top-level directory such as `assets` or `data` */
function resolve(name) {
  const packaged = join(process.resourcesPath ?? '', name);
  if (existsSync(packaged)) return packaged;
  return join(REPO_ROOT, name);
}

export const ASSET_DIR = resolve('assets');
export const DATA_DIR = join(resolve('data'), 'generated');
export const AUTHORED_DIR = join(resolve('data'), 'authored');
export const RENDERER_DIR = join(REPO_ROOT, 'app', 'renderer');

// Up to two windows run at once, for playing with a friend on one PC: each is
// a process of its own, with its own Electron instance lock and save
// directory. A launch takes the first window's place — the usual save — when
// it is free, and the second's, a profile of its own, when it is not; with
// both taken it opens nothing (see main.mjs). `--pdc-profile=2` asks for the
// second place outright, as the old two-window shortcut did.
//
// The lock is keyed on the userData directory, so the second place is tried
// after moving userData into its folder. A launch that finds the first place
// taken tells that window it is only passing through (`probe`), so the
// window does not jump to the front as the second one opens.
//
// On macOS a process that was refused one lock and takes another never gets as
// far as a window. There the launch starts over instead, asking for the second
// place from the outset, and this process ends.
const askedForSecond = process.argv.includes('--pdc-profile=2');
/** What starts the game in the second place. */
export const SECOND_WINDOW_ARGS = [...process.argv.slice(1).filter((arg) => arg !== '--pdc-profile=2'), '--pdc-profile=2'];
let slot = 0;
if (!askedForSecond && app.requestSingleInstanceLock({ pdc: 'probe' })) slot = 1;
else if (!askedForSecond && process.platform === 'darwin') app.relaunch({ args: SECOND_WINDOW_ARGS });
else {
  const directory = join(app.getPath('userData'), 'test-profile-2');
  mkdirSync(directory, { recursive: true });
  app.setPath('userData', directory);
  if (app.requestSingleInstanceLock({ pdc: 'open' })) slot = 2;
}
/** Which window this process is: 1, 2, or 0 when it is to end without one. */
export const WINDOW_SLOT = slot;
/** Whether this is the second window, with the second profile's save. */
export const TEST_PROFILE = slot === 2;

/** Per-user state: settings and save slots. Never inside the app bundle. */
export const USER_DIR = app.getPath('userData');
export const LEGACY_SAVE_DIR = join(USER_DIR, 'saves');
export const SAVE_DIR = join(USER_DIR, 'saves-plus-2');
export const SETTINGS_FILE = join(USER_DIR, 'settings.json');
