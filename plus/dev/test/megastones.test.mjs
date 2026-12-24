/**
 * Mega Stones outside Mega Evolution itself: who in the League is handed one,
 * and what the moves and abilities that take, swap, give and throw a held
 * item make of it. A stone is locked to the species it Mega Evolves, in both
 * directions — it cannot be taken from one or handed to one — and is an
 * ordinary item in anybody else's hands.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { NEEDS_ASSETS, useRealGameData } from './helpers/data.mjs';
import { Rng } from '../../app/renderer/core/rng.mjs';
import { gameData, moveOf, speciesIdBySlug } from '../../app/renderer/core/data.mjs';
import { Battle } from '../../app/renderer/engine/battle.mjs';
import { evolveToLevel, stoneMegaForms } from '../../app/renderer/engine/encounter.mjs';
import { failsBeforeUse, variablePower } from '../../app/renderer/engine/moveeffects.mjs';
import { createPokemon, maxHp, setMove } from '../../app/renderer/engine/pokemon.mjs';
import { defaultAutoBattle, Session } from '../../app/renderer/engine/session.mjs';
import { leaderParty, MEGA_LEADER_BADGES } from '../../app/renderer/scenes/fieldevents.mjs';
import { buildParty } from '../../app/renderer/scenes/league.mjs';

const ready = await useRealGameData();
const options = { skip: ready ? false : NEEDS_ASSETS };

const STONE = 'charizardite-x';

/** The rosters as they ship; the test helper leaves them out of the game data. */
const leagues = JSON.parse(readFileSync(new URL('../../data/authored/leagues.json', import.meta.url), 'utf8')).leagues;
const leaders = JSON.parse(readFileSync(new URL('../../data/authored/leaders.json', import.meta.url), 'utf8')).leaders;

/** @param {string} slug @param {string[]} moves @param {string|null} [heldItem] @param {string} [ability] */
function make(slug, moves, heldItem = null, ability = 'no-ability') {
  const pokemon = createPokemon(new Rng(1), /** @type {number} */ (speciesIdBySlug(slug)), 60, { ivFloor: 31, shiny: false });
  pokemon.nature = 'hardy';
  pokemon.moves = [];
  moves.forEach((move, index) => setMove(pokemon, index, move));
  pokemon.heldItem = heldItem;
  pokemon.ability = ability;
  pokemon.hp = maxHp(pokemon);
  return pokemon;
}

/** One turn of the player's only move at a foe that does nothing but stand there. */
function turn(player, foe) {
  const battle = new Battle({ rng: new Rng(11), player, foes: [foe], policy: defaultAutoBattle() });
  battle.takeTurn();
  return battle;
}

const idle = ['defense-curl'];

// ------------------------------------------------------------- the League

test('the League Mega Evolves its ace, or nobody', options, () => {
  const stones = new Set(Object.values(gameData().species).flatMap((entry) => stoneMegaForms(entry.id).map((form) => form.megaStone)));
  const session = new Session({ slot: 0, save: { seed: 5, party: { active: make('snorlax', idle), box: [] } } });
  let withStone = 0;
  let without = 0;
  for (const league of leagues) {
    for (const trainer of [...league.eliteFour, ...(league.alternates ?? []), league.champion]) {
      for (const hard of [false, true]) {
        const party = buildParty(session, trainer, 74, hard);
        const ace = party[party.length - 1];
        const forms = stoneMegaForms(ace.speciesId);
        assert.ok(party.slice(0, -1).every((pokemon) => !stones.has(pokemon.heldItem)), `${trainer.id}: only the ace may hold a stone`);
        if (forms.length) {
          assert.ok(forms.some((form) => form.megaStone === ace.heldItem), `${trainer.id}: the ace holds its own stone`);
          withStone++;
        } else {
          assert.equal(ace.heldItem, 'sitrus-berry', `${trainer.id}: an ace with no Mega form keeps its berry`);
          without++;
        }
      }
    }
  }
  assert.ok(withStone > 0 && without > 0);
});

test('a late gym leader Mega Evolves the last Pokémon, and an early one nobody', options, () => {
  const stones = new Set(Object.values(gameData().species).flatMap((entry) => stoneMegaForms(entry.id).map((form) => form.megaStone)));
  // A Pokémon with a stone never grows out of it on the way to a leader's level.
  for (const entry of Object.values(gameData().species)) {
    if (stoneMegaForms(entry.id).length) assert.equal(evolveToLevel(entry.id, 80), entry.id, entry.slug);
  }
  for (let seed = 1; seed <= 12; seed++) {
    for (const leader of leaders) {
      for (const badges of [MEGA_LEADER_BADGES - 1, MEGA_LEADER_BADGES, 7]) {
        const session = new Session({ slot: 0, save: { seed, party: { active: make('snorlax', idle), box: [] } } });
        session.badges = Array.from({ length: badges }, (_, index) => `badge-${index}`);
        const party = leaderParty(session, leader);
        assert.equal(new Set(party.map((pokemon) => pokemon.speciesId)).size, party.length, `${leader.id}: nobody twice`);
        const holders = party.filter((pokemon) => stones.has(pokemon.heldItem));
        if (badges < MEGA_LEADER_BADGES) {
          assert.equal(holders.length, 0, leader.id);
          continue;
        }
        const ace = party[party.length - 1];
        assert.deepEqual(holders, [ace], `${leader.id}: the ace and nobody else`);
        assert.ok(stoneMegaForms(ace.speciesId).some((form) => form.megaStone === ace.heldItem), leader.id);
      }
    }
  }
});

// ------------------------------------------- a stone in its own species' hands

test('nothing takes a Mega Stone off the species it is for', options, () => {
  for (const move of ['knock-off', 'thief', 'covet', 'trick', 'switcheroo', 'corrosive-gas', 'incinerate']) {
    const player = make('snorlax', [move]);
    const foe = make('charizard', idle, STONE);
    turn(player, foe);
    assert.equal(foe.heldItem, STONE, move);
    assert.equal(player.heldItem, null, move);
  }
  const thief = make('snorlax', ['tackle'], null, 'magician');
  const struck = make('charizard', idle, STONE);
  turn(thief, struck);
  assert.equal(struck.heldItem, STONE, 'magician');
  assert.equal(thief.heldItem, null, 'magician');

  const toucher = make('charizard', ['tackle'], STONE);
  const pickpocket = make('snorlax', idle, null, 'pickpocket');
  turn(toucher, pickpocket);
  assert.equal(toucher.heldItem, STONE, 'pickpocket');
  assert.equal(pickpocket.heldItem, null, 'pickpocket');
});

test('its own species cannot throw, give or swap a Mega Stone away, Mega Evolved or not', options, () => {
  for (const mega of [false, true]) {
    for (const move of ['fling', 'bestow', 'trick', 'switcheroo']) {
      const player = make('charizard', [move], STONE);
      const foe = make('snorlax', idle);
      const battle = new Battle({ rng: new Rng(11), player, foes: [foe], policy: defaultAutoBattle(), megaRing: mega });
      if (mega) assert.ok(battle.megaEvolve(battle.player, []));
      battle.takeTurn();
      assert.equal(player.heldItem, STONE, move);
      assert.equal(foe.heldItem, null, move);
    }
  }
});

test('Knock Off hits harder only for a Mega Stone it can take', options, () => {
  const power = (foe) => {
    const battle = new Battle({ rng: new Rng(11), player: make('snorlax', ['knock-off']), foes: [foe], policy: defaultAutoBattle() });
    return variablePower(battle, battle.player, battle.foe, moveOf('knock-off'));
  };
  assert.equal(power(make('charizard', idle, STONE)), 65);
  assert.equal(power(make('snorlax', idle, STONE)), 97, 'half as much again of 65, rounded down');
});

// ------------------------------------------------ a stone in anybody else's

test('a Mega Stone its holder has no use for is taken like any item', options, () => {
  for (const move of ['knock-off', 'corrosive-gas']) {
    const foe = make('snorlax', idle, STONE);
    turn(make('snorlax', [move]), foe);
    assert.equal(foe.heldItem, null, move);
  }
  for (const move of ['thief', 'covet', 'trick', 'switcheroo']) {
    const player = make('snorlax', [move]);
    const foe = make('snorlax', idle, STONE);
    turn(player, foe);
    assert.equal(player.heldItem, STONE, move);
    assert.equal(foe.heldItem, null, move);
  }
  const thief = make('snorlax', ['tackle'], null, 'magician');
  turn(thief, make('snorlax', idle, STONE));
  assert.equal(thief.heldItem, STONE, 'magician');

  const giver = make('snorlax', ['bestow'], STONE);
  const given = make('snorlax', idle);
  turn(giver, given);
  assert.equal(given.heldItem, STONE, 'bestow');
});

test('a Mega Stone never reaches the species it is for by a move or an ability', options, () => {
  for (const move of ['thief', 'covet', 'trick', 'switcheroo']) {
    const player = make('charizard', [move]);
    const foe = make('snorlax', idle, STONE);
    turn(player, foe);
    assert.equal(player.heldItem, null, move);
    assert.equal(foe.heldItem, STONE, move);
  }
  for (const move of ['bestow', 'trick', 'switcheroo']) {
    const player = make('snorlax', [move], STONE);
    const foe = make('charizard', idle);
    turn(player, foe);
    assert.equal(player.heldItem, STONE, move);
    assert.equal(foe.heldItem, null, move);
  }
  const thief = make('charizard', ['tackle'], null, 'magician');
  turn(thief, make('snorlax', idle, STONE));
  assert.equal(thief.heldItem, null, 'magician');
});

test('a Mega Stone thrown by anybody else hits for 80', options, () => {
  const player = make('snorlax', ['fling'], STONE);
  const foe = make('blissey', idle);
  const battle = new Battle({ rng: new Rng(11), player, foes: [foe], policy: defaultAutoBattle() });
  const fling = moveOf('fling');
  assert.equal(variablePower(battle, battle.player, battle.foe, fling), 80);
  assert.equal(failsBeforeUse(battle, battle.player, battle.foe, fling, 'fling'), false);
  battle.takeTurn();
  assert.equal(player.heldItem, null);
  assert.ok(foe.hp < maxHp(foe));
});

test('Embargo, Magic Room and Klutz leave Mega Evolution alone', options, () => {
  const start = (ability) => new Battle({
    rng: new Rng(11), player: make('charizard', idle, STONE, ability), foes: [make('snorlax', idle)], policy: defaultAutoBattle(), megaRing: true,
  });
  const embargoed = start('blaze');
  embargoed.player.volatile.embargo = 5;
  const roomed = start('blaze');
  roomed.field.magicRoom = 5;
  for (const battle of [embargoed, roomed, start('klutz')]) {
    battle.syncSuppression();
    assert.ok(battle.megaEvolve(battle.player, []));
  }
});

// ------------------------------------------------------------ Sticky Hold

test('a Sticky Hold keeps its item from every move, unless a Mold Breaker uses it', options, () => {
  for (const [move, item] of [
    ['knock-off', 'leftovers'], ['corrosive-gas', 'leftovers'], ['thief', 'leftovers'], ['trick', 'leftovers'],
    ['incinerate', 'cheri-berry'], ['pluck', 'cheri-berry'],
  ]) {
    const holder = make('snorlax', idle, item, 'sticky-hold');
    turn(make('snorlax', [move]), holder);
    assert.equal(holder.heldItem, item, move);

    const broken = make('snorlax', idle, item, 'sticky-hold');
    turn(make('snorlax', [move], null, 'mold-breaker'), broken);
    assert.equal(broken.heldItem, null, `${move} from a Mold Breaker`);
  }
  // It holds on to the item, but the hit is the harder one all the same.
  const battle = new Battle({
    rng: new Rng(11), player: make('snorlax', ['knock-off']), foes: [make('snorlax', idle, 'leftovers', 'sticky-hold')], policy: defaultAutoBattle(),
  });
  assert.equal(variablePower(battle, battle.player, battle.foe, moveOf('knock-off')), 97);
});
