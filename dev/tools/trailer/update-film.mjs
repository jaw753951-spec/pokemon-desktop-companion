#!/usr/bin/env electron
/**
 * Film the update reel's battle takes in a game of the user's choosing (this
 * repository, by default), for `update-reel.mjs` to cut.
 *
 *   npx electron dev/tools/trailer/update-film.mjs --ffmpeg path/to/ffmpeg [--game <game folder, default this repository>] [--out trailer/update-1.1] [--only moves-01,mega-pair] [--lang en]
 *
 * Every take is one battle in a hidden 1920x1080 window, the game's stage
 * filling it, filmed a frame at a time on the page's own clock (see
 * `update-director.js`): `moves/NN a.mp4`, one Pokémon using its moves one
 * after another, and `mega/pair.mp4`, both sides Mega Evolving. Nothing ships.
 */
import { app, BrowserWindow, screen } from 'electron';
import { spawn } from 'node:child_process';
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { keepSounds } from './sounds.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..', '..', '..');
const args = process.argv.slice(2);
const option = (flag, fallback) => (args.includes(flag) ? args[args.indexOf(flag) + 1] : fallback);
const GAME = resolve(option('--game', join(HERE, '..', '..', '..')));
const OUT = resolve(option('--out', join(ROOT, 'trailer', 'update-1.1')));
const FFMPEG = option('--ffmpeg', join(ROOT, 'trailer', 'tools', 'ffmpeg.exe'));
const ONLY = option('--only', null)?.split(',') ?? null;
const LANGUAGE = option('--lang', 'en');
const WIDTH = 1920;
const HEIGHT = 1080;
const DENSITY = 2;

/**
 * The takes. A move take is one Pokémon's moves, a turn each, against a foe
 * that stands there; the cell it fills in the grid is its number.
 */
const MOVES = [
  [149, ['hyper-beam', 'hurricane', 'thunder-punch', 'outrage'], 230, 'sky'],
  [25, ['thunderbolt', 'iron-tail', 'thunder', 'quick-attack'], 130, 'pond'],
  [658, ['water-shuriken', 'dark-pulse', 'hydro-pump', 'ice-beam'], 609, 'water'],
  [448, ['aura-sphere', 'flash-cannon', 'close-combat', 'extreme-speed'], 248, 'cave'],
  [94, ['shadow-ball', 'sludge-bomb', 'dark-pulse', 'hypnosis'], 282, 'building'],
  [282, ['moonblast', 'psychic', 'thunderbolt', 'calm-mind'], 445, 'long-grass'],
  [445, ['earthquake', 'dragon-claw', 'stone-edge', 'fire-fang'], 257, 'sand'],
  [254, ['leaf-blade', 'leaf-storm', 'energy-ball', 'dragon-pulse'], 260, 'grass'],
  [248, ['stone-edge', 'crunch', 'dark-pulse', 'rock-slide'], 68, 'rock'],
  [6, ['flamethrower', 'air-slash', 'dragon-pulse', 'fire-blast'], 376, 'rock'],
  [150, ['psystrike', 'aura-sphere', 'ice-beam', 'recover'], 384, 'cave'],
  [257, ['blaze-kick', 'sky-uppercut', 'brave-bird', 'flare-blitz'], 212, 'gym'],
  [130, ['waterfall', 'hyper-beam', 'ice-fang', 'dragon-dance'], 6, 'water'],
  [700, ['moonblast', 'dazzling-gleam', 'hyper-voice', 'wish'], 635, 'long-grass'],
  [384, ['dragon-ascent', 'extreme-speed', 'outrage', 'hyper-beam'], 382, 'sky'],
  [143, ['body-slam', 'giga-impact', 'crunch', 'rest'], 68, 'grass'],
  [383, ['precipice-blades', 'eruption', 'solar-beam', 'earthquake'], 382, 'sand'],
  [382, ['origin-pulse', 'water-spout', 'blizzard', 'thunder'], 383, 'water'],
  [483, ['roar-of-time', 'flash-cannon', 'draco-meteor', 'earth-power'], 484, 'cave'],
  [484, ['spacial-rend', 'hydro-pump', 'aura-sphere', 'thunder'], 483, 'cave'],
  [250, ['sacred-fire', 'brave-bird', 'sky-attack', 'solar-beam'], 249, 'sky'],
  [249, ['aeroblast', 'hurricane', 'psychic', 'ice-beam'], 250, 'sky'],
  [493, ['judgment', 'hyper-beam', 'earth-power', 'swords-dance'], 487, 'champion'],
  [643, ['blue-flare', 'fusion-flare', 'draco-meteor', 'dragon-pulse'], 644, 'sky'],
  [644, ['bolt-strike', 'fusion-bolt', 'outrage', 'zap-cannon'], 643, 'sky'],
  [485, ['magma-storm', 'flash-cannon', 'earth-power', 'overheat'], 9, 'cave'],
  [491, ['dark-void', 'dark-pulse', 'focus-blast', 'sludge-bomb'], 488, 'building'],
  [492, ['seed-flare', 'energy-ball', 'leaf-storm', 'petal-dance'], 3, 'grass'],
  [386, ['psycho-boost', 'zap-cannon', 'superpower', 'swift'], 150, 'champion'],
  [381, ['luster-purge', 'draco-meteor', 'psychic', 'surf'], 380, 'water'],
  [716, ['geomancy', 'moonblast', 'focus-blast', 'thunder'], 717, 'long-grass'],
  [717, ['oblivion-wing', 'dark-pulse', 'hurricane', 'focus-blast'], 716, 'sky'],
  [3, ['frenzy-plant', 'solar-beam', 'sludge-bomb', 'petal-dance'], 9, 'grass'],
  [9, ['hydro-cannon', 'flash-cannon', 'ice-beam', 'surf'], 6, 'water'],
  [214, ['megahorn', 'close-combat', 'stone-edge', 'swords-dance'], 127, 'long-grass'],
  [792, ['moongeist-beam', 'moonblast', 'shadow-ball', 'psychic'], 791, 'champion'],
];
/**
 * The Mega forms' own moves, after the reel's run of them: Mega Evolved on a
 * first turn off the film, then the move again on film. The foe takes it all.
 */
const SIGNATURE = [
  [384, null, 'dragon-ascent', 143, 'sky'],
  [6, 'charizardite-y', 'overheat', 248, 'rock'],
  [94, 'mega-stone-gengar', 'shadow-ball', 143, 'building'],
  [448, 'mega-stone-lucario', 'aura-sphere', 248, 'cave'],
  [376, 'mega-stone-metagross', 'meteor-mash', 248, 'gym'],
  [282, 'mega-stone-gardevoir', 'moonblast', 445, 'long-grass'],
  [485, 'mega-stone-heatran', 'magma-storm', 143, 'cave'],
  [381, 'mega-stone-latios', 'luster-purge', 143, 'sky'],
];
/** The cold open: Mega Raichu Y alone, trying the moves that fill the most of the screen, `hook/<move>.mp4`. */
const HOOK_MOVES = ['thunder', 'discharge', 'zap-cannon', 'thunderbolt', 'rising-voltage', 'electro-ball'];
const TAKES = [
  ...MOVES.map(([species, moves, foe, backdrop], index) => ({
    name: `moves-${String(index + 1).padStart(2, '0')}`,
    file: join(OUT, 'moves', `${String(index + 1).padStart(2, '0')}a.mp4`),
    setup: { player: { species, level: 70, moves }, foe: { species: foe, level: 70 }, backdrop, moves },
    seconds: 40,
  })),
  {
    // Both sides with their stones, and the ring for each: the engine's own first turn.
    name: 'mega-pair',
    file: join(OUT, 'mega', 'pair.mp4'),
    setup: {
      player: { species: 6, level: 70, item: 'charizardite-x', moves: ['flare-blitz', 'dragon-claw', 'outrage', 'fire-punch'] },
      foe: { species: 150, level: 70, item: 'mega-stone-mewtwo-y', moves: ['psystrike', 'aura-sphere', 'shadow-ball', 'focus-blast'] },
      backdrop: 'champion', moves: null, megaRing: true, foeMega: true,
    },
    seconds: Number(option('--mega-seconds', '14')),
  },
  ...SIGNATURE.map(([species, item, move, foe, backdrop], index) => ({
    name: `signature-${String(index + 1).padStart(2, '0')}`,
    file: join(OUT, 'signature', `${String(index + 1).padStart(2, '0')}.mp4`),
    setup: {
      player: { species, level: 70, item, moves: [move] },
      foe: { species: foe, level: 30, hp: 9999, moves: ['splash'] },
      backdrop, moves: null, megaRing: true, skip: 1, turns: 1,
    },
    seconds: 12,
  })),
  ...HOOK_MOVES.map((move) => ({
    name: `hook-${move}`,
    file: join(OUT, 'hook', `${move}.mp4`),
    setup: {
      player: { species: 26, level: 70, item: 'mega-stone-raichu-y', moves: [move] },
      foe: { species: 143, level: 30, hp: 9999, moves: ['splash'] },
      backdrop: 'champion', moves: null, megaRing: true, skip: 1, turns: 1,
    },
    seconds: 9,
  })),
  {
    // The reel's opening: Dragonite Mega Evolving on film, then its Hyper Beam, alone on its side.
    name: 'lead-dragonite',
    file: join(OUT, 'hook', 'mega-dragonite.mp4'),
    setup: {
      player: { species: 149, level: 70, item: 'mega-stone-dragonite', moves: ['hyper-beam'] },
      foe: { species: 143, level: 30, hp: 9999, moves: ['splash'] },
      backdrop: 'sky', moves: null, megaRing: true, turns: 1,
    },
    seconds: 14,
  },
].filter((take) => !ONLY || ONLY.some((name) => take.name === name || take.name.startsWith(`${name}-`)));

const userData = await mkdtemp(join(tmpdir(), 'pdc-update-'));
app.setPath('userData', userData);
await writeFile(join(userData, 'settings.json'), JSON.stringify({ language: LANGUAGE }));
app.commandLine.appendSwitch('force-device-scale-factor', String(DENSITY));
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
// Nothing of a failed run is to come up on the user's screen (an Electron error dialog would).
process.on('uncaughtException', (error) => { console.error(error); app.exit(1); });
process.on('unhandledRejection', (error) => { console.error(error); app.exit(1); });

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
    if (/^turn:|rror/.test(message)) console.log(`[page] ${message}`);
  });
  window.webContents.on('render-process-gone', (_event, details) => { console.error(`the page went away (${details.reason})`); app.exit(1); });
  await window.loadFile(join(RENDERER_DIR, 'index.html'));
  const run = (code) => window.webContents.executeJavaScript(code, true);
  await run(`${await readFile(join(HERE, 'update-director.js'), 'utf8')};true`);
  await run(`window.__update.setup(${JSON.stringify({ language: LANGUAGE })})`);
  // A hidden window runs its animation frames only as it is photographed: the loop is handed to the clock here.
  for (let i = 0; i < 3; i++) { await window.webContents.capturePage(); await new Promise((done) => setTimeout(done, 50)); }
  console.log(`loop on the clock: ${await run('window.__update.warm()')}`);
  for (const [index, take] of TAKES.entries()) {
    await mkdir(dirname(take.file), { recursive: true });
    const ready = await run(`window.__update.begin(${JSON.stringify(take.setup)})`);
    if (!ready.ok) { console.log(`${take.name}: the battle never asked for a turn ${JSON.stringify(ready)}`); await writeFile(take.file.replace(/\.mp4$/, '-stuck.png'), (await window.webContents.capturePage()).toPNG()); continue; }
    const encoder = spawn(FFMPEG, ['-y', '-loglevel', 'error', '-f', 'rawvideo', '-pix_fmt', 'bgra', '-s', `${WIDTH}x${HEIGHT}`, '-r', '60', '-i', '-',
      '-c:v', 'libx264', '-preset', 'medium', '-crf', '14', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', take.file], { stdio: ['pipe', 'inherit', 'inherit'], windowsHide: true });
    const finished = new Promise((done) => encoder.on('close', done));
    // A hidden window shows what it last laid out until it is photographed once.
    if (index === 0) for (let i = 0; i < 2; i++) { await run('window.__update.painted()'); await window.webContents.capturePage(); }
    await run('window.__update.mark()');
    let frames = 0;
    for (; frames < take.seconds * 60; frames++) {
      const answer = await run('window.__update.frame()');
      if (answer === 'over-skip') break;
      await run('window.__update.painted()');
      let image = await window.webContents.capturePage();
      const got = image.getSize();
      if (got.width !== WIDTH || got.height !== HEIGHT) image = image.resize({ width: WIDTH, height: HEIGHT, quality: 'best' });
      if (!encoder.stdin.write(image.toBitmap())) await new Promise((done) => encoder.stdin.once('drain', done));
      if (frames === 30) await writeFile(take.file.replace(/\.mp4$/, '.png'), image.toPNG());
    }
    encoder.stdin.end();
    await finished;
    await keepSounds((code) => run(`(async () => { ${code} })()`), join(OUT, 'sfx'), take.file.replace(/\.mp4$/, '.sfx.json'));
    console.log(`${take.name}: ${(frames / 60).toFixed(2)}s -> ${take.file}`);
  }
  app.quit();
});
app.on('window-all-closed', () => app.quit());
