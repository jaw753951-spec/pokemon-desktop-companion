/**
 * Mega Evolution, as the battle shows it.
 *
 * The Pokémon glows white and draws in to a point inside a gathering orb of
 * light; the Mega form grows back out of it as the orb bursts in a ring of
 * rainbow and mist, over a violet wash. The orb, the mist and the rainbow are
 * Pokémon Showdown's (the `megaevo` animation of its battle engine, MIT, by
 * Guangcong Luo, and the client's `fx/` images), timed as Showdown has them and
 * stretched by half again. A few forms burst in their
 * own colours on top: a blue flame for Mega Charizard X, a sun for Y, a wind
 * for Rayquaza.
 */
import { loadImage } from '../core/assets.mjs';
import { FIELD_HEIGHT, FIELD_WIDTH } from '../../shared/constants.mjs';

const COMMON = { style: 'burst', color: '#a96bff', light: '#ffe99e', sound: 'mega-common' };
const SPECIAL = {
  'charizard-mega-x': { style: 'blueFire', color: '#2868ff', light: '#93f3ff', sound: 'mega-charizard-x' },
  'charizard-mega-y': { style: 'solar', color: '#ff621f', light: '#ffe8a0', sound: 'mega-charizard-y' },
  'rayquaza-mega': { style: 'wind', color: '#26b965', light: '#caef85', sound: 'mega-rayquaza' },
};

/** Showdown's battle is 640 pixels across; the field here is narrower. */
const FX_SCALE = FIELD_WIDTH / 640;
/** Showdown's timings, stretched by half again. */
const STRETCH = 1.5;
/** When the old shape is gone and the new one starts to appear. */
const SWAP_MS = 300 * STRETCH;
const DURATION_MS = 1300;
/** How long the swap waits on the new form's picture before going on without it. */
const ART_WAIT_MS = 800;
/** The violet wash: Showdown's colour and depth, faded in and out over this long. */
const WASH = { color: '#835BA5', opacity: 0.6, fade: 250 };

/**
 * Whether the road's companion is kept out of sight. A wild battle is fought
 * over the road itself, where the companion stands right behind its battle
 * picture and is covered by it. It showed through while the picture drew in
 * to Mega Evolve, and round a Mega form of another shape afterwards, so once
 * it has Mega Evolved it stays hidden until the battle closes.
 */
export const megaStage = { hidingCompanion: false };

/** @type {Record<string, HTMLImageElement|null>} */
const fx = { iceball: null, mistball: null, rainbow: null };
for (const name of Object.keys(fx)) {
  loadImage(`battle/fx/${name}.png`).then((image) => { fx[name] = image; }).catch(() => {});
}

/**
 * The effects Showdown's `megaevo` plays, each from one state to another:
 * an orb drawing in on the Pokémon, then the orb, a mist and a rainbow
 * bursting out of it.
 */
const EFFECTS = [
  { image: 'iceball', from: { t: 0, scale: 2, opacity: 0.2 }, to: { t: 300, scale: 0.5, opacity: 1 } },
  { image: 'iceball', from: { t: 300, scale: 0.5, opacity: 1 }, to: { t: 700, scale: 4, opacity: 0 } },
  { image: 'mistball', from: { t: 300, scale: 0.5, opacity: 0.5 }, to: { t: 600, scale: 5, opacity: 0 } },
  { image: 'rainbow', from: { t: 300, scale: 0.5, opacity: 1 }, to: { t: 600, scale: 5, opacity: 0 } },
];

/**
 * @param {{forme: string, side: 'player'|'foe', old?: any, spriteKey?: string, speciesId?: number}} segue
 * @param {{x: number, y: number}} spot where the Pokémon stands
 * @param {boolean} [reducedMotion]
 */
export function createMegaEntrance(segue, spot, reducedMotion = false) {
  const profile = SPECIAL[segue.forme] ?? COMMON;
  return {
    profile,
    spot,
    side: segue.side,
    old: segue.old ?? null,
    spriteKey: segue.spriteKey ?? '',
    speciesId: segue.speciesId ?? 0,
    elapsed: 0,
    held: 0,
    swapped: false,
    duration: reducedMotion ? 520 : DURATION_MS,
    swapAt: reducedMotion ? 200 : SWAP_MS,
    reducedMotion,
    /** @type {(() => void)|null} */
    onDone: null,
  };
}

/**
 * Move the animation on. At the swap it waits, for a while, on the new form's
 * picture to be ready.
 *
 * @param {ReturnType<typeof createMegaEntrance>} entrance
 * @param {number} deltaMs
 * @param {boolean} ready whether the Mega form's picture is on the battler
 * @returns {boolean} whether the swap happened on this step
 */
export function advanceMegaEntrance(entrance, deltaMs, ready) {
  if (!entrance.swapped && entrance.elapsed + deltaMs >= entrance.swapAt) {
    if (!ready && entrance.held < ART_WAIT_MS) {
      entrance.held += deltaMs;
      entrance.elapsed = entrance.swapAt - 0.001;
      return false;
    }
    entrance.swapped = true;
    entrance.elapsed += deltaMs;
    return true;
  }
  entrance.elapsed += deltaMs;
  return false;
}

const clamp01 = (/** @type {number} */ value) => Math.max(0, Math.min(1, value));
const easeIn = (/** @type {number} */ value) => value * value;
const easeOut = (/** @type {number} */ value) => 1 - (1 - value) * (1 - value);

/**
 * The violet wash over the backdrop, under the Pokémon.
 *
 * @param {CanvasRenderingContext2D} context
 * @param {ReturnType<typeof createMegaEntrance>} entrance
 */
export function drawMegaBackdrop(context, entrance) {
  const time = entrance.elapsed;
  const fade = entrance.reducedMotion ? 120 : WASH.fade;
  const level = Math.min(clamp01(time / fade), clamp01((entrance.duration - time) / fade));
  if (level <= 0) return;
  context.save();
  context.globalAlpha = level * (entrance.reducedMotion ? 0.35 : WASH.opacity);
  context.fillStyle = WASH.color;
  context.fillRect(0, 0, FIELD_WIDTH, FIELD_HEIGHT);
  context.restore();
}

/**
 * The Pokémon itself: the old shape glowing white and drawing in until the
 * swap, then the Mega form growing back out of the light.
 *
 * @param {CanvasRenderingContext2D} context
 * @param {any} battler the battler on the field now
 * @param {ReturnType<typeof createMegaEntrance>|null} entrance
 * @param {'player'|'foe'} side
 */
export function drawMegaActor(context, battler, entrance, side) {
  if (!entrance || entrance.side !== side) {
    battler?.draw(context);
    return;
  }
  const actor = entrance.swapped ? battler : (entrance.old ?? battler);
  if (!actor) return;
  if (entrance.reducedMotion) {
    actor.draw(context);
    return;
  }
  const time = entrance.elapsed;
  // Before the swap: white in a moment, then drawing in. After it: growing
  // out as white light, then the colours coming back once it is full size.
  let scale;
  let glow;
  if (!entrance.swapped) {
    glow = clamp01(time / (100 * STRETCH));
    scale = 1 - 0.85 * easeIn(clamp01((time - 100 * STRETCH) / (200 * STRETCH)));
  } else {
    const since = time - entrance.swapAt;
    scale = 0.15 + 0.85 * easeOut(clamp01(since / (200 * STRETCH)));
    glow = 1 - clamp01((since - 200 * STRETCH) / (150 * STRETCH));
  }
  const tint = typeof actor.drawTint === 'function';
  // Drawn smaller through the battler's own scale, and lifted as it shrinks
  // so it draws in to its middle rather than to its feet. While it is not at
  // full size only the white shape is drawn: a mirrored sprite scaled down
  // drifts off the shape it casts.
  const base = { scale: actor.scale, y: actor.y };
  const height = (actor.sprite?.height ?? 40) * base.scale;
  actor.scale = base.scale * scale;
  actor.y = base.y - (height * (1 - scale)) / 2;
  try {
    if (scale >= 0.999 || !tint) actor.draw(context);
    if (tint && (glow > 0 || scale < 0.999)) actor.drawTint(context, '#ffffff', scale < 0.999 ? 1 : glow);
  } finally {
    actor.scale = base.scale;
    actor.y = base.y;
  }
}

/**
 * The light around the Pokémon: Showdown's orb, mist and rainbow, and the
 * form's own burst of colour once it has changed.
 *
 * @param {CanvasRenderingContext2D} context
 * @param {ReturnType<typeof createMegaEntrance>} entrance
 */
export function drawMegaEntrance(context, entrance) {
  const { x, y } = entrance.spot;
  const origin = y - 28;
  const time = entrance.elapsed;
  context.save();
  if (entrance.reducedMotion) {
    const glow = context.createRadialGradient(x, origin, 1, x, origin, 66);
    glow.addColorStop(0, entrance.profile.light);
    glow.addColorStop(0.36, entrance.profile.color);
    glow.addColorStop(1, 'transparent');
    context.globalAlpha = Math.sin(Math.PI * clamp01(time / entrance.duration)) * 0.3;
    context.fillStyle = glow;
    context.fillRect(x - 66, origin - 66, 132, 132);
    context.restore();
    return;
  }

  for (const effect of EFFECTS) {
    const image = fx[effect.image];
    if (!image) continue;
    // The burst waits on the swap, however long the new picture took.
    const bursting = effect.from.t >= 300;
    if (bursting && !entrance.swapped) continue;
    const start = effect.from.t * STRETCH;
    const end = effect.to.t * STRETCH;
    if (time < start || time > end) continue;
    const step = (time - start) / (end - start);
    const scale = effect.from.scale + (effect.to.scale - effect.from.scale) * step;
    const opacity = effect.from.opacity + (effect.to.opacity - effect.from.opacity) * step;
    const width = image.naturalWidth * scale * FX_SCALE;
    const height = image.naturalHeight * scale * FX_SCALE;
    context.globalAlpha = clamp01(opacity);
    context.drawImage(image, Math.round(x - width / 2), Math.round(origin - height / 2), width, height);
  }

  if (entrance.swapped) drawFlourish(context, entrance, clamp01((time - entrance.swapAt) / (entrance.duration - entrance.swapAt)));
  context.restore();
}

/**
 * The form's own colours, bursting out once it has changed: sparks for most,
 * a blue flame, a sun or a wind for the three that have their own.
 *
 * @param {CanvasRenderingContext2D} context
 * @param {ReturnType<typeof createMegaEntrance>} entrance
 * @param {number} p 0..1 through the burst
 */
function drawFlourish(context, entrance, p) {
  const intensity = Math.sin(Math.PI * p);
  const { style, color, light } = entrance.profile;
  const { x, y } = entrance.spot;
  const origin = y - 28;

  if (style === 'wind') {
    context.globalAlpha = intensity * 0.78;
    for (let i = 0; i < 3; i++) {
      const phase = p * 7 + i * 2.1;
      context.strokeStyle = i === 1 ? light : color;
      context.lineWidth = i === 1 ? 1.8 : 3.3;
      context.beginPath();
      context.ellipse(x, y - 14 - i * 18, 35 + i * 8, 10 + i * 2, -0.21, phase, phase + 1.9);
      context.stroke();
    }
  } else {
    context.globalAlpha = intensity * 0.85;
    context.strokeStyle = style === 'blueFire' ? color : light;
    context.lineWidth = style === 'solar' ? 3 : 1.8;
    context.beginPath();
    context.ellipse(x, style === 'solar' ? origin : y - 5, 15 + 55 * p, 6 + p * (style === 'solar' ? 44 : 14), 0, 0, Math.PI * 2);
    context.stroke();
  }

  for (let i = 0; i < 24; i++) {
    const phase = (i / 24) * Math.PI * 2;
    const ridge = ((i * 11) % 13) / 12;
    let px, py;
    if (style === 'blueFire') {
      px = x + Math.cos(phase) * (15 + ridge * 25) + Math.sin(p * 12 + phase) * 6;
      py = y - 4 - p * (32 + ridge * 55);
    } else if (style === 'wind') {
      px = x + Math.cos(phase + p * 10) * (32 + ridge * 25);
      py = origin + Math.sin(phase + p * 10) * 15 - (1 - p) * ridge * 44;
    } else {
      const radius = (style === 'solar' ? 19 : 9) + p * (22 + ridge * 55);
      px = x + Math.cos(phase) * radius;
      py = origin + Math.sin(phase) * radius * 0.68;
    }
    context.globalAlpha = intensity * (0.5 + ridge * 0.45);
    context.fillStyle = i % 3 ? light : color;
    const size = i % 4 === 0 ? 4 : 2;
    context.fillRect(Math.round(px), Math.round(py), size, style === 'blueFire' ? size * 2 : size);
  }
}
