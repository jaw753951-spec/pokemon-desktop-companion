import { fieldArticulation } from '../../app/renderer/render/companion-parts.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gameData } from '../../app/renderer/core/data.mjs';
import { FORME_GAITS, SPECIES_GAITS } from '../../app/renderer/render/companion-gaits.mjs';
import { NEEDS_ASSETS, useRealGameData } from './helpers/data.mjs';
import { companionMotion, drawCompanionPose, glideLift, hoverLift, LIFT_ROOM, onFoot, swimLift } from '../../app/renderer/render/companion-motion.mjs';

test('Rayquaza hover', () => {
  assert.equal(companionMotion({ speciesId: 384 }), 'hover');
  assert.equal(companionMotion({ speciesId: 384, forme: 'rayquaza-mega' }), 'hover');
  assert.equal(hoverLift(0), hoverLift(1440));
  assert.ok(hoverLift(720) > hoverLift(0));
  assert.equal(companionMotion({ speciesId: 130, forme: 'gyarados-mega' }), 'swim');
  assert.ok(swimLift(720) > swimLift(0));
});

test('Small sprite foot swap', () => {
  const sprite = { image: {}, width: 8, height: 8, frames: 1 };
  const pose = distance => {
    const calls = [];
    drawCompanionPose(/** @type {any} */ ({ drawImage: (...args) => calls.push(args) }), sprite, {
      x: 0, top: 0, width: 8, height: 8, pokemon: { speciesId: 25 }, motion: 'walk',
      moving: true, distance, stride: 8, time: 0, snap: value => Math.round(value * 2) / 2,
    });
    return calls;
  };
  const left = pose(8);
  const right = pose(24);
  assert.deepEqual(left[0], right[0]);
  assert.ok(left[1].at(-1) < left[2].at(-1));
  assert.ok(right[1].at(-1) > right[2].at(-1));
});

test('Diglett and Dugtrio', () => {
  for (const speciesId of [50, 51, 10105, 10106]) {
    assert.equal(companionMotion({ speciesId }), 'burrow');
  }
});

test('No foot split for Ekans', () => {
  const draw = [];
  drawCompanionPose(/** @type {any} */ ({ drawImage: (...args) => draw.push(args) }), { image: {}, width: 30, height: 30, frames: 1 }, {
    x: 0, top: 0, width: 30, height: 30, pokemon: { speciesId: 23 },
    moving: true, distance: 8, stride: 8, time: 0, snap: Math.round,
  });
  assert.equal(draw.length, 1);
});

test('Motion by body shape', () => {
  assert.equal(companionMotion({ speciesId: 1 }, { bodyShape: 'quadruped' }), 'quadruped');
  assert.equal(companionMotion({ speciesId: 10091 }, { bodyShape: 'quadruped' }), 'quadruped');
  assert.equal(companionMotion({ speciesId: 23 }, { bodyShape: 'squiggle' }), 'slither');
});

test('Wing shapes', () => {
  assert.equal(fieldArticulation({}, 'wings'), 'wing-single');
  assert.equal(fieldArticulation({}, 'bug-wings'), 'wing-pair');
  assert.equal(fieldArticulation({forme:'rayquaza-mega'}, 'squiggle'), 'rayquaza-ribbons');
});

test('Wings the body shape does not tell still beat', () => {
  // A Charizard is upright and a Salamence four-legged by their shapes.
  assert.equal(fieldArticulation({ speciesId: 6 }, 'upright'), 'wing-single');
  assert.equal(fieldArticulation({ speciesId: 373 }, 'quadruped'), 'wing-single');
  assert.equal(fieldArticulation({ speciesId: 6, forme: 'charizard-mega-x' }, 'upright'), 'charizard-x');
  assert.equal(fieldArticulation({ speciesId: 25 }, 'quadruped'), 'tail');
});

test('Only feet kick up dust', () => {
  assert.deepEqual(['walk', 'quadruped', 'slither', 'glide', 'hover', 'swim', 'burrow'].filter(/** @type {any} */ (onFoot)), ['walk', 'quadruped']);
});

test('A portrait leaves room for the highest lift', () => {
  for (let time = 0; time < 1440; time += 16) {
    assert.ok(hoverLift(time) <= LIFT_ROOM.hover && swimLift(time) <= LIFT_ROOM.swim && glideLift(time) <= LIFT_ROOM.glide);
  }
});

test('Every species has a body shape, a regional one its own species\'', async (t) => {
  if (!(await useRealGameData())) return t.skip(NEEDS_ASSETS);
  const all = /** @type {any[]} */ (Object.values(gameData().species));
  for (const species of all) {
    assert.ok(species.bodyShape, species.slug);
    if (species.dex) assert.equal(species.bodyShape, gameData().species[species.dex].bodyShape);
  }
});

test('Those that never touch the ground float, whatever their shape', () => {
  for (const [speciesId, bodyShape] of /** @type {Array<[number, string]>} */ ([[176, 'upright'], [292, 'squiggle'], [635, 'upright'], [742, 'upright'], [993, 'upright']])) {
    assert.equal(companionMotion({ speciesId }, { bodyShape }), 'glide');
  }
  assert.equal(companionMotion({ speciesId: 6 }, { bodyShape: 'upright' }), 'walk');
});

test('A forme can move otherwise than its species', () => {
  const metagross = { bodyShape: 'heads' };
  assert.equal(companionMotion({ speciesId: 376 }, metagross), 'quadruped');
  assert.equal(companionMotion({ speciesId: 376, forme: 'metagross-mega' }, metagross), 'glide');
  assert.equal(companionMotion({ speciesId: 681, forme: 'aegislash-blade' }, { bodyShape: 'blob' }), 'glide', 'or as it does');
});

test('Every gait set by hand is of a real Pokémon and says what its shape does not', async (t) => {
  if (!(await useRealGameData())) return t.skip(NEEDS_ASSETS);
  const { species, sprites } = gameData();
  const shapeless = (/** @type {number} */ id) => companionMotion({ speciesId: -1 }, species[id]);
  for (const [id, motion] of SPECIES_GAITS) {
    assert.ok(species[id], `${id}`);
    assert.notEqual(shapeless(id), motion, species[id].slug);
  }
  for (const [forme, motion] of FORME_GAITS) {
    const owner = Object.keys(sprites).find((id) => sprites[id][`art-form-${forme}`]);
    assert.ok(owner, forme);
    assert.notEqual(companionMotion({ speciesId: Number(owner) }, species[owner]), motion, forme);
  }
});

test('No Pokémon is in two of the lists', async () => {
  const { readFile } = await import('node:fs/promises');
  const source = await readFile(new URL('../../app/renderer/render/companion-gaits.mjs', import.meta.url), 'utf8');
  const lists = source.slice(source.indexOf('const BY_SPECIES'), source.indexOf('const index')).replace(/\/[/*].*$/gm, '');
  const ids = lists.match(/\b\d{2,5}(?=[,\]])/g) ?? [];
  assert.equal(ids.length, SPECIES_GAITS.size);
  assert.equal((lists.match(/'[a-z0-9-]+'/g) ?? []).length, FORME_GAITS.size);
});
