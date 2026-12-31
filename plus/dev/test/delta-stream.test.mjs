/**
 * Mega Rayquaza's Delta Stream: the strong winds it calls, what they take out
 * of an attack on a Flying type, and what they leave alone.
 */
import test from 'node:test';
import assert from 'node:assert/strict';

import { NEEDS_ASSETS, useRealGameData } from './helpers/data.mjs';
import { settled } from './helpers/fixtures.mjs';
import { Rng } from '../../app/renderer/core/rng.mjs';
import { gameData, moveOf } from '../../app/renderer/core/data.mjs';
import { Battle } from '../../app/renderer/engine/battle.mjs';
import { WEATHER, weatherHealing } from '../../app/renderer/engine/field.mjs';
import { variablePower, variableType } from '../../app/renderer/engine/moveeffects.mjs';
import { defaultAutoBattle } from '../../app/renderer/engine/session.mjs';

const ready = await useRealGameData();
const options = { skip: ready ? false : NEEDS_ASSETS };

const make = (slug, moves, ability = 'no-ability', level = 60, item = null) => settled(slug, level, moves, { ability, item });
const rayquaza = (moves = ['dragon-ascent'], level = 100) => make('rayquaza', moves, 'air-lock', level);

/** A battle the Rayquaza has just Mega Evolved in, with what that logged. */
function winds(foes, { player = rayquaza(), weather = null } = {}) {
  const battle = new Battle({
    rng: new Rng(5), player, foes, policy: defaultAutoBattle(), trainerBattle: true, megaRing: true, weather,
  });
  const log = [];
  assert.ok(battle.megaEvolve(battle.player, log));
  return { battle, log, foe: /** @type {any} */ (battle.foe) };
}
const against = (battle, attacker, move, defender) => battle.effectivenessOf(attacker, moveOf(move), defender);

test('Mega Rayquaza has Delta Stream, and its winds take the place of any ordinary weather', options, () => {
  assert.ok(gameData().abilities['delta-stream'].name.ko);
  const { battle, log, foe } = winds([make('shuckle', ['splash'])], { weather: WEATHER.RAIN });
  assert.equal(battle.abilitySlugOf(battle.player), 'delta-stream');
  assert.equal(battle.field.weather, WEATHER.WINDS);
  assert.equal(battle.field.primal, true);
  const started = log.find((entry) => entry.kind === 'weather');
  assert.deepEqual([started?.data.weather, started?.data.primal], [WEATHER.WINDS, true]);
  assert.equal(battle.startWeather(WEATHER.SUN, foe, []), false);
  assert.ok(battle.alreadyInPlace(foe, battle.player, 'sunny-day'));
});

test('strong winds leave a Flying type no weakness, and its other type its own', options, () => {
  const { battle, foe } = winds([make('charizard', ['splash'])]);
  for (const [move, value] of /** @type {Array<[string, number]>} */ ([['ice-beam', 2], ['rock-slide', 1], ['thunderbolt', 0.5], ['dragon-claw', 2], ['freeze-dry', 2]])) {
    assert.equal(against(battle, foe, move, battle.player), value, move);
  }
  // The other side's Flying types are under the same sky.
  assert.equal(against(battle, battle.player, 'rock-slide', foe), 2);
  assert.equal(against(battle, battle.player, 'thunderbolt', foe), 1);
  // One without the type is not covered.
  const { battle: other, foe: shuckle } = winds([make('shuckle', ['splash'])]);
  assert.equal(against(other, other.player, 'rock-slide', shuckle), 2);
});

test('a Cloud Nine takes the effect of the winds away, not the winds', options, () => {
  const { battle, foe } = winds([make('altaria', ['splash'], 'cloud-nine')]);
  assert.equal(battle.field.weather, WEATHER.WINDS);
  assert.equal(against(battle, foe, 'ice-beam', battle.player), 4);
});

test('the softened attack is said once, before it lands', options, () => {
  const battle = new Battle({
    rng: new Rng(5), player: rayquaza(['dragon-ascent', 'splash']), foes: [make('shuckle', ['icicle-spear'], 'skill-link', 100)],
    policy: defaultAutoBattle(), trainerBattle: true, megaRing: true,
  });
  battle.megaEvolve(battle.player, []);
  const log = [];
  battle.activeLog = log;
  battle.applyDamagingMove(battle.foe, battle.player, { ...moveOf('icicle-spear'), slug: 'icicle-spear' }, log);
  const said = log.map((entry, index) => (entry.data?.key === 'weather.winds.weakened' ? index : -1)).filter((index) => index >= 0);
  assert.equal(said.length, 1);
  assert.ok(said[0] < log.findIndex((entry) => entry.kind === 'damage'));
  assert.equal(log.filter((entry) => entry.kind === 'damage').length, 5);
  assert.equal(log.find((entry) => entry.kind === 'effectiveness')?.data.effectiveness, 2);
});

test('the winds drop with Rayquaza, and give way only to another primal weather', options, () => {
  const { battle, foe } = winds([make('shuckle', ['splash'])]);
  battle.player.pokemon.hp = 0;
  const log = [];
  battle.settlePrimal(log);
  assert.equal(battle.field.weather, null);
  assert.deepEqual(log.filter((entry) => entry.kind === 'weatherEnded').map((entry) => entry.data), [{ value: WEATHER.WINDS, primal: true }]);

  const { battle: second } = winds([make('shuckle', ['splash'])]);
  assert.ok(second.startWeather(WEATHER.RAIN, foe, [], { primal: true }));
  assert.equal(second.field.weather, WEATHER.RAIN);
});

test('a Weather Ball and a Moonlight are under strong winds what they are under a clear sky', options, () => {
  const { battle, foe } = winds([make('shuckle', ['splash'])]);
  const ball = { ...moveOf('weather-ball'), slug: 'weather-ball' };
  assert.equal(variableType(battle, foe, ball), null);
  assert.equal(variablePower(battle, foe, battle.player, ball), ball.power);
  assert.equal(weatherHealing(WEATHER.WINDS, 'moonlight', 50), 50);
});
