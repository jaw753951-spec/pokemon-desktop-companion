import { FORME_GAITS, SPECIES_GAITS } from './companion-gaits.mjs';
import { articulateSprite, drawMotionBand, fieldArticulation } from './companion-parts.mjs';

const WALKING_SHAPES = new Set(['upright', 'legs', 'humanoid', 'armor']);
const FLIGHT_PERIOD = 1440;
const FLIGHT_FRAMES = 90;

/** @typedef {'walk'|'quadruped'|'slither'|'glide'|'hover'|'swim'|'burrow'} Motion */

/**
 * How a Pokémon gets along the road: on two feet or four, or without a step.
 *
 * @param {{speciesId: number, forme?: string|null}|null} [pokemon]
 * @param {{bodyShape?: string|null}|null} [species]
 * @returns {Motion}
 */
export function companionMotion(pokemon, species) {
  if (!pokemon) return 'walk';
  const known = FORME_GAITS.get(pokemon.forme ?? '') ?? SPECIES_GAITS.get(pokemon.speciesId);
  if (known) return known;
  const shape = species?.bodyShape;
  if (shape === 'quadruped') return 'quadruped';
  if (WALKING_SHAPES.has(shape ?? '')) return 'walk';
  if (shape === 'squiggle' || shape === 'blob') return 'slither';
  return 'glide';
}

/** Whether it goes on its feet, and so leaves dust and moves by the distance covered. */
export const onFoot = motion => motion === 'walk' || motion === 'quadruped';

/**
 * Whether it bobs on the spot when it stands. What floats has a motion of its
 * own that never stops, and what stands in the ground does not leave it.
 */
export const bobs = motion => onFoot(motion) || motion === 'slither';

export function motionFrame(time) {
  return Math.floor(time / (FLIGHT_PERIOD / FLIGHT_FRAMES)) % FLIGHT_FRAMES;
}

export function hoverLift(time) {
  return 11 - 3 * Math.cos(2 * Math.PI * motionFrame(time) / FLIGHT_FRAMES);
}

export const swimLift = time => (hoverLift(time) - 8) / 3;
export const glideLift = time => (hoverLift(time) - 8) * 0.55;

/** The most each of these lifts, for the screens that leave room over the head. */
export const LIFT_ROOM = { hover: 14, swim: 2, glide: 4 };

function drawQuadrupedPose(context, sprite, x, bottom, width, height, pose, snap) {
  const cut = Math.round(sprite.height * 0.84);
  const upper = snap(height * cut / sprite.height);
  const top = bottom - height;
  const feet = height - upper;
  drawMotionBand(context, sprite, 0, 0, sprite.width, cut, x, top, width, upper);
  for (let leg = 0; leg < 4; leg++) {
    const from = Math.round(sprite.width * leg / 4);
    const to = Math.round(sprite.width * (leg + 1) / 4);
    const left = snap(width * from / sprite.width);
    const right = snap(width * to / sprite.width);
    const diagonal = leg === 0 || leg === 3;
    const lifted = diagonal ? pose.index === 1 : pose.index === 3;
    const step = lifted ? Math.min(Math.max(0, feet - 0.5), Math.max(0.5, snap(Math.min(1.5, feet / 3)))) : 0;
    drawMotionBand(context, sprite, from, cut, to - from, sprite.height - cut,
      x + left, top + upper, right - left, feet - step);
  }
}

/**
 * Draw the picture as it moves; drawWalker supplies the position, size and facing.
 *
 * @param {CanvasRenderingContext2D} context
 * @param {any} sprite
 * @param {{
 *   x: number, top: number, width: number, height: number,
 *   pokemon?: {speciesId: number, forme?: string|null}|null,
 *   bodyShape?: string|null,
 *   motion?: Motion,
 *   moving: boolean,
 *   animateParts?: boolean,
 *   distance: number, stride: number, time: number,
 *   snap: (value: number) => number,
 * }} options `animateParts` moves the wings and tail of one standing still
 */
export function drawCompanionPose(context, sprite, { x, top, width, height, pokemon = null, bodyShape = null, motion = companionMotion(pokemon), moving, animateParts = false, distance, stride, time, snap }) {
  const walking = onFoot(motion);
  const frames = sprite.frames ?? 1;
  if (motion === 'burrow' && sprite.width >= 8 && sprite.height >= 8) {
    const cut = Math.round(sprite.height * 0.71);
    const upper = snap(height * cut / sprite.height);
    const dip = Math.min(snap((hoverLift(time) - 8) / 4), Math.max(0, upper - 1));
    drawMotionBand(context, sprite, 0, 0, sprite.width, cut, x, top + dip, width, upper - dip);
    drawMotionBand(context, sprite, 0, cut, sprite.width, sprite.height - cut,
      x, top + upper, width, height - upper);
    return;
  }
  const step = Math.floor(distance / stride);
  const rig = fieldArticulation(pokemon ?? {}, bodyShape);
  const gliding = motion === 'hover' || motion === 'swim' || motion === 'glide' || (motion === 'slither' && moving);
  const walkPhase = ((Math.floor(distance / stride * 3) % 12) + 12) % 12 / 3;
  let picture = sprite;
  if (gliding) {
    let strength = 0.85;
    if (motion === 'swim') strength = 0.65;
    else if (motion === 'hover') strength = 1;
    const phase = motionFrame(time) * 4 / FLIGHT_FRAMES;
    picture = articulateSprite(sprite, rig, phase, true, strength);
  } else if (moving && rig !== 'tail') {
    picture = articulateSprite(sprite, rig, walkPhase, true, rig.startsWith('wing-') ? 0.65 : 1);
  } else if (!moving && animateParts) {
    picture = articulateSprite(sprite, rig, Math.floor(time / 155) % 4);
  }
  if (walking && moving && frames === 1 &&
      sprite.width >= 6 && sprite.height >= 6 && width >= 3 && height >= 3) {
    if (motion === 'quadruped') {
      drawQuadrupedPose(context, picture, x, top + height, width, height,
        {index: ((step % 4) + 4) % 4}, snap);
      return;
    }
    const cut = Math.round(sprite.height * 0.79);
    const split = Math.floor(sprite.width / 2);
    const upper = snap(height * cut / sprite.height);
    const leftWidth = snap(width * split / sprite.width);
    const feet = height - upper;
    const lift = Math.min(Math.max(0, feet - 0.5), Math.max(0.5, snap(Math.min(2, feet / 3))));
    const phase = ((step % 4) + 4) % 4;
    drawMotionBand(context, picture, 0, 0, sprite.width, cut, x, top, width, upper);
    drawMotionBand(context, picture, 0, cut, split, sprite.height - cut,
      x, top + upper, leftWidth, feet - (phase === 1 ? lift : 0));
    drawMotionBand(context, picture, split, cut, sprite.width - split, sprite.height - cut,
      x + leftWidth, top + upper, width - leftWidth, feet - (phase === 3 ? lift : 0));
    return;
  }
  const frame = walking && moving ? ((step % frames) + frames) % frames : 0;
  drawMotionBand(context, picture, frame * sprite.width, 0, sprite.width, sprite.height, x, top, width, height);
}
