/**
 * The ground a battle is fought on: a terrain changes the platforms, a room
 * changes what is behind them, each on the line that brings it and until the
 * line that ends it.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';

import { NEEDS_ASSETS, useRealGameData } from './helpers/data.mjs';
import { settled } from './helpers/fixtures.mjs';
import { Rng } from '../../app/renderer/core/rng.mjs';
import { moveOf } from '../../app/renderer/core/data.mjs';
import { decodePng } from '../tools/lib/png.mjs';
import { Battle } from '../../app/renderer/engine/battle.mjs';
import { TERRAIN } from '../../app/renderer/engine/field.mjs';
import { defaultAutoBattle } from '../../app/renderer/engine/session.mjs';
import { BattleGround, liftPlatforms, roomOrder } from '../../app/renderer/render/battleground.mjs';

const ready = await useRealGameData();
const options = { skip: ready ? false : NEEDS_ASSETS };
const WIDTH = 240;
const opaque = (pixels) => pixels.reduce((count, value, index) => count + (index % 4 === 3 && value ? 1 : 0), 0);
const BACKDROPS = new URL('../../assets/battle/', import.meta.url);
const backdrop = (id) => decodePng(readFileSync(new URL(`${id}.png`, BACKDROPS))).data;

const fight = (moves) => new Battle({
  rng: new Rng(3),
  player: settled('mew', 80, moves, { ability: 'no-ability' }),
  foes: [settled('snorlax', 100, ['splash'], { ability: 'no-ability' })],
  policy: defaultAutoBattle(),
});
const use = (battle, move) => {
  const log = [];
  battle.applyStatusMove(battle.player, battle.foe, { ...moveOf(move), slug: move }, log);
  return log;
};

test('every backdrop gives up the same two platforms, whole, and the ground without them', options, () => {
  const all = readdirSync(BACKDROPS).filter((file) => /^(?!room-|terrain-).*\.png$/.test(file)).map((file) => file.slice(0, -4));
  assert.ok(all.length > 10);
  for (const id of all) {
    const data = backdrop(id);
    const { platforms, bare } = liftPlatforms(data);
    const area = opaque(platforms);
    assert.ok(area > 4200 && area < 4400, `${id} ${area}`);
    // The two laid back together are the backdrop, and the ground is one
    // colour a row down to where the message box begins.
    for (let at = 0; at < data.length; at += 4) {
      const from = platforms[at + 3] ? platforms : bare;
      assert.equal(from[at] * 65536 + from[at + 1] * 256 + from[at + 2], data[at] * 65536 + data[at + 1] * 256 + data[at + 2]);
    }
    for (let y = 0; y < 112; y++) {
      const row = bare.slice(y * WIDTH * 4, (y + 1) * WIDTH * 4);
      assert.ok(row.every((value, at) => value === row[at % 4]), `${id} row ${y}`);
    }
  }
});

test('a terrain is two platforms where the backdrop has its own, and a room the whole field', options, () => {
  const { platforms } = liftPlatforms(backdrop('grass'));
  const own = opaque(platforms);
  for (const terrain of Object.values(TERRAIN)) {
    const ground = backdrop(`terrain-${terrain}`);
    assert.equal(ground.length, WIDTH * 135 * 4);
    let shared = 0;
    for (let at = 3; at < ground.length; at += 4) if (ground[at] && platforms[at]) shared++;
    assert.ok(shared / own > 0.95, `${terrain} covers ${shared} of ${own}`);
    assert.ok(opaque(ground) < own * 1.1, terrain);
  }
  for (const room of ['trick', 'magic', 'wonder']) assert.equal(opaque(backdrop(`room-${room}`)), WIDTH * 135, room);
});

test('the room up last is the one seen, and the one under it comes back', () => {
  assert.deepEqual(roomOrder([], ['trick']), ['trick']);
  assert.deepEqual(roomOrder(['wonder'], ['trick', 'wonder']), ['wonder', 'trick']);
  assert.deepEqual(roomOrder(['wonder', 'trick'], ['wonder']), ['wonder']);

  const picture = /** @type {any} */ ({});
  const pictures = new Map(['wonder', 'trick', 'misty'].map((slug) => [slug, picture]));
  const ground = Object.assign(Object.create(BattleGround.prototype), { levels: new Map(), pictures, rooms: [], terrain: null });
  ground.show({ terrain: 'misty', rooms: ['wonder'] });
  ground.update(100);
  assert.ok(ground.levels.get('misty') > 0 && ground.levels.get('misty') < 1, 'on its way in');
  ground.update(1000);
  assert.deepEqual([...ground.levels], [['wonder', 1], ['misty', 1]]);
  ground.show({ terrain: null, rooms: ['trick', 'wonder'] });
  ground.update(1000);
  assert.deepEqual([...ground.levels], [['trick', 1]]);

  // A picture still on its way in holds the change back rather than half showing it.
  pictures.set('magic', null);
  ground.show({ terrain: null, rooms: ['magic'] });
  ground.update(100);
  assert.equal(ground.levels.get('magic'), 0);
  pictures.set('magic', picture);
  ground.show({ terrain: null, rooms: [] });
  ground.update(1000);
  assert.equal(ground.levels.size, 0);
});

test('the lines of a battle say which terrain and which rooms are up', options, () => {
  const battle = fight(['splash']);
  assert.deepEqual(battle.startingField.rooms, []);
  for (const [move, room] of [['trick-room', 'trick'], ['magic-room', 'magic'], ['wonder-room', 'wonder']]) {
    use(battle, move);
    assert.deepEqual(battle.fieldState().rooms, [room], move);
    use(battle, move);
    assert.deepEqual(battle.fieldState().rooms, [], `${move} undone`);
  }

  const long = fight(['trick-room']);
  const seen = [];
  for (let turn = 0; turn < 2; turn++) seen.push(...long.takeTurn());
  const up = seen.find((entry) => entry.kind === 'trickRoom');
  assert.deepEqual(up?.field?.rooms, ['trick']);

  const timed = fight(['splash']);
  use(timed, 'wonder-room');
  use(timed, 'psychic-terrain');
  assert.deepEqual([timed.fieldState().terrain, timed.fieldState().rooms], ['psychic', ['wonder']]);
  for (let turn = 0; turn < 5; turn++) timed.takeTurn();
  assert.deepEqual([timed.fieldState().terrain, timed.fieldState().rooms], [null, []]);
});
