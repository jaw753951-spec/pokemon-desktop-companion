/**
 * Hidden Power: the type a Pokémon's genes give it, where that type is felt,
 * and what leaves it alone.
 */
import test from 'node:test';
import assert from 'node:assert/strict';

import { NEEDS_ASSETS, useRealGameData } from './helpers/data.mjs';
import { settled } from './helpers/fixtures.mjs';
import { Rng } from '../../app/renderer/core/rng.mjs';
import { moveOf } from '../../app/renderer/core/data.mjs';
import { Battle } from '../../app/renderer/engine/battle.mjs';
import { profileOf } from '../../app/renderer/engine/autoplan.mjs';
import { hiddenPowerType } from '../../app/renderer/engine/pokemon.mjs';
import { HIDDEN_POWER_TYPES } from '../../app/renderer/engine/stats.mjs';
import { useItem } from '../../app/renderer/engine/items.mjs';
import { defaultAutoBattle } from '../../app/renderer/engine/session.mjs';

const ready = await useRealGameData();
const options = { skip: ready ? false : NEEDS_ASSETS };

const genes = (hp, atk, def, spa, spd, spe) => ({ hp, atk, def, spa, spd, spe });
/** Genes the games' own tables give for each of these types. */
const KNOWN = {
  dark: genes(31, 31, 31, 31, 31, 31),
  fire: genes(31, 30, 31, 30, 31, 30),
  ice: genes(31, 30, 30, 31, 31, 31),
  grass: genes(31, 30, 31, 30, 31, 31),
  electric: genes(31, 31, 31, 30, 31, 31),
  fighting: genes(30, 30, 30, 30, 30, 30),
  ground: genes(31, 31, 31, 30, 30, 31),
};
const make = (type, slug = 'unown', extra = {}) => {
  const pokemon = settled(slug, 60, ['hidden-power'], { ability: 'no-ability', ...extra });
  pokemon.ivs = { ...KNOWN[type] };
  return pokemon;
};
const against = (player, foe) => new Battle({ rng: new Rng(4), player, foes: [foe], policy: defaultAutoBattle(), trainerBattle: true });

test('the genes decide the type, as the games work it out, and every type but two can come up', () => {
  for (const [type, ivs] of Object.entries(KNOWN)) assert.equal(hiddenPowerType(/** @type {any} */ ({ ivs })), type);
  const seen = new Set();
  for (let bits = 0; bits < 64; bits++) {
    const [hp, atk, def, spa, spd, spe] = [0, 1, 2, 3, 4, 5].map((bit) => (bits >> bit) & 1);
    seen.add(hiddenPowerType(/** @type {any} */ ({ ivs: genes(hp, atk, def, spa, spd, spe) })));
  }
  assert.deepEqual([...seen].sort(), [...HIDDEN_POWER_TYPES].sort());
});

test('it strikes as that type, at 60 power', options, () => {
  const wall = (slug) => settled(slug, 60, ['splash'], { ability: 'no-ability' });
  const effect = (type, foe) => {
    const battle = against(make(type), wall(foe));
    const move = battle.effectiveMove(battle.player, battle.foe, moveOf('hidden-power'));
    assert.equal(move.type, type);
    assert.equal(move.power, 60);
    return battle.effectivenessOf(battle.player, move, battle.foe);
  };
  assert.equal(effect('ice', 'salamence'), 4);
  assert.equal(effect('ground', 'skarmory'), 0);
  assert.equal(effect('fighting', 'gengar'), 0);
  assert.equal(effect('dark', 'gengar'), 2);
});

test('abilities that remake Normal moves leave it be, a Normalize included', options, () => {
  for (const ability of ['pixilate', 'normalize']) {
    const battle = against(make('fire', 'unown', { ability }), settled('shuckle', 60, ['splash'], { ability: 'no-ability' }));
    assert.equal(battle.effectiveMove(battle.player, battle.foe, moveOf('hidden-power')).type, 'fire', ability);
  }
});

test('a Bottle Cap raises the genes without changing the type', options, () => {
  const pokemon = make('fire');
  const session = /** @type {any} */ ({ active: pokemon, rng: new Rng(1), box: [], countOf: () => 1, removeItem: () => true, addItem: () => true });
  assert.equal(useItem(session, 'gold-bottle-cap').ok, true);
  assert.deepEqual(pokemon.ivs, KNOWN.dark);
  assert.equal(hiddenPowerType(pokemon), 'fire');
});

test('the auto-battle plans with the type it has, though the move on paper stays Normal', options, () => {
  const pokemon = make('grass');
  assert.equal(moveOf('hidden-power').type, 'normal');
  assert.equal(profileOf(pokemon).attacks[0].move.type, 'grass');
});
