/**
 * The moves' sounds, from the same decompilation as the music.
 *
 * Emerald plays its battle effects the way it plays a song, so they come out
 * of the same converter as note events, and the game voices them itself. Which
 * effect belongs to which move is read from Emerald's own animation scripts. A
 * move from a later game borrows from the Emerald move nearest to it in
 * {@link DONORS}, and one not listed there from its type's in {@link FALLBACK}.
 *
 * The pictures are not Emerald's and are timed differently, so the effects are
 * put where an animation already had a sound: see {@link placeSounds}.
 */
import { join } from 'node:path';

import { fetchBuffer, writeOut } from '../lib/http.mjs';
import { parseMidi } from '../lib/midi.mjs';
import { EMERALD } from '../sources.mjs';
import { convertSong, loadInstruments, writeSamples } from './audio.mjs';

/** Emerald's name for a move, where the game's is another. */
const RENAMED = {
  'faint-attack': 'feint-attack',
  'hi-jump-kick': 'high-jump-kick',
  'smelling-salt': 'smelling-salts',
};

/** A script with two forms that are not two turns: the second has a screen to break. */
const FIRST_FORM = new Set(['brick-break']);

/** An Emerald move, and the moves without a sound of their own that borrow it. */
const DONORS = readDonors(`
absorb: parabolic-charge draining-kiss oblivion-wing
aerial-ace: air-slash acrobatics aqua-cutter
aeroblast: hurricane bleakwind-storm springtide-storm dragon-ascent
agility: tailwind autotomize shift-gear quick-guard speed-swap
air-cutter: vacuum-wave dual-wingbeat
amnesia: lucky-chant after-you
ancient-power: power-gem
aromatherapy: jungle-healing floral-healing aromatic-mist
astonish: trick-or-treat poltergeist
attract: captivate heart-stamp lets-snuggle-forever alluring-voice
aurora-beam: freeze-dry prismatic-laser
barrage: magnet-bomb mud-bomb pollen-puff
barrier: wide-guard kings-shield shelter mat-block crafty-shield
baton-pass: ally-switch parting-shot shed-tail
bite: bug-bite pluck jaw-lock fishious-rend comeuppance
blast-burn: v-create burn-up mind-blown armor-cannon searing-sunraze-smash
blaze-kick: fire-lash temper-flare
blizzard: glaciate sandsear-storm wildbolt-storm freeze-shock ice-burn
body-slam: flying-press body-press spin-out steamroller
bone-rush: shadow-bone drum-beating
brick-break: hammer-arm smack-down chip-away throat-chop upper-hand
bubble-beam: brine sparkling-aria hydro-steam
bulk-up: work-up coaching no-retreat power-trip rage-fist
calm-mind: nasty-plot victory-dance quiver-dance take-heart power-shift mystical-power
camouflage: reflect-type
charge: magnet-rise electric-terrain ion-deluge magnetic-flux gear-up eerie-impulse electrify
charm: baby-doll-eyes play-nice tearful-look confide
comet-punch: close-combat bullet-punch double-hit power-up-punch drain-punch dual-chop surging-strikes double-iron-bash jet-punch triple-dive population-bomb
confuse-ray: twin-beam magic-powder
confusion: psyshock stored-power telekinesis heart-swap power-swap guard-swap guard-split power-split
cosmic-power: gravity trick-room magic-room wonder-room psychic-terrain geomancy ruination
crabhammer: aqua-tail razor-shell liquidation ice-hammer
cross-chop: cross-poison x-scissor flower-trick storm-throw
crunch: psychic-fangs fire-fang fell-stinger beak-blast bolt-beak
crush-claw: false-surrender dire-claw
destiny-bond: last-respects final-gambit healing-wish
detect: miracle-eye laser-focus spotlight me-first
dig: high-horsepower drill-run rototiller
disable: embargo heal-block topsy-turvy
dizzy-punch: wake-up-slap
doom-desire: judgment meteor-assault light-of-ruin tera-starstorm
double-edge: brave-bird head-charge wave-crash glaive-rush head-smash raging-bull flare-blitz
double-kick: low-sweep triple-axel thunderous-kick trop-kick axe-kick
double-slap: tail-slap
dragon-breath: dragon-pulse clanging-scales dragon-energy fickle-beam
dragon-claw: spacial-rend breaking-swipe
dragon-dance: clangorous-soul dragon-cheer
dragon-rage: core-enforcer order-up
dream-eater: dark-void spectral-thief
earthquake: bulldoze precipice-blades stomping-tantrum headlong-rush thousand-waves heavy-slam steel-roller gigaton-hammer
endure: obstruct burning-bulwark
eruption: magma-storm lava-plume inferno roar-of-time draco-meteor earth-power
explosion: misty-explosion chloroblast shell-trap
extreme-speed: accelerock first-impression u-turn flip-turn volt-switch
facade: retaliate lash-out burning-jealousy
fake-out: feint sucker-punch thunderclap
fake-tears: teatime
feint-attack: assurance payback foul-play punishment brutal-swing darkest-lariat hyperspace-fury malicious-moonsault wicked-blow
fire-blast: blue-flare fusion-flare searing-shot flame-burst
fire-punch: raging-fury
fire-spin: fiery-dance torch-song fire-pledge
flame-wheel: flame-charge pyro-ball heat-crash aura-wheel
flamethrower: fiery-wrath mystical-fire incinerate scorching-sands
flash: dazzling-gleam happy-hour celebrate
fly: sky-drop
focus-energy: triple-arrows
focus-punch: plasma-fists
frenzy-plant: grass-pledge syrup-bomb
fury-attack: attack-order pounce
fury-cutter: tachyon-cutter bitter-blade
giga-drain: horn-leech matcha-gotcha strength-sap
glare: snarl
grass-whistle: grassy-terrain
growth: cotton-guard coil
guillotine: snap-trap crush-grip
gust: fairy-wind ominous-wind
hail: snowscape chilly-reception avalanche
harden: rock-polish sharpen shore-up defend-order
haze: defog corrosive-gas strange-steam
headbutt: zen-headbutt psyshield-bash
heal-bell: relic-song disarming-voice
helping-hand: hold-hands decorate instruct
hidden-power: natural-gift revelation-dance terrain-pulse
horn-attack: smart-strike
horn-drill: hyper-drill
hydro-cannon: snipe-shot origin-pulse oceanic-operetta
hydro-pump: steam-eruption water-pledge scald
hyper-beam: giga-impact flash-cannon steel-beam meteor-beam dynamax-cannon eternabeam techno-blast blood-moon fleur-cannon photon-geyser light-that-burns-the-sky moongeist-beam sunsteel-strike
hyper-fang: tidy-up
ice-ball: ice-spinner
ice-beam: frost-breath freezing-glare chilling-water
ice-punch: ice-fang
icicle-spear: ice-shard icicle-crash glacial-lance mountain-gale
icy-wind: bitter-malice
imprison: fairy-lock octolock
ingrain: worry-seed forests-curse
iron-defense: metal-burst
iron-tail: iron-head dragon-tail behemoth-bash anchor-shot
karate-chop: force-palm circle-throw
kinesis: synchronoise
knock-off: fling
leaf-blade: sacred-sword secret-sword night-slash psycho-cut solar-blade kowtow-cleave psyblade mighty-cleave behemoth-blade ceaseless-edge stone-axe
leech-seed: spicy-extract
light-screen: aurora-veil
low-kick: skitter-smack
magic-coat: psycho-shift entrainment
magical-leaf: leafage leaf-tornado petal-blizzard
mean-look: noble-roar
mega-kick: power-whip wood-hammer spirit-break collision-course
mega-punch: play-rough hold-back
megahorn: lunge
metal-claw: gear-grind shadow-claw dragon-hammer
metal-sound: psychic-noise
meteor-mash: rock-wrecker splintered-stormshards make-it-rain
mind-reader: lock-on
moonlight: lunar-dance lunar-blessing
morning-sun: revival-blessing
mud-shot: soak
muddy-water: water-shuriken
night-shade: night-daze phantom-force
octazooka: sludge-wave
outrage: thousand-arrows lands-wrath dragon-rush
perish-song: boomburst
petal-dance: grav-apple
pin-missile: struggle-bug
poison-fang: poison-jab barb-barrage mortal-spin
poison-gas: clear-smog baneful-bunker rage-powder
poison-powder: powder
poison-tail: gunk-shot
powder-snow: esper-wing
present: bestow
protect: spiky-shield silk-trap flower-shield
psybeam: expanding-force lumina-crash eerie-spell
psychic: psystrike hyperspace-hole
psycho-boost: genesis-supernova menacing-moonraze-maelstrom astral-barrage natures-madness guardian-of-alola
quick-attack: aqua-jet shadow-sneak
rain-dance: life-dew
rapid-spin: gyro-ball
razor-leaf: bullet-seed leaf-storm trailblaze branch-poke
recover: heal-order heal-pulse roost purify
recycle: stuff-cheeks simple-beam
refresh: aqua-ring
rock-blast: diamond-storm salt-cure
rock-slide: stone-edge rock-climb
rock-smash: pulverizing-pancake
rock-throw: seed-bomb
role-play: doodle
safeguard: misty-terrain
screech: chatter
seismic-toss: supercell-slam
shadow-ball: energy-ball focus-blast aura-sphere shell-side-arm infernal-parade soul-stealing-7-star-strike dark-pulse
shadow-punch: spirit-shackle
shock-wave: electro-ball electro-drift
signal-beam: mirror-shot
silver-wind: seed-flare
sing: round echoed-voice
skill-swap: switcheroo power-trick
sludge-bomb: belch apple-acid
smog: venoshock
snatch: quash
solar-beam: electro-shot
sonic-boom: scale-shot
spark: nuzzle wild-charge zing-zap
spider-web: sticky-web electroweb toxic-thread
spikes: toxic-spikes stealth-rock
spite: hex
substitute: extreme-evoboost
supersonic: bug-buzz overdrive clangorous-soulblaze
swift: moonblast multi-attack
swords-dance: hone-claws shell-smash acupressure fillet-away
thunder: bolt-strike stoked-sparksurfer thunder-cage
thunder-punch: thunder-fang double-shock catastropika
thunder-shock: charge-beam
thunderbolt: fusion-bolt rising-voltage discharge
toxic: acid-spray venom-drench gastro-acid malignant-chain tar-shot
uproar: hyper-voice roar howl growl
vine-whip: grass-knot
volt-tackle: sinister-arrow-raid shadow-force
waterfall: aqua-step
weather-ball: last-resort trump-card
wrap: infestation wring-out
zap-cannon: dragon-darts
`);

/** For a move nobody has listed: its type's plain attack, or its plain effect. */
const FALLBACK = {
  normal: ['tackle', 'swift', 'focus-energy'], fire: ['flame-wheel', 'flamethrower', 'will-o-wisp'],
  water: ['waterfall', 'water-gun', 'rain-dance'], electric: ['spark', 'thunder-shock', 'charge'],
  grass: ['vine-whip', 'razor-leaf', 'growth'], ice: ['ice-punch', 'ice-beam', 'mist'],
  fighting: ['karate-chop', 'cross-chop', 'bulk-up'], poison: ['poison-tail', 'sludge', 'poison-gas'],
  ground: ['earthquake', 'mud-slap', 'sand-attack'], flying: ['wing-attack', 'gust', 'whirlwind'],
  psychic: ['confusion', 'psychic', 'calm-mind'], bug: ['fury-cutter', 'signal-beam', 'string-shot'],
  rock: ['rock-throw', 'ancient-power', 'harden'], ghost: ['shadow-punch', 'shadow-ball', 'spite'],
  dragon: ['dragon-claw', 'dragon-breath', 'dragon-dance'], dark: ['feint-attack', 'crunch', 'torment'],
  steel: ['metal-claw', 'doom-desire', 'iron-defense'], fairy: ['mega-punch', 'swift', 'charm'],
};

/** Sounds closer together than this are heard as one. */
const CLOSE_MS = 70;
/** The most effects one animation plays that are not a repeat of the one before. */
const MOST = 4;

/** @param {string} text */
function readDonors(text) {
  /** @type {Map<string, string>} */
  const donors = new Map();
  for (const line of text.trim().split('\n')) {
    const [donor, moves] = line.split(':');
    for (const move of moves.trim().split(' ')) if (!donors.has(move)) donors.set(move, donor);
  }
  return donors;
}

/**
 * Which effects each move's script plays, in order: for the turn it strikes,
 * and for the turn it charges if it has one.
 *
 * @param {string} source Emerald's `battle_anim_scripts.s`
 * @returns {Record<string, {strike: string[], charge?: string[]}>}
 */
export function readScripts(source) {
  /** @type {Map<string, {lines: string[], next: string|null}>} */
  const blocks = new Map();
  let current = null;
  for (const line of source.split('\n')) {
    const label = line.match(/^(\w+)::?\s*$/)?.[1];
    if (label) {
      if (current) current.next = label;
      current = { lines: [], next: null };
      blocks.set(label, current);
    } else current?.lines.push(line.trim());
  }

  /** @param {string|null} label @param {number} turn @param {Set<string>} [seen] @returns {string[]} */
  const walk = (label, turn, seen = new Set()) => {
    const block = label ? blocks.get(label) : null;
    if (!block || seen.has(/** @type {string} */ (label))) return [];
    seen.add(/** @type {string} */ (label));
    const effects = [];
    for (const line of block.lines) {
      const effect = line.match(/\bSE_[A-Z0-9_]+/)?.[0];
      if (effect) effects.push(effect.toLowerCase());
      const [command, ...rest] = line.split(/[\s,]+/);
      if (command === 'choosetwoturnanim') effects.push(...walk(rest[turn], turn, seen));
      else if (/^(call|goto|\w*jump\w*)$/.test(command)) {
        for (const word of rest) if (blocks.has(word)) effects.push(...walk(word, turn, seen));
      }
      if (/^(end|goto|return)$/.test(command)) return effects;
    }
    return [...effects, ...walk(block.next, turn, seen)];
  };

  /** @type {Record<string, {strike: string[], charge?: string[]}>} */
  const moves = {};
  for (const [, label] of source.matchAll(/^\s*\.4byte (Move_\w+)/gm)) {
    const slug = label.slice(5).toLowerCase().replaceAll('_', '-');
    const [first, second] = [walk(label, 0), walk(label, 1)];
    if (!second.length) continue;
    if (FIRST_FORM.has(slug)) {
      moves[slug] = { strike: first };
      continue;
    }
    const twoTurns = first.join() !== second.join() && first.length;
    moves[RENAMED[slug] ?? slug] = twoTurns ? { strike: second, charge: first } : { strike: second };
  }
  return moves;
}

/**
 * The effects a move plays: its own, or its nearest Emerald move's.
 * @param {string} slug
 * @param {{type: string, damageClass: string}} move
 * @param {ReturnType<typeof readScripts>} scripts
 */
export function soundsOf(slug, move, scripts) {
  const joined = (name) => name.replaceAll('-', '');
  const own = scripts[slug] ?? Object.entries(scripts).find(([name]) => joined(name) === joined(slug))?.[1];
  if (own) return own;
  const plain = (FALLBACK[move.type] ?? FALLBACK.normal)[{ physical: 0, special: 1 }[move.damageClass] ?? 2];
  return scripts[DONORS.get(slug) ?? plain] ?? scripts[plain];
}

/**
 * Put a move's effects into one of its animations, which had `[frame, 0, …]`
 * events for the sounds it was made with. The effects go in order on the
 * moments something was heard. Past the last of them the rest follow at even
 * steps; with moments to spare the effects are spread over them, and one that
 * comes round again waits until most of it has been heard.
 *
 * @param {{frames: any[], events: any[][]}} clip
 * @param {string[]} effects
 * @param {Record<string, number>} seconds how long each effect lasts
 */
export function placeSounds(clip, effects, seconds) {
  const frameMs = Math.min(50, 3000 / clip.frames.length);
  const others = clip.events.filter((event) => event[1] !== 0);
  /** @type {number[]} */
  const moments = [];
  for (const [frame] of clip.events.filter((event) => event[1] === 0).sort((a, b) => a[0] - b[0])) {
    if (!moments.length || (frame - /** @type {number} */ (moments.at(-1))) * frameMs >= CLOSE_MS) moments.push(frame);
  }
  if (!moments.length) moments.push(0);

  const order = effects.filter((effect, index) => effects.indexOf(effect) === index).slice(0, MOST);
  const last = /** @type {number} */ (moments.at(-1));
  const over = order.length - moments.length;
  const step = Math.max(4, Math.floor((clip.frames.length * 0.75 - last) / (over + 1)));
  for (let i = 1; i <= over && last + i * step < clip.frames.length; i += 1) moments.push(last + i * step);

  /** @type {any[][]} */
  const placed = [];
  /** @type {Map<string, number>} */
  const heard = new Map();
  moments.forEach((frame, index) => {
    const effect = order[Math.floor((index * order.length) / Math.max(moments.length, order.length))];
    const before = heard.get(effect);
    if (before !== undefined && (frame - before) * frameMs < seconds[effect] * 600) return;
    heard.set(effect, frame);
    placed.push([frame, 0, effect, 100, 100]);
  });
  return { ...clip, events: [...placed, ...others].sort((a, b) => a[0] - b[0]) };
}

/**
 * Convert the effects the moves play, and write them beside the music.
 * @param {{assetDir: string, log: (message: string) => void, pool: <T>(task: () => Promise<T>) => Promise<T>}} context
 */
export async function buildMoveSounds({ assetDir, log, pool }) {
  const scripts = readScripts((await fetchBuffer(`${EMERALD}/data/battle_anim_scripts.s`)).toString('utf8'));
  const library = await loadInstruments(pool);
  /** @type {Set<string>} */
  const samples = new Set();
  /** @type {Record<string, number>} */
  const seconds = {};
  const names = new Set(Object.values(scripts).flatMap(({ strike, charge }) => [...strike, ...(charge ?? [])]));
  await Promise.all([...names].map((name) => pool(async () => {
    const source = await fetchBuffer(`${EMERALD}/sound/songs/midi/${name}.mid`);
    const song = convertSong(name, parseMidi(source, { swells: true }), library, samples, log);
    seconds[name] = song.duration;
    await writeOut(join(assetDir, 'bgm', `${name}.json`), JSON.stringify(song));
  })));
  const missing = await writeSamples(samples, assetDir, pool);
  if (missing.length) throw new Error(`Missing samples: ${missing.join(', ')}`);
  log(`move sounds ${names.size}, samples ${samples.size}`);
  return { scripts, seconds };
}
