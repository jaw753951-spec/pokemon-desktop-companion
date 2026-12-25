/**
 * The two-turn moves whose animation takes the Pokémon off the field itself —
 * up on a Fly, out of sight on a Phantom Force — beside the battler's own way
 * of leaving: it goes once, stays gone for the wait, and comes back once.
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
