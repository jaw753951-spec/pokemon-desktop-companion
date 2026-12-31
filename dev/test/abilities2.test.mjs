/**
 * The abilities added once every species was checked for one that did
 * nothing: the Paradox boosts, the forme switches, copying, and the rest.
 */
import test from 'node:test';
import assert from 'node:assert/strict';

import { NEEDS_ASSETS, useRealGameData } from './helpers/data.mjs';
import { settled } from './helpers/fixtures.mjs';
import { Rng } from '../../app/renderer/core/rng.mjs';
import { moveOf, speciesIdBySlug } from '../../app/renderer/core/data.mjs';
import { ABILITIES, afterBattle, auraMultiplier } from '../../app/renderer/engine/abilities.mjs';
import { Battle, weightPower } from '../../app/renderer/engine/battle.mjs';
import { TERRAIN, WEATHER } from '../../app/renderer/engine/field.mjs';
import { heldPassive, restoreHeldItem } from '../../app/renderer/engine/items.mjs';
import { maxHp, statsOf } from '../../app/renderer/engine/pokemon.mjs';
import { defaultAutoBattle } from '../../app/renderer/engine/session.mjs';

const ready = await useRealGameData();
const options = { skip: ready ? false : NEEDS_ASSETS };

const make = (slug, level, moves = [], ability = null) => settled(slug, level, moves, { ability });

/** @param {any} player @param {any} foe @param {Record<string, any>} [extra] */
const fight = (player, foe, extra = {}) =>
  new Battle({ rng: new Rng(3), player, foes: [foe], policy: defaultAutoBattle(), ...extra });

test('Protosynthesis lifts the highest stat in the sun, or on a Booster Energy it spends', options, () => {
  const tusk = make('great-tusk', 50, ['tackle']);
  const plain = fight(tusk, make('chansey', 50, ['splash']));
  const atk = plain.stat(plain.player, 'atk');

  const sunny = fight(make('great-tusk', 50, ['tackle']), make('chansey', 50, ['splash']), { weather: WEATHER.SUN });
  assert.equal(sunny.stat(sunny.player, 'atk'), Math.floor(atk * 1.3));

  const charged = make('great-tusk', 50, ['tackle']);
  charged.heldItem = 'booster-energy';
  const boosted = fight(charged, make('chansey', 50, ['splash']));
  assert.equal(boosted.stat(boosted.player, 'atk'), Math.floor(atk * 1.3));
  assert.equal(charged.heldItem, null, 'the Booster Energy is spent');
  // Spent walking in, it is still what the battle remembers going in with,
  // and so is given back when the fight is over.
  assert.equal(boosted.startItem, 'booster-energy');
  assert.equal(restoreHeldItem(charged, boosted.startItem), true);
  assert.equal(charged.heldItem, 'booster-energy');
});

test('Quark Drive works on Electric Terrain, and a Speed boost is half again', options, () => {
  const bundle = make('iron-bundle', 50, ['tackle']);
  const battle = fight(bundle, make('chansey', 50, ['splash']));
  const before = battle.stat(battle.player, 'spe');
  battle.field.setTerrain(TERRAIN.ELECTRIC, 5);
  assert.equal(battle.stat(battle.player, 'spe'), Math.floor(before * 1.5));
});

test('Protosynthesis and Quark Drive are named when the sun or the terrain sets them off, with the stat they lift, and again as they end', options, () => {
  const named = (log) => log
    .filter((entry) => entry.kind === 'ability' || entry.data?.key?.startsWith('ability.paradox.'))
    .map((entry) => `${entry.side} ${entry.data.stat ?? (entry.kind === 'ability' ? '' : 'end ') + entry.data.ability}`);
  const turnOf = (slug, move, extra = {}) => {
    const battle = fight(make(slug, 50, [move]), make('chansey', 50, ['splash']), extra);
    return { battle, log: battle.takeTurn() };
  };
  const moon = turnOf('roaring-moon', 'sunny-day');
  assert.deepEqual(named(moon.log), ['player protosynthesis', 'player atk']);
  const kinds = moon.log.map((entry) => entry.kind);
  assert.ok(kinds.indexOf('ability') > kinds.indexOf('weather'), 'after the sun comes out');
  assert.deepEqual(named(turnOf('iron-valiant', 'electric-terrain').log), ['player quark-drive', 'player atk']);
  // The wrong half of the pair leaves each of them asleep.
  assert.deepEqual(named(turnOf('iron-valiant', 'sunny-day').log), []);
  assert.deepEqual(named(turnOf('roaring-moon', 'electric-terrain').log), []);

  // Walking in under the sun; then nothing more until it goes, and the whole
  // of it again when it comes back.
  const { battle, log } = turnOf('great-tusk', 'splash', { weather: WEATHER.SUN });
  assert.deepEqual(named(log), ['player protosynthesis', 'player atk'], 'the first turn opens on it');
  assert.deepEqual(named(battle.takeTurn()), []);
  const later = [];
  battle.startWeather(WEATHER.RAIN, battle.foe, later);
  assert.deepEqual(named(later), ['player end protosynthesis']);
  assert.equal(battle.player.marks.boostStat, undefined);
  battle.startWeather(WEATHER.SUN, battle.foe, later);
  assert.deepEqual(named(later).slice(1), ['player protosynthesis', 'player atk']);
  // Called again while it shines, a Sunny Day fails and sets nothing off.
  assert.equal(battle.startWeather(WEATHER.SUN, battle.foe, later), false);
  assert.equal(named(later).length, 3);

  // The same for a sun that ran out by itself.
  const spell = fight(make('roaring-moon', 50, ['splash']), make('chansey', 50, ['splash']));
  spell.startWeather(WEATHER.SUN, spell.player, []);
  spell.field.weatherTurns = 1;
  const again = [];
  spell.tickField(again);
  assert.deepEqual(named(again), ['player end protosynthesis']);
  spell.startWeather(WEATHER.SUN, spell.player, again);
  assert.deepEqual(named(again).slice(1), ['player protosynthesis', 'player atk']);

  // Lost along with its ability, it goes without a word.
  const lost = [];
  spell.player.marks.ability = 'mummy';
  spell.settleBoosts(lost);
  assert.deepEqual(lost, []);
  assert.equal(spell.player.marks.boostStat, undefined);

  // One already running on its Booster Energy has been named for that.
  const charged = make('roaring-moon', 50, ['sunny-day']);
  charged.heldItem = 'booster-energy';
  const fed = fight(charged, make('chansey', 50, ['splash']));
  assert.deepEqual(named(fed.takeTurn()), ['player protosynthesis', 'player atk']);
  assert.deepEqual(named(fed.takeTurn()), []);

  // Kept while the sun shone and spent as it set, it is named then as well.
  const saved = make('roaring-moon', 50, ['splash']);
  saved.heldItem = 'booster-energy';
  const dusk = fight(saved, make('chansey', 50, ['splash']), { weather: WEATHER.SUN });
  dusk.takeTurn();
  dusk.startWeather(WEATHER.RAIN, dusk.foe, []);
  assert.deepEqual(named(dusk.takeTurn()), ['player protosynthesis', 'player atk']);
  assert.equal(saved.heldItem, null);
});

test('A Paradox boost lands on the stat that is highest as it starts, stages and all, and stays there', options, () => {
  const battle = fight(make('great-tusk', 50, ['splash']), make('chansey', 50, ['splash']));
  const { player } = battle;
  const plain = battle.stat(player, 'atk');
  player.stages.def = 6;
  const def = battle.stat(player, 'def');
  battle.startWeather(WEATHER.SUN, player, []);
  assert.equal(battle.stat(player, 'def'), Math.floor(def * 1.3), 'the raised Defense, not the Attack');
  assert.equal(battle.stat(player, 'atk'), plain);
  // Lowered again it still holds on to it, until the sun has gone and come back.
  player.stages.def = 0;
  assert.equal(battle.stat(player, 'atk'), plain);
  battle.startWeather(WEATHER.RAIN, player, []);
  battle.startWeather(WEATHER.SUN, player, []);
  assert.equal(battle.stat(player, 'atk'), Math.floor(plain * 1.3));

  // On a Booster Energy the same, and a sun coming out over it changes nothing.
  const charged = make('great-tusk', 50, ['splash']);
  charged.heldItem = 'booster-energy';
  const fed = fight(charged, make('chansey', 50, ['splash']));
  assert.equal(fed.player.marks.boostStat, 'atk');
  fed.player.stages.def = 6;
  fed.startWeather(WEATHER.SUN, fed.player, []);
  assert.equal(fed.player.marks.boostStat, 'atk');
});

test('Stance Change draws the blade to strike', options, () => {
  const aegislash = make('aegislash', 50, ['iron-head'], 'stance-change');
  const battle = fight(aegislash, make('chansey', 80, ['splash']));
  assert.equal(battle.player.marks.forme ?? null, null, 'it walks in guarding');
  const guarding = battle.stat(battle.player, 'atk');
  const log = battle.takeTurn();
  assert.equal(battle.player.marks.forme, 'aegislash-blade');
  assert.ok(battle.stat(battle.player, 'atk') > guarding * 2);
  // The stance is taken before the move is announced, as the games show it.
  const mine = log.map((entry, index) => ({ ...entry, index })).filter((entry) => entry.side === 'player');
  const changed = mine.find((entry) => entry.kind === 'ability')?.index ?? Infinity;
  const used = mine.find((entry) => entry.kind === 'move')?.index ?? -1;
  assert.ok(changed < used, `ability at ${changed}, move at ${used}`);
});

test('Hunger Switch turns Morpeko every turn, and its Aura Wheel with it', options, () => {
  const morpeko = make('morpeko', 50, ['aura-wheel'], 'hunger-switch');
  // Something that will still be standing after two turns of it.
  const battle = fight(morpeko, make('blissey', 100, ['splash']));
  battle.takeTurn();
  assert.equal(battle.player.marks.forme, 'morpeko-hangry');
  assert.equal(battle.effectiveMove(battle.player, battle.foe, moveOf('aura-wheel')).type, 'dark');
  battle.takeTurn();
  assert.equal(battle.player.marks.forme ?? null, null);
  assert.equal(battle.effectiveMove(battle.player, battle.foe, moveOf('aura-wheel')).type, 'electric');
});

test('Imposter walks in as whatever it faces', options, () => {
  const ditto = make('ditto', 50, ['transform'], 'imposter');
  const foe = make('charizard', 50, ['flamethrower', 'air-slash']);
  const battle = fight(ditto, foe);
  assert.deepEqual(battle.typesOf(battle.player), ['fire', 'flying']);
  assert.deepEqual(battle.movesOf(battle.player).map((slot) => slot.move), ['flamethrower', 'air-slash']);
  assert.ok(battle.movesOf(battle.player).every((slot) => slot.pp <= 5));
  assert.equal(battle.stat(battle.player, 'spa'), battle.stat(battle.foe, 'spa'));
  assert.equal(battle.player.pokemon.moves[0].move, 'transform', 'its own moves are untouched');

  // And a Ditto without it can use Transform itself.
  const plainDitto = make('ditto', 50, ['transform'], 'limber');
  const manual = fight(plainDitto, make('charizard', 50, ['splash']));
  manual.takeTurn();
  assert.deepEqual(manual.typesOf(manual.player), ['fire', 'flying']);
});

test('Imposter takes the shape of each Pokémon a trainer sends out', options, () => {
  const ditto = make('ditto', 50, ['transform'], 'imposter');
  // What it copies is what it fights with: a Tackle, against one hit point.
  const first = make('rattata', 5, ['tackle']);
  first.hp = 1;
  const battle = fight(ditto, first, { foes: [first, make('charizard', 50, ['flamethrower', 'air-slash'])], trainerBattle: true });
  assert.deepEqual(battle.typesOf(battle.player), ['normal']);

  let log = [];
  for (let turn = 0; turn < 3 && battle.foe?.pokemon.speciesId !== speciesIdBySlug('charizard'); turn++) log = battle.takeTurn();
  const sent = log.findIndex((entry) => entry.kind === 'sendOut');
  assert.ok(sent >= 0, 'the second one came out');
  assert.deepEqual(log.slice(sent + 1).map((entry) => entry.kind).slice(0, 2), ['ability', 'transformed']);
  assert.deepEqual(battle.typesOf(battle.player), ['fire', 'flying']);
  assert.deepEqual(battle.movesOf(battle.player).map((slot) => slot.move), ['flamethrower', 'air-slash']);
  assert.equal(battle.stat(battle.player, 'spa'), battle.stat(battle.foe, 'spa'));

  // A Ditto with no Imposter keeps whatever shape it took.
  const plain = fight(make('ditto', 50, ['transform'], 'limber'), first, {
    foes: [make('rattata', 5, ['tackle']), make('charizard', 50, ['splash'])],
    trainerBattle: true,
  });
  plain.foe.pokemon.hp = 1;
  for (let turn = 0; turn < 3 && plain.foe?.pokemon.speciesId !== speciesIdBySlug('charizard'); turn++) plain.takeTurn();
  assert.equal(plain.foe?.pokemon.speciesId, speciesIdBySlug('charizard'));
  assert.deepEqual(plain.typesOf(plain.player), ['normal']);
});

test('a Mummy passes itself on at a touch', options, () => {
  const cofagrigus = make('cofagrigus', 60, ['splash'], 'mummy');
  const attacker = make('machamp', 30, ['bite'], 'guts');
  const battle = new Battle({ rng: new Rng(3), player: attacker, foes: [cofagrigus], policy: defaultAutoBattle() });
  battle.takeTurn();
  assert.equal(battle.abilitySlugOf(battle.player), 'mummy');
  assert.equal(attacker.ability, 'guts', 'only for the battle');
});

test('Neutralizing Gas quiets the ability across from it', options, () => {
  const weezing = make('weezing', 50, ['splash'], 'neutralizing-gas');
  const gyarados = make('gyarados', 50, ['splash'], 'intimidate');
  const battle = fight(weezing, gyarados);
  assert.equal(battle.player.stages.atk ?? 0, 0, 'no Intimidate');
  assert.equal(battle.abilityOf(battle.foe), null);
});

test('the auras lift a type for everyone, and Aura Break turns them round', options, () => {
  assert.equal(auraMultiplier([ABILITIES['fairy-aura'], null], { type: 'fairy' }), 4 / 3);
  assert.equal(auraMultiplier([ABILITIES['fairy-aura'], null], { type: 'dark' }), 1);
  assert.equal(auraMultiplier([ABILITIES['dark-aura'], ABILITIES['aura-break']], { type: 'dark' }), 0.75);
});

test('a Klutz carries its item for nothing', options, () => {
  const lopunny = make('lopunny', 50, [], 'klutz');
  lopunny.heldItem = 'life-orb';
  assert.equal(heldPassive(lopunny, 'damage'), null);
  lopunny.ability = 'cute-charm';
  assert.ok(heldPassive(lopunny, 'damage'));
});

test('Natural Cure and Regenerator do their work as the battle ends', options, () => {
  const chansey = make('chansey', 50, [], 'natural-cure');
  chansey.status = 'psn';
  assert.equal(afterBattle(chansey, maxHp(chansey)), 'cured');
  assert.equal(chansey.status, null);

  const slowbro = make('slowbro', 50, [], 'regenerator');
  slowbro.hp = 1;
  afterBattle(slowbro, maxHp(slowbro));
  assert.equal(slowbro.hp, 1 + Math.floor(maxHp(slowbro) / 3));
  assert.ok(statsOf(slowbro).hp > 0);
});

test('a weight move weighs, and so do Heavy Metal, Light Metal and a Float Stone', options, () => {
  // Low Kick by the target's weight: a 90.5 kg Charizard takes the 80.
  assert.equal(weightPower(moveOf('low-kick'), 100, 905), 80);
  assert.equal(weightPower(moveOf('grass-knot'), 100, 50), 20);
  // Heavy Slam by how many times over: five times is the most there is.
  assert.equal(weightPower(moveOf('heavy-slam'), 1000, 200), 120);
  assert.equal(weightPower(moveOf('heat-crash'), 300, 200), 40);
  assert.equal(weightPower(moveOf('tackle'), 300, 200), null);

  const steelix = make('steelix', 50, ['heavy-slam'], 'sturdy');
  const battle = fight(steelix, make('pikachu', 50, ['splash']));
  const plain = battle.weightOf(battle.player);
  battle.player.marks.ability = 'heavy-metal';
  assert.equal(battle.weightOf(battle.player), plain * 2);
  battle.player.marks.ability = 'light-metal';
  assert.equal(battle.weightOf(battle.player), plain / 2);
  battle.player.marks.ability = null;
  steelix.heldItem = 'float-stone';
  assert.equal(battle.weightOf(battle.player), plain / 2);
  assert.equal(battle.effectiveMove(battle.player, battle.foe, moveOf('heavy-slam')).power, 120);
});

test('Frisk reads what the other side holds', options, () => {
  const foe = make('pikachu', 50, ['splash']);
  foe.heldItem = 'light-ball';
  const battle = fight(make('banette', 50, ['splash'], 'frisk'), foe);
  const log = battle.makeLog();
  battle.enter(battle.player, log);
  assert.ok(log.some((entry) => entry.kind === 'frisked' && entry.data.item === 'light-ball'));
});

test("a critical hit is counted for a Farfetch'd", options, () => {
  const battle = fight(make('farfetchd-galar', 50, ['leaf-blade']), make('chansey', 90, ['splash']));
  // Three stages is a sure critical hit, so the count does not wait on luck.
  battle.player.marks.critStages = 3;
  battle.takeTurn();
  assert.ok((battle.player.marks.crits ?? 0) >= 1);
});

test('a Ruin ability says so as its holder comes out, weighs on the other side, and spares a holder of the same', options, () => {
  const battle = fight(make('wo-chien', 50, ['tackle'], 'tablets-of-ruin'), make('chansey', 50, ['splash']));
  const mine = battle.opening.filter((entry) => entry.side === 'player');
  assert.deepEqual(mine.map((entry) => entry.kind), ['ability', 'message']);
  assert.equal(mine[1].data.key, 'ability.ruin');
  assert.equal(mine[1].data.stat, 'atk');
  assert.equal(mine[1].data.ability, 'tablets-of-ruin');
  assert.equal(battle.ruinFactor(battle.foe, 'atk'), 0.75, 'the other side is weakened');
  assert.equal(battle.ruinFactor(battle.player, 'atk'), 1, 'its holder is not');

  const both = fight(make('wo-chien', 50, ['tackle'], 'tablets-of-ruin'), make('wo-chien', 50, ['tackle'], 'tablets-of-ruin'));
  assert.equal(both.ruinFactor(both.foe, 'atk'), 1, 'two Tablets of Ruin leave each other be');
  assert.equal(both.ruinFactor(both.player, 'atk'), 1);

  // It is in the stat itself: a Vessel of Ruin across takes a quarter off the
  // Special Attack, and none off the Pokémon carrying it.
  const before = fight(make('pikachu', 50, ['tackle'], 'static'), make('geodude', 50, ['defense-curl'], 'sturdy'));
  const ruined = fight(make('pikachu', 50, ['tackle'], 'static'), make('geodude', 50, ['defense-curl'], 'vessel-of-ruin'));
  assert.equal(ruined.stat(ruined.player, 'spa'), Math.floor(before.stat(before.player, 'spa') * 0.75));
  assert.equal(ruined.stat(ruined.foe, 'spa'), before.stat(before.foe, 'spa'));
});

test('a Reckless powers up a move that crashes as well as one that recoils', options, () => {
  const power = (/** @type {string} */ slug) => ABILITIES.reckless.power?.(/** @type {any} */ ({}), moveOf(slug), 1);
  assert.equal(power('double-edge'), 1.2);
  assert.equal(power('high-jump-kick'), 1.2);
  assert.equal(power('tackle'), 1);
});
