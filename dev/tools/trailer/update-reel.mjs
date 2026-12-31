/**
 * Cut an update's reel out of takes that have already been recorded, with
 * the sounds they heard laid under the music.
 *
 *   node dev/tools/trailer/update-reel.mjs --ffmpeg path/to/ffmpeg [--clips trailer/update-1.1] [--lang en]
 *     [--song-a mus_x --song-b mus_y] [--a-bars 16] [--level-bars 1.25,0.5,0.5,0.5,0.5,2.75] [--signature 03,04,02,08,01]
 *
 * It films nothing itself. The clips folder holds, each take with the
 * `.sfx.json` its filming wrote (see `sounds.mjs`) and the sounds in `sfx/`:
 *
 *   moves/01a.mp4 ... 36a.mp4           one Pokémon's moves a cell, played back to back
 *   multi/join.mp4 trade.mp4 battle.mp4 the friend room, seen from my window (`multi-film.mjs`),
 *                                       with `.cues.json`: where what was pressed was
 *   mega/pair.mp4                       both sides Mega Evolving
 *   mega/01.png ... 12.png              the run of Mega forms, one a beat
 *   signature/NN.mp4                    a Mega form using its own move
 *
 * The first song runs to the end of a phrase `--a-bars` bars in, as the
 * battle ends; the second from the Mega Evolutions on. Both start where
 * their bars do, so every cut falls on one.
 */
import { spawn } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { remap, shoot, track } from './camera.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const args = process.argv.slice(2);
const option = (flag, fallback) => (args.includes(flag) ? args[args.indexOf(flag) + 1] : fallback);
const FFMPEG = option('--ffmpeg', 'ffmpeg');
const CLIPS = resolve(option('--clips', join(ROOT, 'trailer', 'update-1.1')));
const LANG = option('--lang', 'en');
/** A version's name, put on its file and its own work folder, so versions can be cut side by side. */
const NAME = option('--name', '');
const WORK = join(CLIPS, NAME ? `work-${NAME}` : 'work');
const FPS = 60;

/**
 * The music: one song up to the Mega Evolutions and another from them on,
 * recorded on the game's synthesiser by `render-songs.mjs`. Each starts
 * where its bars do (`align`: a whole number of bars before its loop), or
 * at `--a-from`/`--b-from` seconds.
 */
const MUSIC_DIR = resolve(option('--music-dir', join(CLIPS, 'music')));
function song(name, from) {
  if (!name) return { name: null, at: 0, bar: (60 / 130) * 4 };
  const notes = JSON.parse(readFileSync(join(MUSIC_DIR, 'songs', `${name}.json`), 'utf8'));
  const tempo = JSON.parse(readFileSync(join(MUSIC_DIR, 'songs', `${name}.tempo.json`), 'utf8'));
  const bpm = tempo[0]?.[1] ?? 120;
  const bar = (60 / bpm) * 4;
  const at = from === 'loop' ? notes.loop ?? 0 : from === 'align' ? (notes.loop ?? 0) % bar : Number(from ?? 0);
  return { name, at, bar, wav: join(MUSIC_DIR, 'wav', `${name}.wav`) };
}
const SONG_A = song(option('--song-a', 'mus_b_frontier'), option('--a-from', 'loop'));
const SONG_B = song(option('--song-b', 'mus_vs_frontier_brain'), option('--b-from', 'align'));
const BAR_A = SONG_A.bar;
const BAR_B = SONG_B.bar;
const BEAT_B = BAR_B / 4;
/** As many bars as come nearest to so many seconds, and at least one. */
const barsFor = (seconds, bar) => Math.max(1, Math.round(seconds / bar));

/** The grid's sizes, 1 to 36, and how many bars each is up for: the last, the fullest, longest. */
const LEVELS = option('--level-bars', '1.25,0.5,0.5,0.5,0.5,2.75').split(',').map((bars, i) => ({ n: i + 1, bars: Number(bars) }));
const CELLS = LEVELS.at(-1).n ** 2;
/**
 * A cold open of so many bars before the grid (`--hook-bars`): a Mega form's
 * own move under the update's name, to hold whoever is scrolling past.
 */
/** `--lead`: a take that opens the grid in its first cell, from its own start (a Mega Evolution, say), under the update's name. */
const LEAD = option('--lead', null);
const HOOK_TAKE = option('--hook-take', null);
/**
 * Or `--hook-take`: one Pokémon alone on its side of the field, `--hook-s` long,
 * the screen filling with `--hook-colour` from `--hook-fill` seconds in, and the
 * grid opening out of that colour; the music comes in only with the grid.
 */
const HOOK_S = HOOK_TAKE ? Number(option('--hook-s', '3')) : Number(option('--hook-bars', '0')) * BAR_A;
const HOOK_CLIP = option('--hook-clip', '01');
const HOOK_FILL = Number(option('--hook-fill', String(HOOK_S - 0.4)));
const HOOK_COLOUR = option('--hook-colour', '0xffe14a');
const HOOK_FROM = Number(option('--hook-from', '0'));
/** Where the first song begins, in the reel. */
// `--music-lead-bars`: the song comes in so many bars before the grid, under the cold open's end.
const MUSIC_AT = HOOK_TAKE ? Math.max(0, HOOK_S - Number(option('--music-lead-bars', '0')) * BAR_A) : 0;
const GRID_S = LEVELS.reduce((sum, level) => sum + level.bars, 0) * BAR_A;
/** The first song stops this many bars in, at the end of a phrase, with the battle. */
const MEGA_AT = MUSIC_AT + Number(option('--a-bars', '16')) * BAR_A;
const MULTI_S = MEGA_AT - HOOK_S - GRID_S;
/** Which of the friend room's takes are shown, and whether the battle skips the foe's first move. */
const SHOTS = option('--multi', 'join,trade,battle').split(',');
const SKIP_FOE = args.includes('--skip-foe');
/** `--join-short`: the room joined from its Join button on, without the field and the Friends panel. */
const JOIN_SHORT = args.includes('--join-short');
/** How much faster the battle's move menu goes by while it waits for a pick. */
const MENU_SPEED = Number(option('--menu-speed', '1'));
/** Out of black onto the two of them facing off, the camera going from the one to the other. */
const PAN_S = Number(option('--pan-bars', String(barsFor(3.8, BAR_B)))) * BAR_B;
/** From there: Mewtwo Mega Evolving close up, then the battle again as Charizard does; so many bars in all. */
const INTRO_S = Number(option('--mega-bars', '10')) * BAR_B;
const ROLL = Number(option('--roll', '12'));
const ROLL_S = ROLL * BEAT_B;
const LOGO_S = Number(option('--logo-s', '4.5'));
/** `--safe`: words kept clear of what Instagram lays over a reel's foot. */
const SAFE = args.includes('--safe');

const moves = Number(option('--moves', '837'));
const megas = Number(option('--megas', '91'));
/** The lines: a small one and a big one, the big one's size, as the 1.0 reel has them. */
const WORDS = {
  en: { hook: ['NEW UPDATE', 'VERSION 1.1', 150], moves: ['MOVE ANIMATIONS ADDED', moves, 192], multi: ['FULL ONLINE', 'MULTIPLAYER', 138], multiSub: 'WITH TRADING & BATTLES', mega: ['MEGA EVOLUTIONS ADDED', megas, 192], out: ['VERSION 1.1', 'AVAILABLE NOW', 112] },
  ko: { hook: ['신규 업데이트', '버전 1.1', 150], moves: ['기술 애니메이션 추가', moves, 192], multi: ['풀 온라인', '멀티플레이 지원', 132], multiSub: '교환과 대전까지', mega: ['메가진화 추가', megas, 192], out: ['1.1 업데이트', '지금 이용 가능', 140] },
}[LANG];
/** Where they sit, as shares of the height: over a battle's seam, over the picture, under whoever is shown. */
const BATTLE_AT = 0.43;
const TOP_AT = 0.2;
/** The multiplayer words sit higher, to leave room for their third line above the picture. */
const MULTI_AT = 0.13;
const FEET_AT = SAFE ? 0.71 : 0.8;
/** How far the run of forms is raised, to leave room for the words under it. */
const RAISE = SAFE ? 110 : 0;

const FONT = "'C\\:/Windows/Fonts/malgunbd.ttf'";
const quote = (words) => `'${words.replace(/[\\':%]/g, (c) => `\\${c}`)}'`;
const CAPTION_FONT = LANG === 'ko' ? FONT : "'C\\:/Windows/Fonts/seguibl.ttf'";
const text = (words, size, y, colour = 'white', extra = '') =>
  `drawtext=fontfile=${FONT}:text=${quote(words)}:fontsize=${size}:fontcolor=${colour}:borderw=${Math.round(size / 9)}:bordercolor=0x16306b:x=(w-text_w)/2:y=${y}${extra}`;
/**
 * The 1.0 reel's caption over a picture: the big line in the logo's yellow,
 * edged in its blue over a navy drop, tilted a degree and landing from half as
 * large again; the small line white on the same blue. `from` and `to` are the
 * graph's labels, `under` puts the small line below, `landed` leaves out the
 * landing, and `count` is how long a number takes to count up. `sub` is a third
 * line, white like the small one, under the big one (or, with `subAt`, that far down
 * the picture, a little larger), rising in a moment after it.
 */
function caption(from, to, [small, big, size], seconds, { at, under = false, landed = false, count = 0, delay = 0, sub = '', subAt = 0 }) {
  const gap = under ? 20 : 16;
  const top = at * 1920 - (60 + gap + size) / 2;
  const bigAt = (under ? top : top + 60 + gap) + size / 2;
  const smallAt = under ? top + size + gap : top;
  const words = count ? `'%{eif\\:max(1,${big}*(1-pow(1-min(1,t/${count}),3)))\\:d}'` : quote(String(big));
  const line = (colour, border, edge, drop) => `drawtext=fontfile=${CAPTION_FONT}:text=${words}:fontsize=${size}:fontcolor=${colour}:borderw=${edge}:bordercolor=${border}:x=(w-text_w)/2:y=(h-${size})/2+${drop}+(${size}-ascent)/2`;
  const x = `(min(1,max(0,t-${delay})/0.22)-1)`;
  const grow = `(1.5-0.5*(1+2.2*pow(${x},3)+1.2*pow(${x},2)))`;
  const land = landed ? '' : `,scale=w='2*trunc(iw*${grow}/2)':h='2*trunc(ih*${grow}/2)':eval=frame`;
  const shown = delay ? `:enable='gte(t,${delay})'` : '';
  return `color=c=black@0:s=1080x360:r=${FPS}:d=${seconds.toFixed(4)},format=rgba,${line('0x0e2350', '0x0e2350', 14, 20)},${line('0xffcb05', '0x2a5ab0', 14, 0)},rotate=-PI/180:c=none${land}[${to}big];`
    + `[${from}][${to}big]overlay=x=(W-w)/2:y=${bigAt.toFixed(1)}-h/2:shortest=0:eof_action=repeat${shown},`
    + `drawtext=fontfile=${CAPTION_FONT}:text=${quote(small)}:fontsize=60:fontcolor=white:borderw=7:bordercolor=0x2a5ab0:x=(w-text_w)/2:y='${smallAt.toFixed(1)}${landed ? '' : `+28*(1-min(1,max(0,t-${delay})/0.18))`}'${shown}`
    + (sub ? `,drawtext=fontfile=${CAPTION_FONT}:text=${quote(sub)}:fontsize=${subAt ? 72 : 60}:fontcolor=white:borderw=${subAt ? 8 : 7}:bordercolor=0x2a5ab0:x=(w-text_w)/2:y='${(subAt ? subAt * 1920 - 36 : bigAt + size / 2 + 30).toFixed(1)}+28*(1-min(1,max(0,t-${delay + 0.3})/0.18))':alpha='min(1,max(0,t-${delay + 0.3})/0.18)'` : '')
    + `[${to}]`;
}
/** A short white flash as a picture opens. */
const flash = (length = 0.14) => `fade=t=in:st=0:d=${length}:color=white`;
/** A gentler one: the picture lit up by so much and settling. */
const glow = (length = 0.12, peak = 0.22) => `eq=brightness='${peak}*max(0,1-t/${length})':eval=frame`;

function ffmpeg(parameters) {
  return new Promise((done, fail) => {
    const child = spawn(FFMPEG, ['-y', '-hide_banner', '-loglevel', 'error', '-threads', '4', ...parameters], { stdio: ['ignore', 'inherit', 'inherit'], windowsHide: true });
    child.on('error', fail);
    child.on('close', (code) => (code === 0 ? done(undefined) : fail(new Error(`ffmpeg ended with ${code}`))));
  });
}
/** How long a video runs, as ffmpeg reads it. */
function duration(file) {
  return new Promise((done) => {
    const child = spawn(FFMPEG, ['-hide_banner', '-i', file], { stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true });
    let said = '';
    child.stderr.on('data', (chunk) => { said += chunk; });
    child.on('close', () => {
      const [, h, m, s] = said.match(/Duration: (\d+):(\d+):([\d.]+)/) ?? [0, 0, 0, 0];
      done(Number(h) * 3600 + Number(m) * 60 + Number(s));
    });
  });
}
const encode = (file, seconds) => ['-t', seconds.toFixed(4), '-r', String(FPS), '-an', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '15', '-pix_fmt', 'yuv420p', file];
/** Run jobs a few at a time. */
async function inTurns(jobs, wide = 3) {
  const left = [...jobs];
  await Promise.all(Array.from({ length: wide }, async () => { while (left.length) await left.shift()(); }));
}
const readJson = (file) => JSON.parse(readFileSync(file, 'utf8'));
const listing = (folder) => (existsSync(join(CLIPS, folder)) ? readdirSync(join(CLIPS, folder)).sort() : []);
const found = (folder, stem) => listing(folder).filter((file) => new RegExp(`^${stem}\\.(mp4|mov|mkv|webm|png|jpe?g|webp)$`, 'i').test(file)).map((file) => join(CLIPS, folder, file));
const isStill = (file) => /\.(png|jpe?g|webp)$/i.test(file);
/** What a take heard, beside it. */
const logOf = (file) => (existsSync(file.replace(/\.mp4$/, '.sfx.json')) ? readJson(file.replace(/\.mp4$/, '.sfx.json')) : { sounds: [], moves: [], turns: [] });

/**
 * A battle cut in two and stood up: the foe's half (the right) over the
 * companion's (the left), each from `SPLIT_TOP` of the way down, under the
 * nameplates the film leaves out, to just past the ground they stand on.
 */
const SPLIT_TOP = 100 / 1080;
const halves = (width, half, label, key = 0) => `split[u${key}][d${key}];[u${key}]crop=iw/2:iw*4/9:iw/2:ih*${SPLIT_TOP.toFixed(4)},${cover(width, half)}[a${key}];[d${key}]crop=iw/2:iw*4/9:0:ih*${SPLIT_TOP.toFixed(4)},${cover(width, half)}[b${key}];[a${key}][b${key}]vstack,setsar=1[${label}]`;
/** Fill a frame with a picture, cutting off what does not fit. */
const cover = (width, height) => `scale=${width}:${height}:force_original_aspect_ratio=increase:flags=neighbor,crop=${width}:${height}`;

// ------------------------------------------------------------------ sounds

/**
 * Every sound the reel could have, at its second of the reel. Fewer are
 * kept (`choose`): never more than two at once, and those of the more
 * important pictures first.
 */
const heard = [];
/**
 * Lay a take's sounds in: `place` turns a second of the take into one of the
 * reel's, or null where that part of the take is not shown.
 */
function hear(sounds, place, { priority = 5, gain = 1, gap = 0.06 } = {}) {
  for (const sound of sounds) {
    const at = place(sound.at);
    if (at === null || at < 0 || !sound.id) continue;
    const name = String(sound.args?.[0] ?? sound.kind);
    heard.push({ at, id: sound.id, seconds: sound.seconds, priority, gain, gap, kind: sound.kind, family: name.replace(/\d+$/, '') });
  }
}
/**
 * A Pokémon's cry, for when it uses a move: as a take heard it, or else from
 * the game's own cry file, brought down to the level the game plays it at.
 */
const GAME = resolve(option('--game', ROOT));
const CRY_DB = -10.8;
const cries = {};
async function cryOf(species) {
  if (cries[species]) return cries[species];
  const id = `cry-${species}`;
  const file = join(CLIPS, 'sfx', `${id}.wav`);
  if (!existsSync(file)) {
    await ffmpeg(['-i', join(GAME, 'assets', 'cries', `${species}.ogg`), '-af', `volume=${CRY_DB}dB`, '-ar', '48000', '-ac', '2', '-c:a', 'pcm_s16le', '-map_metadata', '-1', '-fflags', '+bitexact', file]);
  }
  const bytes = readFileSync(file);
  cries[species] = { id, seconds: (bytes.length - 44) / 4 / 48000 };
  return cries[species];
}
/** A cry just before a move: `at` is where the move starts in the reel. */
async function cryAt(species, at) {
  if (at === null || at === undefined) return;
  hear([{ at: Math.max(0, at - 0.12), kind: 'cry', args: [species], ...(await cryOf(species)) }], (t) => t, { priority: 1 });
}
/** Who uses the moves in each signature take, as `update-film.mjs` has them. */
const SIG_SPECIES = { '01': 384, '02': 6, '03': 94, '04': 448, '05': 376, '06': 282, '07': 485, '08': 381 };
/** The blips the game makes, found in whatever take heard them: for presses it was silent about. */
const blips = {};
function knowBlips(log) { for (const sound of log.sounds) if (sound.kind === 'blip' && sound.id) blips[sound.args[0]] ??= { id: sound.id, seconds: sound.seconds }; }
/**
 * How much of a sound is hiss: its left channel's zero crossings a second.
 * The game's hissing and crackling effects run to thousands; a thump or a
 * tone to hundreds.
 */
const hisses = new Map();
function hiss(id) {
  if (!hisses.has(id)) {
    const samples = wave(id);
    let crossings = 0;
    for (let i = 2; i < samples.length; i += 2) if ((samples[i] >= 0) !== (samples[i - 2] >= 0)) crossings++;
    hisses.set(id, crossings / (samples.length / 2 / 48000));
  }
  return hisses.get(id);
}
const HISSY = 3500;
/** A sound of the same family is not heard again so soon, nor one hiss on another's heels: so what is heard keeps changing. */
const AGAIN_S = Number(option('--again-s', '2.5'));
const HISS_GAP_S = Number(option('--hiss-gap-s', '1.2'));
function choose() {
  const kept = [];
  const order = [...heard].sort((a, b) => a.priority - b.priority || a.at - b.at);
  for (const sound of order) {
    const end = sound.at + Math.min(1, sound.seconds);
    const over = kept.filter((other) => other.at < end && other.at + Math.min(1, other.seconds) > sound.at);
    if (over.length >= 2) continue;
    if (kept.some((other) => Math.abs(other.at - sound.at) < Math.max(sound.gap, other.gap))) continue;
    // The first, biggest pictures are heard as they are; the rest are thinned for variety.
    if (sound.priority > 1) {
      if (kept.some((other) => other.family === sound.family && Math.abs(other.at - sound.at) < AGAIN_S)) continue;
      if (hiss(sound.id) > HISSY && kept.some((other) => hiss(other.id) > HISSY && Math.abs(other.at - sound.at) < HISS_GAP_S)) continue;
    }
    kept.push(sound);
  }
  return kept.sort((a, b) => a.at - b.at);
}
const waves = new Map();
function wave(id) {
  if (!waves.has(id)) {
    const bytes = readFileSync(join(CLIPS, 'sfx', `${id}.wav`));
    const samples = new Float32Array((bytes.length - 44) / 2);
    for (let i = 0; i < samples.length; i++) samples[i] = bytes.readInt16LE(44 + i * 2) / 32768;
    waves.set(id, samples);
  }
  return waves.get(id);
}
/** The kept sounds, mixed into one stereo WAV as long as the reel. */
async function mixSounds(file, seconds) {
  const rate = 48000;
  const mix = new Float32Array(Math.ceil(seconds * rate) * 2);
  const kept = choose();
  await writeFile(join(WORK, 'sounds.json'), JSON.stringify(kept.map(({ at, family, id, priority }) => ({ at: +at.toFixed(2), family, id, priority, hiss: Math.round(hiss(id)) })), null, 1));
  for (const sound of kept) {
    const samples = wave(sound.id);
    const start = Math.round(sound.at * rate) * 2;
    const gain = sound.gain * (hiss(sound.id) > HISSY ? 0.7 : 1);
    for (let i = 0; i < samples.length && start + i < mix.length; i++) mix[start + i] += samples[i] * gain;
  }
  const bytes = Buffer.alloc(44 + mix.length * 2);
  bytes.write('RIFF', 0); bytes.writeUInt32LE(36 + mix.length * 2, 4); bytes.write('WAVE', 8); bytes.write('fmt ', 12);
  bytes.writeUInt32LE(16, 16); bytes.writeUInt16LE(1, 20); bytes.writeUInt16LE(2, 22); bytes.writeUInt32LE(rate, 24);
  bytes.writeUInt32LE(rate * 4, 28); bytes.writeUInt16LE(4, 32); bytes.writeUInt16LE(16, 34); bytes.write('data', 36); bytes.writeUInt32LE(mix.length * 2, 40);
  // Gently held under full scale where sounds pile up.
  for (let i = 0; i < mix.length; i++) bytes.writeInt16LE(Math.round(Math.tanh(mix[i]) * 32767), 44 + i * 2);
  await writeFile(file, bytes);
  return kept.length;
}

// ------------------------------------------------------------------ the grid

/**
 * The companion's side of a battle, wide enough that the biggest of them is
 * not cut off: down to the ground it stands on, stood in the cell's middle
 * over itself blurred.
 */
const OWN = option('--own-crop', '700:900:165:0');
const [OWN_W, OWN_H] = OWN.split(':').map(Number);
const own = (width, height, key) => `crop=${OWN},split[${key}f][${key}b];[${key}b]${cover(width, height)},boxblur=24:2,eq=brightness=-0.12[${key}g];`
  + `[${key}f]scale=${width}:${2 * Math.round((width * OWN_H) / OWN_W / 2)}:flags=neighbor[${key}s];[${key}g][${key}s]overlay=0:(H-h)/2,setsar=1`;
/** A take's own side, small and grey, a frame at a time: to see what moves there. */
function grey(take) {
  return new Promise((done, fail) => {
    const child = spawn(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-i', take, '-vf', `fps=${FPS},crop=${OWN},scale=35:45:flags=area,format=gray`, '-f', 'rawvideo', '-'], { stdio: ['ignore', 'pipe', 'inherit'], windowsHide: true });
    const chunks = [];
    child.stdout.on('data', (chunk) => chunks.push(chunk));
    child.on('error', fail);
    child.on('close', () => done(Buffer.concat(chunks)));
  });
}
/**
 * Where each of the companion's moves can be seen on its own side: from the
 * first frame that differs from the one before the move to the last. A move
 * whose picture is all on the foe's side is not there at all.
 */
async function seen(take, moves, length) {
  const frames = await grey(take);
  const size = 35 * 45;
  const count = Math.floor(frames.length / size);
  const frame = (at) => frames.subarray(Math.min(count - 1, Math.max(0, Math.round(at * FPS))) * size).subarray(0, size);
  // The companion standing about between moves, in every pose it takes.
  const idle = [];
  const gaps = moves.map((entry, i) => [(entry.end ?? length) + 0.5, (moves[i + 1]?.start ?? length) - 0.05]);
  for (const [from, to] of gaps) for (let at = from; at < to; at += 2 / FPS) idle.push(frame(at));
  const off = (a, b, most) => { let n = 0; for (let i = 0; i < size; i++) if (Math.abs(a[i] - b[i]) > 40 && ++n > most) return true; return false; };
  const most = size * 0.04;
  const differs = (picture) => idle.every((still) => off(picture, still, most));
  if (idle.length < 10) return [];
  const spans = [];
  for (const entry of moves) {
    const until = Math.min(length, (entry.end ?? length) + 0.3);
    let first = null;
    let last = null;
    for (let at = Math.max(0, entry.start); at < until; at += 1 / FPS) {
      if (!differs(frame(at))) continue;
      first ??= at;
      last = at;
    }
    if (first !== null && last - first > 0.3) spans.push([Math.max(0, spans.at(-1)?.[1] ?? 0, first - 0.1), Math.min(length, last + 0.25)]);
  }
  return spans;
}
/**
 * One take's moves back to back: each where it can be seen, the wait before
 * and after it left out, so the next comes straight on. Its sounds come along.
 */
/**
 * The opening take's pieces: its start through the Mega Evolution, the wait
 * after it cut to a moment, the move; then the move again and again.
 */
const LEAD_REVEAL = Number(option('--lead-reveal', '1.0'));
const LEAD_CUT = Number(option('--lead-cut', '1.45'));
function leadParts(mine, length) {
  const move = mine[0];
  const span = [Math.max(0, move.start - 0.1), Math.min(length, (move.end ?? length) + 0.25)];
  return [[0, Math.min(LEAD_CUT, move.start - 0.25)], [move.start - 0.25, span[1]], span, span, span];
}
/** The opening take's second for a second of the reel, through the cut. */
function leadTime(parts) {
  return (t) => {
    let local = 0;
    for (const [a, b] of parts) {
      if (t < local + b - a) return a + t - local;
      local += b - a;
    }
    return parts.at(-1)[1];
  };
}
/**
 * The opening, through the camera: close on Dragonite as it Mega Evolves,
 * out to its whole side with a flash as the new form shows, and a shake and a
 * push in as its move goes off; back out as the grid comes.
 */
async function leadShot(seconds) {
  const take = join(CLIPS, LEAD);
  const log = logOf(take);
  const mine = log.moves.filter((entry) => entry.side === 'player');
  const parts = leadParts(mine, await duration(take));
  // Where the move goes off in the reel: the first piece, then the quarter second before the move in the second.
  const beam = parts[0][1] - parts[0][0] + 0.25;
  // Mega Dragonite takes x 205-980 of the take, wings to tail: the camera is
  // close only on the old form and the ball it shrinks to, and out to all of
  // the new form, with room to spare, before the new form bursts out of it.
  const SIDE = { cx: 592, cy: 517, w: 920 };
  const PUSHED = { cx: 606, cy: 517, w: 870 };
  const out = (p) => 1 - (1 - p) ** 3;
  const base = track([
    { t: 0, cx: 480, cy: 500, w: 720 },
    { t: 0.4, cx: 470, cy: 560, w: 600 },
    { t: 0.64, ...SIDE, curve: out },
    { t: beam, ...SIDE },
    { t: beam + 0.5, ...PUSHED, curve: out },
    { t: seconds - 0.35, ...PUSHED },
    { t: seconds, ...SIDE },
  ]);
  const view = (t) => {
    const at = base(t);
    const shake = Math.max(0, 1 - (t - beam) / 0.5) * (t >= beam ? 1 : 0);
    return { cx: at.cx + shake * 14 * Math.sin(t * 95), cy: at.cy + shake * 10 * Math.cos(t * 83), w: at.w };
  };
  const shot = join(WORK, 'lead-shot.mp4');
  await shoot({ ffmpeg: FFMPEG, input: take, output: shot, seconds, time: leadTime(parts), view, around: 'blur', border: null });
  const file = join(WORK, 'lead.mp4');
  const flashAt = LEAD_REVEAL;
  await ffmpeg(['-i', shot, '-filter_complex',
    `[0:v]eq=brightness='0.55*max(0,1-abs(t-${flashAt})/0.14)+0.35*max(0,1-abs(t-${beam.toFixed(3)})/0.1)':eval=frame,fade=t=in:st=0:d=0.25[lit];`
    + `${caption('lit', 'said', WORDS.hook, seconds, { at: TOP_AT, delay: flashAt })};[said]setsar=1[v]`,
    '-map', '[v]', ...encode(file, seconds)]);
  // Its cry as it lets the move go.
  const cry = log.sounds.find((sound) => sound.kind === 'cry');
  if (cry) hear([{ ...cry, at: beam - 0.12 }], (t) => t, { priority: 1 });
  return file;
}
async function loopOf(index, width, height) {
  const name = String(index + 1).padStart(2, '0');
  const lead = index === 0 && LEAD;
  const take = lead ? join(CLIPS, LEAD) : found('moves', `${name}a`)[0];
  if (!take) return null;
  const log = logOf(take);
  knowBlips(log);
  const length = await duration(take);
  const mine = log.moves.filter((entry) => entry.side === 'player');
  // The opening take: played from its start (the Mega Evolution) through its move, then the move again and again.
  const parts = lead ? leadParts(mine, length) : await seen(take, mine, length);
  if (lead) {
    const ring = logOf(found('mega', 'pair')[0]).sounds.find((sound) => sound.args?.[0] === 'mega-common');
    if (ring) log.sounds = [{ ...ring, at: 0.02 }, ...log.sounds];
  }
  if (!parts.length) parts.push(...mine.map((entry) => [Math.max(0, entry.start - 0.1), Math.min(length, (entry.end ?? length) + 0.3)]));
  if (!parts.length) parts.push([0, length]);
  const file = join(WORK, `loop-${name}-${width}.mp4`);
  const graph = `[0:v]fps=${FPS},${own(width, height, 'o')},split=${parts.length}${parts.map((_, i) => `[s${i}]`).join('')};`
    + parts.map(([from, to], i) => `[s${i}]trim=start=${from.toFixed(4)}:end=${to.toFixed(4)},setpts=PTS-STARTPTS[p${i}]`).join(';')
    + `;${parts.map((_, i) => `[p${i}]`).join('')}concat=n=${parts.length}:v=1[v]`;
  console.log(`moves ${name}: ${parts.map(([from, to]) => `${from.toFixed(2)}-${to.toFixed(2)}`).join(' ')}`);
  const total = parts.reduce((sum, [from, to]) => sum + to - from, 0);
  await ffmpeg(['-i', take, '-filter_complex', graph, '-map', '[v]', ...encode(file, total)]);
  const starts = [];
  const sounds = [];
  let at = 0;
  for (const [from, to] of parts) {
    starts.push(at);
    for (const sound of log.sounds) if (sound.at >= from && sound.at < to) sounds.push({ ...sound, at: at + sound.at - from });
    at += to - from;
  }
  return { file, length: total, starts, sounds };
}

/** One cell of the grid: its take's moves looped from a move of its own, so no two keep time. */
async function cell(index, since) {
  const name = String(index + 1).padStart(2, '0');
  const width = index === 0 ? 1080 : 540;
  const height = (width * 16) / 9;
  const file = join(WORK, `cell-${name}.mp4`);
  const seconds = GRID_S - since + 0.2;
  const loop = await loopOf(index, width, height);
  if (!loop) {
    await ffmpeg(['-f', 'lavfi', '-i', `color=0x27406f:s=${width}x${height}:r=${FPS}`, '-vf', `${text(name, 120, '(h-text_h)/2')},setsar=1`, ...encode(file, seconds)]);
    return file;
  }
  const offset = index === 0 && LEAD ? 0 : (loop.starts[index % loop.starts.length] + ((index * 0.29) % 0.5)) % loop.length;
  await ffmpeg(['-stream_loop', '-1', '-ss', offset.toFixed(4), '-i', loop.file, ...encode(file, seconds)]);
  // The big ones first, so what is heard is what is looked at.
  const priority = index === 0 ? 1 : index < 4 ? 2 : index < 9 ? 3 : 4;
  for (let round = 0; round * loop.length < seconds + loop.length; round++) {
    hear(loop.sounds, (at) => {
      const reel = since + at - offset + round * loop.length;
      return reel >= since && reel < GRID_S ? HOOK_S + reel : null;
    }, { priority, gap: 0.2, gain: 0.9 });
  }
  return file;
}

/** 1, 4, 9 ... 36: every cell keeps playing as the ones beside it come in. */
async function grid() {
  const starts = LEVELS.map((_, i) => LEVELS.slice(0, i).reduce((sum, level) => sum + level.bars * BAR_A, 0));
  const since = Array.from({ length: CELLS }, (_, i) => starts[LEVELS.findIndex(({ n }) => i < n * n)]);
  const cells = [];
  await inTurns(since.map((at, i) => async () => { cells[i] = await cell(i, at); }), 4);
  const parts = LEVELS.map((level, i) => ({ ...level, at: starts[i], seconds: level.bars * BAR_A, file: join(WORK, `grid-${level.n}.mp4`) }));
  await inTurns(parts.map(({ n, at, seconds, file }) => async () => {
    const count = n * n;
    const [w, h] = [1080 / n, 1920 / n];
    const inputs = n === 1 && LEAD ? ['-i', await leadShot(seconds)] : cells.slice(0, count).flatMap((clip, i) => ['-ss', (at - since[i]).toFixed(4), '-i', clip]);
    const scaled = Array.from({ length: count }, (_, i) => `[${i}:v]scale=${w}:${h}:flags=area,drawbox=x=0:y=0:w=iw:h=ih:color=0x11151f:t=${n > 1 ? 2 : 0 || 1}[c${i}]`).join(';');
    const layout = Array.from({ length: count }, (_, i) => `${(i % n) * w}_${Math.floor(i / n) * h}`).join('|');
    const joined = count === 1 ? '[c0]null[g]' : `${Array.from({ length: count }, (_, i) => `[c${i}]`).join('')}xstack=inputs=${count}:layout=${layout}[g]`;
    // The words come in with the second size, counting up through it, and stay without landing again.
    const over = n === 1 ? (LEAD ? '[g]setsar=1[v]' : `[g]${HOOK_TAKE ? `fade=t=in:st=0:d=0.45:color=${HOOK_COLOUR},` : ''}setsar=1[v]`) : `${caption('g', 'said', WORDS.moves, seconds, { at: BATTLE_AT, under: true, landed: n > 2, count: n === 2 ? seconds : 0 })};[said]setsar=1[v]`;
    await ffmpeg([...inputs, '-filter_complex', `${scaled};${joined};${over}`, '-map', '[v]', ...encode(file, seconds)]);
  }), 2);
  return parts.map((part) => part.file);
}

// ------------------------------------------------------------------ the friend room

/** A take of the friend room, its cues by label. */
function roomTake(name) {
  const file = join(CLIPS, 'multi', `${name}.mp4`);
  const cues = readJson(file.replace(/\.mp4$/, '.cues.json'));
  const log = logOf(file);
  knowBlips(log);
  const cue = (label, nth = 0) => {
    const found = cues.filter((entry) => entry.label === label)[nth];
    if (!found) throw new Error(`${name}: no cue ${label}`);
    return found;
  };
  const all = (label) => cues.filter((entry) => entry.label === label);
  return { file, cue, all, log };
}
/**
 * A take played in pieces from `from`: each of `cuts`, `[a, b, rate]` in the
 * take's seconds, at its rate, the rest as it is. `time` gives the take's
 * second (from `from`) for the shot's; `place` the shot's for the take's.
 */
function pieced(from, cuts) {
  const pieces = [];
  let cursor = from;
  for (const [a, b, rate] of cuts) {
    pieces.push([cursor, a, 1], [a, b, rate]);
    cursor = b;
  }
  pieces.push([cursor, cursor + 60, 1]);
  const time = (t) => {
    let local = 0;
    for (const [a, b, rate] of pieces) {
      const span = (b - a) / rate;
      if (t < local + span) return a + (t - local) * rate - from;
      local += span;
    }
    return pieces.at(-1)[1] - from;
  };
  const place = (second) => {
    let local = 0;
    for (const [a, b, rate] of pieces) {
      if (second >= a && second < b) return local + (second - a) / rate;
      local += (b - a) / rate;
    }
    return null;
  };
  return { time, place };
}
const middle = (box, w, dx = 0, dy = 0) => ({ cx: box.x + box.w / 2 + dx, cy: box.y + box.h / 2 + dy, w });
/** How long the camera takes to go in or out: quick, as an editor's zoom is. */
const PUNCH_S = 0.26;
const snap = (p) => (p < 0.5 ? 4 * p ** 3 : 1 - (-2 * p + 2) ** 3 / 2);
/** Keys for a quick move from one view to another starting at `at`, held either side. */
const punch = (at, from, to) => [{ t: at, ...from }, { t: at + PUNCH_S, ...to, curve: snap }];
const WIDE = { cx: 960, cy: 540, w: 1920 };
/** The chat and my side of the trade: where the room shots settle between moves. */
const CHAT_VIEW = { cx: 520, cy: 540, w: 1040 };
/** How long the room's word on who won is up before the multiplayer part fades. */
// How long the room's "You won the battle." stays before the end; 0 (the default) ends the
// battle on the winner's last hop instead, just before the room comes back.
const RESULT_S = Number(option('--result-s', '0'));
// The multiplayer part's fade to black, and the Mega Evolutions' fade in from it.
const MULTI_FADE = Number(option('--multi-fade', '0.4'));
// Black for this long as the second song starts, before the Mega Evolutions fade in.
const MEGA_BLACK = Number(option('--mega-black', '0.6'));
const MEGA_FADE = Number(option('--mega-fade', '2'));
/**
 * A pointer from press to press: it comes in, glides to each a little before
 * it is pressed, ripples, and goes. `presses` are `[second, x, y]` of the take.
 */
function pointerFor(presses, { from = [760, 820], comeAt = presses[0][0] - 0.8, goAt = presses.at(-1)[0] + 0.5 } = {}) {
  const keys = [{ t: comeAt, x: from[0], y: from[1] }];
  for (const [at, x, y] of presses) {
    const last = keys.at(-1);
    keys.push({ t: Math.max(last.t + 0.05, at - Math.min(0.55, Math.max(0.25, (at - last.t) * 0.6))), x: last.x, y: last.y });
    keys.push({ t: at - 0.06, x, y });
  }
  const place = track(keys);
  return (t) => {
    const pressed = presses.find(([at]) => t >= at && t < at + 0.35);
    const shown = Math.min(1, Math.max(0, (t - comeAt) / 0.15)) * Math.min(1, Math.max(0, (goAt + 0.2 - t) / 0.2));
    const at = place(t);
    return { x: at.x, y: at.y, press: pressed ? (t - pressed[0]) / 0.35 : -1, shown };
  };
}

/**
 * The room from my window: the Friends panel opened from the field and the
 * room joined, a hi; the trade, asking for Gengar and confirming; the battle,
 * the moves picked by hand. The camera goes in to what matters each moment.
 */
async function multi() {
  const join_ = roomTake('join');
  const trade = roomTake('trade');
  const battle = roomTake('battle');
  const shots = [];

  // Joining: the field, the panel, the code and Join, the room, a hi.
  {
    const [friends, panel, joinAt, room, send, line] = ['friends', 'panel', 'join', 'room', 'send', 'line'].map((label) => join_.cue(label));
    const panelView = middle(panel.value, panel.value.w * 1.08);
    const joinView = middle(joinAt.value, 640);
    void room;
    const centre = (box) => [box.x + box.w / 2, box.y + box.h / 2];
    if (JOIN_SHORT) {
      // From the Join button about to be pressed: into the room, a hi, and in on it.
      const from = joinAt.at - 0.7;
      // Held to the panel's left edge, so its words start whole in the picture.
      const joinView = { ...middle(joinAt.value, 640), cx: panel.value.x + 320 };
      const seconds = line.at + 1.0 - from;
      // Out once as the room opens, then in close on the hi as it comes up.
      const roomView = { cx: 780, cy: 540, w: 1560 };
      const hiView = { cx: 290, cy: line.value.y + line.value.h / 2, w: 580 };
      const view = track([
        { t: 0, ...joinView },
        { t: joinAt.at - from + 0.1, ...joinView },
        { t: joinAt.at - from + 0.7, ...roomView, curve: (p) => 1 - (1 - p) ** 3 },
        ...punch(line.at - from - 0.02, roomView, hiView),
      ]);
      const pointer = pointerFor([[joinAt.at - from, ...centre(joinAt.value)], [send.at - from, ...centre(send.value)]], { comeAt: 0, from: [1500, 760] });
      shots.push({ take: join_, from, seconds, view, pointer, presses: [[joinAt.at - from, 'confirm'], [send.at - from, 'select']] });
    }
  }
  if (!JOIN_SHORT) {
    const [friends, panel, joinAt, , send, line] = ['friends', 'panel', 'join', 'room', 'send', 'line'].map((label) => join_.cue(label));
    const seconds = line.at + 1.15;
    const panelView = middle(panel.value, panel.value.w * 1.08);
    const joinView = middle(joinAt.value, 640);
    const view = track([
      { t: 0, ...WIDE },
      ...punch(panel.at - 0.05, WIDE, panelView),
      ...punch(joinAt.at - 0.45, panelView, joinView),
      ...punch(joinAt.at + 0.2, joinView, WIDE),
      ...punch(line.at + 0.05, WIDE, { cx: 520, cy: line.value.y + line.value.h / 2 - 60, w: 1000 }),
    ]);
    const centre = (box) => [box.x + box.w / 2, box.y + box.h / 2];
    const pointer = pointerFor([[friends.at, ...centre(friends.value)], [joinAt.at, ...centre(joinAt.value)], [send.at, ...centre(send.value)]], { comeAt: 0.35 });
    void friends;
    shots.push({ take: join_, from: 0, seconds, view, pointer, presses: [[friends.at, 'select'], [joinAt.at, 'confirm'], [send.at, 'select']] });
  }
  if (!SHOTS.includes('join')) shots.length = 0;
  // The trade: my Gengarite up; "I want Gengar!"; their Gengar up and confirmed; my Confirm, and in through it.
  if (SHOTS.includes('trade')) {
    const [send, line, theirs, confirm, press] = ['send', 'line', 'theirs', 'confirm', 'press'].map((label) => trade.cue(label));
    const from = 0.3;
    // The wait for the friend's offer, once my line is in, gone by four times over.
    const { time, place } = pieced(from, [[line.at + 0.55, theirs.at - 0.35, 4]]);
    const at = (label) => place(label.at);
    // The press and its ripple seen through, then the fade into the battle.
    const seconds = at(press) + 0.4 + 0.6;
    // Each panel whole in its turn: mine with the chat, the friend's, then my buttons with both offers' edges.
    const friendView = { cx: 1424, cy: 540, w: 1010 };
    const buttonsView = { cx: 550, cy: 540, w: 1100 };
    const view = track([
      { t: 0, ...CHAT_VIEW },
      { t: at(theirs) - 0.3, ...CHAT_VIEW },
      { t: at(theirs) + 0.35, ...friendView },
      { t: at(confirm) - 0.1, ...friendView },
      { t: at(confirm) + 0.45, ...buttonsView },
      { t: seconds, cx: 540, cy: 555, w: 1080 },
    ]);
    const centre = (box) => [box.x + box.w / 2, box.y + box.h / 2];
    // The pointer only for the press: in from below as the view comes to the buttons.
    const pointer = pointerFor([[at(press), ...centre(press.value)]], { comeAt: at(confirm) + 0.35, from: [1060, 1010] });
    shots.push({ take: trade, from, seconds, view, pointer, time, place, presses: [[at(send), 'select'], [at(press), 'confirm']], into: { d: 0.3, type: 'fade' } });
  }
  // The battle: in from white, the whole of it, my move picked and played to the
  // end; then the room, and in on its word that I won.
  {
    const into = { d: 0.6, type: 'fadewhite' };
    const seconds = MULTI_S - shots.reduce((sum, shot) => sum + shot.seconds - (shot.into?.d ?? 0), 0) + into.d;
    const menus = battle.all('menu');
    const picks = battle.all('pick');
    const [result] = battle.all('result');
    const mine = battle.log.moves.filter((entry) => entry.side === 'player');
    // The take as pieces, each played at its own speed: the move menu, while it waits for my pick,
    // at `--menu-speed`; with `--skip-foe`, from just after my pick straight on to my move.
    const cuts = [];
    for (const [i, menu] of menus.entries()) {
      const pick = picks[i];
      cuts.push([menu.at + 0.1, pick.at - 0.15, MENU_SPEED]);
      const move = mine.find((entry) => entry.start > pick.at);
      if (SKIP_FOE && move && move.start - 0.25 > pick.at + 0.32) cuts.push([pick.at + 0.32, move.start - 0.25, Infinity]);
    }
    const saved = cuts.reduce((sum, [a, b, rate]) => sum + (b - a) * (1 - 1 / rate), 0);
    // Ended as the winner's hops are over, a breath before the room comes back; or, with
    // `--result-s`, that long into the room's word that I won.
    const ending = result ? result.at + (RESULT_S > 0 ? RESULT_S : -0.05) : seconds + 0.3 + saved;
    const from = Math.max(0, Math.min(menus[0]?.at ?? 1e9, ending - seconds - saved));
    const pieces = [];
    let cursor = from;
    for (const [a, b, rate] of cuts) {
      pieces.push([cursor, a, 1]);
      if (rate !== Infinity) pieces.push([a, b, rate]);
      cursor = b;
    }
    pieces.push([cursor, cursor + 60, 1]);
    const time = (t) => {
      let local = 0;
      for (const [a, b, rate] of pieces) {
        const span = (b - a) / rate;
        if (t < local + span) return a + (t - local) * rate - from;
        local += span;
      }
      return pieces.at(-1)[1] - from;
    };
    const place = (s) => {
      let local = 0;
      for (const [a, b, rate] of pieces) {
        if (s >= a && s < b) return local + (s - a) / rate;
        local += (b - a) / rate;
      }
      return null;
    };
    const keys = [{ t: 0, cx: 960, cy: 540, w: 1560 }, { t: 1.4, ...WIDE }];
    if (result && RESULT_S > 0) {
      const at = place(result.at);
      keys.push({ t: at + 0.05, ...WIDE }, { t: at + 0.4, ...middle(result.value, 680, -3, -30), curve: (p) => 1 - (1 - p) ** 3 });
    }
    const presses = [];
    for (const pick of picks) {
      const at = place(pick.at);
      if (at !== null && at < seconds) presses.push([at, 'select']);
    }
    // Each move shown with its user's cry: mine is Gengar, the friend's Charizard.
    const crying = battle.log.moves.filter((entry) => !SKIP_FOE || entry.side === 'player').map((entry) => [place(entry.start), entry.side === 'player' ? 94 : 6]).filter(([at]) => at !== null && at < seconds);
    console.log(`battle: ${from.toFixed(2)}s to ${(from + time(seconds)).toFixed(2)}s of the take (meant to end at ${ending.toFixed(2)})`);
    shots.push({ take: battle, from, seconds, view: track(keys), pointer: null, presses, time, place, crying, into });
  }

  // Each shot through the camera; one into the next over a fifth of a second.
  const files = shots.map((_, i) => join(WORK, `room-${i + 1}.mp4`));
  await inTurns(shots.map((shot, i) => () => shoot({
    ffmpeg: FFMPEG, input: shot.take.file, output: files[i], seconds: shot.seconds, from: shot.from, view: shot.view, pointer: shot.pointer, time: shot.time,
  })), 3);
  let at = HOOK_S + GRID_S;
  for (const [i, shot] of shots.entries()) {
    if (i > 0) at -= shot.into?.d ?? 0.2;
    const start = at;
    const place = shot.place ?? ((t) => t - shot.from);
    hear(shot.take.log.sounds, (t) => {
      const local = t >= shot.from ? place(t) : null;
      return local !== null && local < shot.seconds ? start + local : null;
    }, { priority: 2 });
    for (const [t, kind] of shot.presses) if (blips[kind]) hear([{ at: t, ...blips[kind] }], (s) => start + s, { priority: 1 });
    for (const [t, species] of shot.crying ?? []) await cryAt(species, start + t);
    at += shot.seconds;
  }
  const file = join(WORK, 'multi.mp4');
  let joined = '[0:v]null[x0]';
  let offset = 0;
  for (let i = 1; i < shots.length; i++) {
    const { d, type } = shots[i].into ?? { d: 0.2, type: 'fade' };
    offset += shots[i - 1].seconds - d;
    joined += `;[x${i - 1}][${i}:v]xfade=transition=${type}:duration=${d}:offset=${offset.toFixed(4)}[x${i}]`;
  }
  await ffmpeg([...files.flatMap((clip) => ['-i', clip]), '-filter_complex',
    `${joined};${caption(`x${shots.length - 1}`, 'said', WORDS.multi, MULTI_S, { at: MULTI_AT, sub: WORDS.multiSub })};[said]fade=t=out:st=${(MULTI_S - MULTI_FADE).toFixed(3)}:d=${MULTI_FADE},setsar=1[v]`,
    '-map', '[v]', ...encode(file, MULTI_S)]);
  return [file];
}

// ------------------------------------------------------------------ the Mega Evolutions

/** The Mega forms' own moves, after the run, which of them by `--signature`: each to just after it lands. */
const SIGNATURE = option('--signature', '03,04,02,08,01').split(',').map((n) => n.padStart(2, '0'));
const TIGHT = option('--signature-tight', '03,04').split(',').map((n) => n.padStart(2, '0'));
function signatureCuts() {
  const cuts = SIGNATURE.map((name) => {
    const clip = found('signature', name)[0];
    const log = clip ? logOf(clip) : { moves: [], sounds: [] };
    const first = log.moves.find((entry) => entry.side === 'player');
    const end = first?.end ?? 2.4;
    // Those in `--signature-tight` go on as their move lands; the rest let it settle a moment.
    const beats = TIGHT.includes(name) ? Math.round((end + 0.05) / BEAT_B) : Math.ceil((end + 0.35) / BEAT_B);
    return { name, clip, log, seconds: Math.max(4, beats) * BEAT_B };
  });
  // The last one held to the end of its bar, for the logo to come in on the next.
  const total = cuts.reduce((sum, cut) => sum + cut.seconds, 0);
  const startAt = MEGA_AT + INTRO_S + ROLL_S;
  const end = Math.ceil((startAt + total - MEGA_AT - 1e-6) / BAR_B) * BAR_B + MEGA_AT;
  cuts.at(-1).seconds += end - (startAt + total);
  return cuts;
}
const SIG = signatureCuts();
const SIG_AT = MEGA_AT + INTRO_S + ROLL_S;
const LOGO_AT = SIG_AT + SIG.reduce((sum, cut) => sum + cut.seconds, 0);
const TOTAL = LOGO_AT + LOGO_S;

/**
 * The face-off, out of black: the camera from Charizard's feet up to Mewtwo,
 * close on it as it Mega Evolves, then back to where the battle cut in two
 * has it, and the battle so cut as Charizard does; then the run of forms and
 * the forms' own moves.
 */
async function mega() {
  const pairFile = found('mega', 'pair')[0];
  const log = logOf(pairFile);
  knowBlips(log);
  const still = 0.3;
  const mewtwo = { cx: 1420, cy: 462, w: 520 };
  // Mewtwo's Mega Evolution is over by then; Charizard's comes after.
  const close = 2.65;
  const back = 3.2;
  const fade = 0.25;
  const camSeconds = PAN_S + (back - still) + fade;
  const camFile = join(WORK, 'mega-close.mp4');
  const splitFile = join(WORK, 'mega-split.mp4');
  const splitSeconds = INTRO_S - (PAN_S + (back - still));
  const introFile = join(WORK, 'mega-intro.mp4');
  const files = Array.from({ length: ROLL }, (_, i) => join(WORK, `mega-${String(i + 1).padStart(2, '0')}.mp4`));
  const sigFiles = SIG.map((cut) => join(WORK, `signature-${cut.name}.mp4`));
  await inTurns([
    async () => {
      await Promise.all([
        shoot({
          ffmpeg: FFMPEG, input: pairFile, output: camFile, seconds: camSeconds, around: 'black', border: null,
          time: PAN_S ? remap([[0, still], [PAN_S, still], [PAN_S + 60, still + 60]]) : (t) => still + t,
          view: track([
            ...(PAN_S ? [{ t: 0, cx: 500, cy: 616, w: 480 }] : []),
            { t: PAN_S, ...mewtwo },
            { t: PAN_S + (close - still), ...mewtwo },
            { t: PAN_S + (back - still), cx: 1440, cy: 953.3, w: 960 },
          ]),
        }),
        ffmpeg(['-ss', String(back), '-i', pairFile, '-filter_complex', `[0:v]fps=${FPS},${halves(1080, 960, 'p')}`, '-map', '[p]', ...encode(splitFile, splitSeconds)]),
      ]);
      await ffmpeg(['-i', camFile, '-i', splitFile, '-filter_complex',
        `[0:v]fade=t=in:st=${MEGA_BLACK}:d=${MEGA_FADE},setsar=1[c];[1:v]setsar=1[s];[c][s]xfade=transition=fade:duration=${fade}:offset=${(camSeconds - fade).toFixed(4)},setsar=1[v]`, '-map', '[v]', ...encode(introFile, INTRO_S)]);
    },
    ...SIG.map((cut, i) => async () => {
      const shape = cut.clip ? `[0:v]fps=${FPS},${halves(1080, 960, 's')};[s]` : `[0:v]`;
      const input = cut.clip ? ['-i', cut.clip] : ['-f', 'lavfi', '-i', `color=0x5a2f69:s=1080x1920:r=${FPS}`];
      await ffmpeg([...input, '-filter_complex', `${shape}${glow(0.15, 0.25)},tpad=stop_mode=clone:stop_duration=${cut.seconds},setsar=1[v]`, '-map', '[v]', ...encode(sigFiles[i], cut.seconds)]);
    }),
    ...files.map((file, i) => async () => {
      const name = String(i + 1).padStart(2, '0');
      const clip = found('mega', name)[0];
      const form = clip ? (isStill(clip) ? ['-loop', '1', '-t', String(BEAT_B), '-i', clip] : ['-i', clip]) : ['-f', 'lavfi', '-i', `color=0x5a2f69:s=900x900:r=${FPS}`];
      const picture = clip && isStill(clip) ? 'scale=900:900:force_original_aspect_ratio=decrease:flags=neighbor' : `fps=${FPS},${cover(1080, 1920)}`;
      await ffmpeg(['-f', 'lavfi', '-i', `gradients=s=1080x1920:c0=0x2a1450:c1=0x8a4bd8:x0=540:y0=0:x1=540:y1=1920:r=${FPS}:speed=0.00001`, ...form, '-filter_complex',
        `[1:v]${picture}[f];[0:v][f]overlay=(W-w)/2:(H-h)/2-${RAISE},${glow(0.1, 0.2)}[lit];${caption('lit', 'said', [WORDS.mega[0], Math.round(megas * Math.min(1, (i + 1) / 8)), WORDS.mega[2]], BEAT_B, { at: FEET_AT, under: true, landed: i > 0 })};[said]setsar=1[v]`,
        '-map', '[v]', ...encode(file, BEAT_B)]);
    }),
  ], 4);
  // The pair's sounds from where the camera has them going on (the face-off before it is a still).
  hear(log.sounds, (t) => (t >= still && t < back + splitSeconds ? MEGA_AT + PAN_S + t - still : null), { priority: 1 });
  for (const entry of log.moves) if (entry.start >= back && entry.start < back + splitSeconds) await cryAt(entry.side === 'player' ? 6 : 150, MEGA_AT + PAN_S + entry.start - still);
  // Every hit heard, louder than the rest: the pair's as the game made them.
  const HIT = { priority: 0, gain: 1.6 };
  hear(log.sounds.filter((sound) => sound.args?.[0] === 'hit'), (t) => (t >= still && t < back + splitSeconds ? MEGA_AT + PAN_S + t - still : null), HIT);
  // A select as each picture comes up, and the confirm on the last of them, Mega Charizard Y.
  const ROLL_AT = MEGA_AT + INTRO_S;
  for (let i = 0; i < ROLL; i++) {
    const blip = i === ROLL - 1 ? blips.confirm : blips.select;
    if (blip) hear([{ at: 0, ...blip, kind: 'tick', args: [`tick${i}`] }], () => ROLL_AT + i * BEAT_B, { priority: -1, gain: 1.4 });
  }
  let at = SIG_AT;
  for (const cut of SIG) {
    const start = at;
    hear(cut.log.sounds, (t) => (t < cut.seconds ? start + t : null), { priority: 1 });
    // The move landing: the game's hit where it made one, or else one as the move ends.
    for (const entry of cut.log.moves.filter((move) => move.side === 'player' && move.end != null)) {
      const made = cut.log.sounds.find((sound) => sound.args?.[0] === 'hit' && sound.at > entry.end - 0.3 && sound.at < entry.end + 0.6);
      // A cut kept tight to its move has the hit a moment before the cut, as the move lands.
      const hitAt = Math.min(made ? made.at : entry.end, cut.seconds - 0.1);
      if (blips.hit && hitAt > 0.3 && (made ? made.at : entry.end) < cut.seconds + 0.15) hear([{ at: hitAt, ...blips.hit, kind: 'blip', args: ['hit'] }], (t) => start + t, HIT);
    }
    const move = cut.log.moves.find((entry) => entry.side === 'player');
    if (move && SIG_SPECIES[cut.name]) await cryAt(SIG_SPECIES[cut.name], start + Math.max(0.12, move.start));
    at += cut.seconds;
  }
  return [introFile, ...files, ...sigFiles];
}

/** The cold open: a Mega form's own move, cut in two like the others, under the update's name. */
async function hook() {
  if (!HOOK_S) return [];
  if (HOOK_TAKE) {
    const take = join(CLIPS, HOOK_TAKE);
    const file = join(WORK, 'hook.mp4');
    const fill = Math.max(0, HOOK_S - HOOK_FILL);
    await ffmpeg(['-ss', String(HOOK_FROM), '-i', take, '-f', 'lavfi', '-i', `color=${HOOK_COLOUR}:s=1080x1920:r=${FPS}`, '-filter_complex',
      `[0:v]fps=${FPS},${own(1080, 1920, 'k')},tpad=stop_mode=clone:stop_duration=${HOOK_S}[pic];`
      + `[1:v]format=rgba,trim=duration=${HOOK_S + 0.1},fade=t=in:st=${HOOK_FILL.toFixed(3)}:d=${fill.toFixed(3)}:alpha=1[paint];[pic][paint]overlay=shortest=1[filled];`
      + `${caption('filled', 'said', WORDS.hook, HOOK_S, { at: TOP_AT })};[said]setsar=1[v]`,
      '-map', '[v]', ...encode(file, HOOK_S)]);
    hear(logOf(take).sounds, (t) => (t >= HOOK_FROM && t - HOOK_FROM < HOOK_S ? t - HOOK_FROM : null), { priority: 1 });
    return [file];
  }
  const clip = found('signature', HOOK_CLIP)[0];
  const file = join(WORK, 'hook.mp4');
  await ffmpeg(['-i', clip, '-filter_complex',
    `[0:v]fps=${FPS},${halves(1080, 960, 'h')};[h]tpad=stop_mode=clone:stop_duration=${HOOK_S}[pic];${caption('pic', 'said', WORDS.hook, HOOK_S, { at: 0.5 })};[said]setsar=1[v]`,
    '-map', '[v]', ...encode(file, HOOK_S)]);
  hear(logOf(clip).sounds, (t) => (t < HOOK_S ? t : null), { priority: 1 });
  return [file];
}

async function logo() {
  const file = join(WORK, 'logo.mp4');
  const rise = (from) => `:alpha='min(1,max(0,(t-${from})/0.4))'`;
  const title = (words, y, from) => `drawtext=fontfile=${FONT}:text=${quote(words)}:fontsize=84:fontcolor=white:shadowcolor=0x384a63:shadowx=0:shadowy=8:x=(w-text_w)/2:y=${y}${rise(from)}`;
  await ffmpeg(['-f', 'lavfi', '-i', `color=0x11151f:s=1080x1920:r=${FPS}`, '-loop', '1', '-i', join(ROOT, 'dev', 'build', 'icon.png'), '-filter_complex',
    // The 1.0 reel's card, with the update's own line under it.
    `[1:v]scale=300:300:flags=area,format=rgba,fade=t=in:st=0:d=0.6:alpha=1[i];[0:v][i]overlay=390:680,`
    + `${title('POKÉMON', 988, 0.3)},${title('DESKTOP COMPANION', 1104, 0.3)}[card];`
    + `${caption('card', 'said', WORDS.out, LOGO_S, { at: FEET_AT, delay: 1 })};`
    + `[said]${flash(0.35)},fade=t=out:st=${LOGO_S - 0.5}:d=0.5,setsar=1[v]`, '-map', '[v]', ...encode(file, LOGO_S)]);
  return [file];
}

// --------------------------------------------------------------------- run

await mkdir(WORK, { recursive: true });
// `--seen`: only say where each take's moves can be seen, and stop.
if (args.includes('--seen')) {
  for (let i = 0; i < CELLS; i++) {
    const take = found('moves', `${String(i + 1).padStart(2, '0')}a`)[0];
    if (!take) continue;
    const length = await duration(take);
    const log = logOf(take);
    const mine = log.moves.filter((entry) => entry.side === 'player');
    const spans = await seen(take, mine, length);
    console.log(`${i + 1}: ${mine.map((entry) => `${entry.move} ${entry.start.toFixed(2)}-${(entry.end ?? length).toFixed(2)}`).join(', ')}\n    seen ${spans.map(([from, to]) => `${from.toFixed(2)}-${to.toFixed(2)}`).join(' ')}`);
  }
  process.exit(0);
}
const started = Date.now();
const pieces = [...await hook(), ...await grid(), ...await multi(), ...await mega(), ...await logo()];
await writeFile(join(WORK, 'pieces.txt'), pieces.map((file) => `file '${file.replaceAll('\\', '/')}'`).join('\n'));
const effects = join(WORK, 'sounds.wav');
const kept = await mixSounds(effects, TOTAL + 0.5);
const tag = `-${SONG_A.name.replace(/^mus_/, '')}+${SONG_B.name.replace(/^mus_/, '')}`;
const final = join(CLIPS, `reel-update-${LANG}${tag}${NAME ? `-${NAME}` : ''}.mp4`);
const SOUNDS_DB = Number(option('--sounds-db', '-2'));
// The first song up to the Mega Evolutions, the second from them on, each levelled for a phone and the end faded; the sounds under them.
const music = ['-ss', SONG_A.at.toFixed(4), '-t', (MEGA_AT - MUSIC_AT).toFixed(4), '-i', SONG_A.wav, '-ss', SONG_B.at.toFixed(4), '-t', (TOTAL - MEGA_AT + 0.5).toFixed(4), '-i', SONG_B.wav, '-i', effects];
const delay = Math.round(MUSIC_AT * 1000);
const mix = `[1:a]aformat=channel_layouts=stereo,loudnorm=I=-15:TP=-2:LRA=11,aresample=48000,adelay=${delay}|${delay},apad,atrim=0:${MEGA_AT.toFixed(4)},afade=t=out:st=${(MEGA_AT - 0.04).toFixed(4)}:d=0.04[a];`
  + `[2:a]aformat=channel_layouts=stereo,loudnorm=I=-15:TP=-2:LRA=11,aresample=48000,apad,atrim=0:${(TOTAL - MEGA_AT).toFixed(4)},afade=t=out:st=${(TOTAL - MEGA_AT - 1.2).toFixed(4)}:d=1.2[b];[a][b]concat=n=2:v=0:a=1[m];`
  + `[3:a]aformat=channel_layouts=stereo,volume=${SOUNDS_DB}dB,atrim=0:${TOTAL.toFixed(4)}[s];[m][s]amix=inputs=2:duration=first:normalize=0,alimiter=limit=0.89[out]`;
await ffmpeg(['-f', 'concat', '-safe', '0', '-i', join(WORK, 'pieces.txt'), ...music, '-filter_complex', mix, '-map', '0:v', '-map', '[out]', '-c:a', 'aac', '-b:a', '192k', '-c:v', 'libx264', '-preset', 'medium', '-crf', '18',
  '-r', String(FPS), '-pix_fmt', 'yuv420p', '-t', TOTAL.toFixed(3), '-movflags', '+faststart', final]);
console.log(`wrote ${final} (${TOTAL.toFixed(2)}s, ${kept} of ${heard.length} sounds, in ${((Date.now() - started) / 1000).toFixed(0)}s)`);
const bars = (at) => at.toFixed(2);
console.log(`cuts: ${[...LEVELS.map((level, i) => `${level.n ** 2}@${bars(LEVELS.slice(0, i).reduce((sum, l) => sum + l.bars, 0) * BAR_A)}`), `grid@${bars(HOOK_S)}`, `multi@${bars(HOOK_S + GRID_S)}`, `mega@${bars(MEGA_AT)}`, `run@${bars(MEGA_AT + INTRO_S)}`, `moves@${bars(SIG_AT)}`, `logo@${bars(LOGO_AT)}`].join(' ')}`);
