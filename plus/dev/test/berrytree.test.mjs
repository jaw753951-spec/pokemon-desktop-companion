/**
 * A berry tree being picked: the same tree goes on standing there without its
 * fruit, and the walk carries it out of sight.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

globalThis.Image = /** @type {any} */ (class { complete = false; });

import { decodePng } from '../tools/lib/png.mjs';
import { pickedTree, TREE_HEIGHT, TREE_WIDTH } from '../../app/renderer/render/berrytree.mjs';
import { bobs } from '../../app/renderer/render/companion-motion.mjs';
import { COMPANION_X } from '../../app/renderer/render/field.mjs';
import { createEventRunner } from '../../app/renderer/scenes/fieldevents.mjs';
import { Rng } from '../../app/renderer/core/rng.mjs';
import { createPokemon } from '../../app/renderer/engine/pokemon.mjs';
import { Session } from '../../app/renderer/engine/session.mjs';
import { NEEDS_ASSETS, useRealGameData } from './helpers/data.mjs';

const TREES = fileURLToPath(new URL('../../assets/props/berry-trees/', import.meta.url));
const sheets = existsSync(TREES) ? readdirSync(TREES).filter((file) => file.endsWith('.png') && !/sprout|dirt/.test(file)) : [];

/** The first and last rows with anything on them, in one frame of a sheet. */
function rows(data, width, frame) {
  const filled = [];
  for (let y = 0; y < TREE_HEIGHT; y++) {
    for (let x = 0; x < TREE_WIDTH; x++) {
      if (data[(y * width + frame * TREE_WIDTH + x) * 4 + 3]) { filled.push(y); break; }
    }
  }
  return [filled[0], filled.at(-1)];
}

test('a picked tree is the tree that was standing there, not a younger one', { skip: sheets.length === 0 }, () => {
  assert.ok(sheets.length >= 30);
  let same = 0;
  for (const file of sheets) {
    const { data, width } = decodePng(readFileSync(TREES + file));
    const picked = pickedTree(data, width);
    for (const sway of [0, 1]) {
      const [top, foot] = rows(picked, TREE_WIDTH * 2, sway);
      const [ripeTop, ripeFoot] = rows(data, width, 4 + sway);
      // It keeps its foot, and its height but where the fruit is its top.
      assert.ok(Math.abs(foot - ripeFoot) <= 2, `${file} foot ${foot} of ${ripeFoot}`);
      if (top === ripeTop) same++;
      // Nothing left unfilled or see-through inside it.
      for (let at = 3; at < picked.length; at += 4) assert.ok(picked[at] === 0 || picked[at] === 255);
    }
    assert.notDeepEqual([...picked.slice(0, 400)], [...data.slice(0, 400)]);
  }
  assert.ok(same >= sheets.length * 2 * 0.8, `${same} keep their height`);
});

test('what floats, or stands in the ground, does not bob as it gathers', () => {
  assert.deepEqual(['walk', 'quadruped', 'slither'].map(bobs), [true, true, true]);
  assert.deepEqual(['hover', 'glide', 'swim', 'burrow'].map(bobs), [false, false, false, false]);
});

test('a picked tree is walked past, and only then is the event over', async (t) => {
  if (!(await useRealGameData())) return t.skip(NEEDS_ASSETS);
  const rng = new Rng(7);
  const active = createPokemon(rng, 25, 20);
  const session = new Session({ slot: 0, save: /** @type {any} */ ({ seed: 1, party: { active, box: [] }, dex: {} }) });
  const app = /** @type {any} */ ({ audio: { playJingle() {} }, toast() {} });
  const runner = createEventRunner({ session, onBattle() {} });
  let offset = 0;
  runner.start('berry', offset);
  const tree = runner.standing;
  const phases = [];
  let last = null;
  for (let ms = 0; ms < 60000 && runner.busy; ms += 16) {
    if (runner.walking) offset += 34 * 0.016;
    runner.update(16, offset, app);
    if (runner.busy && phases.at(-1) !== tree.phase) phases.push(tree.phase);
    if (runner.busy) assert.equal(runner.standing, tree, 'the tree is there for as long as the event is');
    last = offset;
  }
  assert.deepEqual(phases, ['approach', 'gather', 'show', 'passing']);
  assert.equal(tree.prop.frame, 'bare');
  assert.ok(COMPANION_X + tree.worldX - last <= -TREE_WIDTH, 'it had left the view');
  assert.ok(COMPANION_X + tree.worldX - last > -TREE_WIDTH * 2, 'and the event ended there');
});
