/**
 * electron-builder's afterPack hook: tidy the parts of Electron the game never
 * uses or never reads, before the package is zipped.
 *
 * `dxcompiler.dll` and `dxil.dll` are DirectX's shader compiler, which
 * Chromium loads only for WebGPU. The game draws with a 2D canvas and the
 * page's own layers, and never asks for WebGPU; the two are 26 MB of the
 * unpacked app and about 9 MB of the download. Only the Windows build has them.
 *
 * Electron's and Chromium's licences are for people to read, not for the app,
 * so on Windows and Linux they go into `licenses/` with the game's own credits
 * (`extraFiles` in package.json), leaving beside the executable only what it
 * loads from there. On macOS they sit inside the app bundle already.
 *
 * Kept as CommonJS because electron-builder requires its hooks.
 *
 * @param {{electronPlatformName: string, appOutDir: string}} context
 */
const { mkdir, rename, rm } = require('node:fs/promises');
const { existsSync } = require('node:fs');
const { join } = require('node:path');

/** Files dropped from each platform's package. */
const UNUSED = {
  win32: ['dxcompiler.dll', 'dxil.dll'],
};

/** Files moved from beside the executable into `licenses/`. */
const LICENCES = ['LICENSE.electron.txt', 'LICENSES.chromium.html'];

exports.default = async function afterPack(context) {
  const platform = context.electronPlatformName;
  for (const name of UNUSED[platform] ?? []) {
    await rm(join(context.appOutDir, name), { force: true });
  }
  if (platform === 'win32' || platform === 'linux') {
    await mkdir(join(context.appOutDir, 'licenses'), { recursive: true });
    for (const name of LICENCES) {
      const from = join(context.appOutDir, name);
      if (existsSync(from)) await rename(from, join(context.appOutDir, 'licenses', name));
    }
  }
};
