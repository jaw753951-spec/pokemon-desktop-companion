/**
 * The clips a move has beside its ordinary one, and when each is shown: a
 * Weather Ball's for its weather, a Future Sight coming down.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, open } from 'node:fs/promises';

import { NEEDS_ASSETS, useRealGameData } from './helpers/data.mjs';
import { settled } from './helpers/fixtures.mjs';
import { Rng } from '../../app/renderer/core/rng.mjs';
import { Battle } from '../../app/renderer/engine/battle.mjs';
import { WEATHER } from '../../app/renderer/engine/field.mjs';
import { defaultAutoBattle } from '../../app/renderer/engine/session.mjs';

const ready = await useRealGameData();
const catalogue = await readFile(new URL('../../data/generated/move-animations.json', import.meta.url), 'utf8').then(JSON.parse, () => null);
const looks = { skip: catalogue?.['weather-ball']?.rain ? false : NEEDS_ASSETS };
globalThis.fetch = /** @type {any} */ (async () => ({ ok: true, json: async () => catalogue }));
globalThis.Image = /** @type {any} */ (class { complete = false; });
const { MoveAnimation } = await import('../../app/renderer/render/move-animation.mjs');

const audio = { preloadEffect() {}, playEffect() {} };
const spots = { player: { x: 60, y: 110 }, foe: { x: 180, y: 70 } };
const start = async (/** @type {string} */ move, /** @type {string} */ side, /** @type {string} */ variant) => {
  await new Promise((resolve) => setTimeout(resolve));
  return MoveAnimation.start(move, side, false, { ...spots.player, scale: 1 }, { ...spots.foe, scale: 1 }, spots.player, spots.foe, audio, false, variant);
};

test('a Weather Ball says which weather it was thrown in, and no other move does', { skip: ready ? false : NEEDS_ASSETS }, () => {
  const thrown = (/** @type {string} */ move, /** @type {string|null} */ weather, ability = 'no-ability') => {
    const make = (/** @type {string} */ slug, /** @type {string[]} */ moves) => settled(slug, 60, moves, { ability });
    const battle = new Battle({ rng: new Rng(3), player: make('castform', [move]), foes: [make('shuckle', ['splash'])], policy: defaultAutoBattle(), trainerBattle: true, weather });
    return battle.takeTurn().find((entry) => entry.kind === 'move' && entry.side === 'player')?.data;
  };
  assert.deepEqual(thrown('weather-ball', WEATHER.RAIN), { move: 'weather-ball', weather: 'rain' });
  assert.deepEqual(thrown('weather-ball', null), { move: 'weather-ball' });
  assert.deepEqual(thrown('weather-ball', WEATHER.RAIN, 'cloud-nine'), { move: 'weather-ball' });
  assert.deepEqual(thrown('tackle', WEATHER.RAIN), { move: 'tackle' });
});

test('the look asked for is the one shown, the foe having its own where there is one', looks, async () => {
  const clip = async (/** @type {[string, string, string]} */ ...asked) => (await start(...asked)).clip;
  for (const weather of ['sun', 'rain', 'sandstorm', 'hail']) {
    assert.equal(await clip('weather-ball', 'player', weather), await clip('weather-ball', 'foe', weather));
    assert.notDeepEqual((await clip('weather-ball', 'player', weather)).frames, (await clip('weather-ball', 'player', '')).frames);
  }
  assert.notDeepEqual((await clip('doom-desire', 'foe', 'landing')).frames, (await clip('doom-desire', 'player', 'landing')).frames);
  assert.equal(await clip('tackle', 'player', 'landing'), await clip('tackle', 'player', ''));
});

test('no clip that was mended points past the picture it is drawn from', looks, async () => {
  for (const move of ['rest', 'torment', 'brave-bird', 'vice-grip', 'weather-ball', 'mimic', 'struggle', 'slam', 'conversion']) {
    for (const [name, { sheet, frames }] of Object.entries(/** @type {Record<string, any>} */ (catalogue[move]))) {
      const file = await open(new URL(`../../assets/move-animations/${sheet}`, import.meta.url));
      const { buffer } = await file.read(Buffer.alloc(24), 0, 24, 0);
      await file.close();
      const cells = [Math.floor(buffer.readUInt32BE(16) / 192), Math.floor(buffer.readUInt32BE(20) / 192)];
      for (const cel of frames.flat()) {
        assert.ok(cel[0] < 0 || (cel[0] % 5 < cells[0] && Math.floor(cel[0] / 5) < cells[1]), `${move} ${name}: ${cel[0]}`);
      }
    }
  }
});

test('a Fissure lays its ground over the whole field, its two rows meeting', looks, async () => {
  const animation = /** @type {any} */ (await start('fissure', 'player', ''));
  assert.equal(animation.clip.wholeScreen, true);
  const { FIELD_WIDTH, FIELD_HEIGHT } = await import('../../app/shared/constants.mjs');
  // A piece is 192 across in the clip's measure, drawn at the field's width.
  const half = (192 / 2) * (FIELD_WIDTH / 512);
  const rows = [...new Set(animation.clip.frames[0].filter((/** @type {any} */ cel) => cel[0] >= 0 && cel[6] === 0)
    .map((/** @type {any} */ cel) => animation.point(cel).y))].sort((a, b) => a - b);
  assert.equal(rows.length, 2);
  assert.ok(Math.abs(rows[0] - half) < 0.5, `the ground starts at the top, not ${rows[0] - half}`);
  assert.ok(Math.abs(rows[0] + half - (rows[1] - half)) < 0.5, 'the rows should meet');
  // The bottom row's pieces are the top half of their cells: the picture ends where the field does.
  assert.ok(Math.abs(rows[1] - FIELD_HEIGHT) < 0.5, `the ground should reach the bottom, not stop at ${rows[1]}`);
});

test('a Luster Purge and a Searing Shot wash the whole field, with no band where the rows of it meet', looks, async () => {
  const { FIELD_WIDTH, FIELD_HEIGHT } = await import('../../app/shared/constants.mjs');
  const half = (192 / 2) * (FIELD_WIDTH / 512);
  for (const move of ['luster-purge', 'searing-shot']) {
    for (const side of ['player', 'foe']) {
      const animation = /** @type {any} */ (await start(move, side, ''));
      assert.equal(animation.clip.wholeScreen, true, move);
      let washed = 0;
      for (const frame of animation.clip.frames) {
        const rows = [...new Set(frame.filter((/** @type {any} */ cel) => cel[0] >= 0 && cel[10] === 4)
          .map((/** @type {any} */ cel) => animation.point(cel).y))].sort((a, b) => a - b);
        if (rows.length < 2) continue;
        washed++;
        assert.equal(rows.length, 2, `${move} ${side}`);
        assert.ok(Math.abs(rows[1] - rows[0] - 2 * half) < 0.5, `${move} ${side}: the rows should meet, ${rows[1] - rows[0]} apart`);
        assert.ok(rows[0] - half <= 0.5 && rows[1] + half >= FIELD_HEIGHT - 0.5, `${move} ${side}: the wash should cover the field`);
      }
      assert.ok(washed > 10, `${move} ${side}`);
    }
  }
});
