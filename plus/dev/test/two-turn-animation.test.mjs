/**
 * The two-turn moves whose animation takes the Pokémon off the field itself —
 * up on a Fly, out of sight on a Phantom Force — beside the battler's own way
 * of leaving: it goes once, stays gone for the wait, and comes back once. And
 * the moves whose user has to be walked back to its place.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const catalogue = await readFile(new URL('../../data/generated/move-animations.json', import.meta.url), 'utf8').then(JSON.parse, () => null);
globalThis.fetch = /** @type {any} */ (async () => ({ ok: true, json: async () => catalogue }));
globalThis.Image = /** @type {any} */ (class { complete = false; });
const { MoveAnimation } = await import('../../app/renderer/render/move-animation.mjs');
const { Battler } = await import('../../app/renderer/render/battler.mjs');

const STEP_MS = 16;
const audio = { preloadEffect() {}, playEffect() {} };

/** A context that keeps only how opaque the pen is. */
function context() {
  const stack = [];
  const base = { canvas: { width: 240, height: 135 }, globalAlpha: 1 };
  return new Proxy(/** @type {any} */ (base), {
    get(target, prop) {
      if (prop === 'save') return () => stack.push(target.globalAlpha);
      if (prop === 'restore') return () => { target.globalAlpha = stack.pop() ?? 1; };
      return prop in target ? target[prop] : () => {};
    },
  });
}

test('a glow the user of a move gives off is never on its target, whichever side uses it', { skip: !catalogue }, async () => {
  await new Promise((resolve) => setTimeout(resolve));
  const spots = { player: { x: 60, y: 110 }, foe: { x: 180, y: 70 } };
  const battlers = { player: { ...spots.player, scale: 1 }, foe: { ...spots.foe, scale: 1 } };
  /** Which of the two a clip recolours, at any point in it. */
  const coloured = (move, side, charging) => {
    const animation = MoveAnimation.start(move, side, charging, battlers.player, battlers.foe, spots.player, spots.foe, audio);
    const slots = new Set(animation.clip.frames.flatMap((frame) => frame.filter((cel) => cel[0] < 0 && (cel[11] || cel[12])).map((cel) => cel[0])));
    const who = (actor) => (actor === battlers[side] ? 'user' : 'target');
    return [slots.has(-1) && who(animation.first), slots.has(-2) && who(animation.second)].filter(Boolean).sort();
  };
  for (const side of ['player', 'foe']) {
    assert.deepEqual(coloured('sky-attack', side, true), ['user'], side);
    assert.deepEqual(coloured('sacred-fire', side, false), ['user'], side);
    assert.deepEqual(coloured('magnetic-flux', side, false), ['user'], side);
  }
});

test('a Body Press and a Behemoth Blade walk their user home rather than putting it there at once', { skip: !catalogue }, async () => {
  await new Promise((resolve) => setTimeout(resolve));
  const spots = { player: { x: 60, y: 110 }, foe: { x: 180, y: 70 } };
  const battlers = { player: { ...spots.player, scale: 1 }, foe: { ...spots.foe, scale: 1 } };
  const homes = { '-1': [128, 224], '-2': [384, 96] };
  for (const move of ['body-press', 'behemoth-blade']) {
    for (const side of ['player', 'foe']) {
      const { frames } = MoveAnimation.start(move, side, false, battlers.player, battlers.foe, spots.player, spots.foe, audio).clip;
      for (const slot of [-1, -2]) {
        const path = frames.slice(-7).map((frame) => frame.find((cel) => cel[0] === slot));
        assert.deepEqual(path[path.length - 1].slice(1, 5), [...homes[slot], 100, 100], `${move} ${side} ends in place`);
        for (let index = 1; index < path.length; index++) {
          const step = Math.hypot(path[index][1] - path[index - 1][1], path[index][2] - path[index - 1][2]);
          assert.ok(step < 60, `${move} ${side}: a step of ${Math.round(step)}`);
        }
      }
    }
  }
});

for (const move of ['fly', 'bounce', 'phantom-force', 'shadow-force']) {
  for (const side of ['player', 'foe']) {
    test(`${move} takes the ${side} off the field once, and brings it back once`, { skip: !catalogue }, async () => {
      await new Promise((resolve) => setTimeout(resolve));
      const paint = context();
      let seen = false;
      const sprite = {
        width: 64, height: 64, frameAt: () => 0,
        draw(on) { seen ||= on.globalAlpha > 0; },
      };
      const at = (x, y, facing) => new Battler({ sprite: /** @type {any} */ (sprite), x, y, facing });
      const spots = { player: { x: 60, y: 110 }, foe: { x: 180, y: 70 } };
      const battlers = { player: at(60, 110, 1), foe: at(180, 70, -1) };
      const user = battlers[side];

      /** Play for so long, and say whether the user was in sight each frame. */
      const play = (ms, animation) => {
        const frames = [];
        for (let time = 0; time < ms; time += STEP_MS) {
          animation?.update(STEP_MS);
          user.update(STEP_MS);
          seen = false;
          if (animation) animation.drawActor(paint, user);
          else user.draw(paint);
          frames.push(seen);
        }
        return frames;
      };
      const start = (charging) => MoveAnimation.start(move, side, charging, battlers.player, battlers.foe, spots.player, spots.foe, audio);

      const leaving = start(true);
      const out = play(leaving.duration + 100, leaving);
      leaving.stop();
      user.goAway('sky');
      out.push(...play(1000, null));
      const left = out.indexOf(false);
      assert.ok(left > 0, 'it should be seen before it leaves');
      assert.ok(out.slice(left).every((shown) => !shown), 'it came back into view while it was away');

      const landing = start(false);
      user.comeBack(landing.bringsBack);
      play(landing.duration + 100, landing);
      landing.stop();
      assert.ok(play(200, null).every(Boolean), 'it should be back once the move has come down');
      assert.equal(user.travel().dy, 0);
    });
  }
}
