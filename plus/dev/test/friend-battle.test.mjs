/**
 * Battles between friends: both sides under the same rules, and both windows
 * showing the same fight.
 */
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';

import { Battle } from '../../app/renderer/engine/battle.mjs';
import { createPokemon } from '../../app/renderer/engine/pokemon.mjs';
import { Rng } from '../../app/renderer/core/rng.mjs';
import { friendlyView } from '../../app/renderer/scenes/battle.mjs';
import { AUTO_ATTACK, choosesMega, chosenSlot, FRIENDLY_MEGA, FRIENDLY_MEGA_AUTO, FRIENDLY_MOVE } from '../../app/shared/friendly.mjs';
import { NEEDS_ASSETS, useRealGameData } from './helpers/data.mjs';

const ready = await useRealGameData();
const options = { skip: ready ? false : NEEDS_ASSETS };

const AUTO = [AUTO_ATTACK, AUTO_ATTACK];

/** @param {number} id @param {string[]} moves @param {Record<string, any>} [more] */
function fighter(id, moves, more = {}) {
  const pokemon = createPokemon(new Rng(id), id, 50);
  pokemon.moves = moves.map((move) => ({ move, pp: 20 }));
  return Object.assign(pokemon, { nature: 'hardy', heldItem: null }, more);
}

/** @param {any[]} host @param {any[]} guest @param {number} [seed] */
function friendly(host, guest, seed = 1) {
  return new Battle({
    rng: new Rng(seed), player: host[0], friendlyBench: host.slice(1), foes: guest, policy: null, trainerBattle: true,
  });
}

test('a hit costs the host what it costs the guest', options, () => {
  const hurt = [0, 0];
  for (let seed = 1; seed <= 40; seed++) {
    const battle = friendly([fighter(143, ['swift'])], [fighter(143, ['swift'])], seed);
    const before = [battle.player.pokemon.hp, battle.foe.pokemon.hp];
    battle.takeTurn(AUTO);
    hurt[0] += before[0] - battle.player.pokemon.hp;
    hurt[1] += before[1] - battle.foe.pokemon.hp;
  }
  assert.ok(Math.abs(hurt[0] / hurt[1] - 1) < 0.1, `host ${hurt[0]}, guest ${hurt[1]}`);
});

test('nobody grows in a battle between friends', options, () => {
  const host = fighter(6, ['flamethrower']);
  const before = JSON.stringify([host.experience, host.evs]);
  const battle = friendly([host], [fighter(113, ['splash'], { hp: 1 })]);
  battle.takeTurn(AUTO);
  assert.equal(battle.outcome, 'won');
  assert.equal(JSON.stringify([host.experience, host.evs]), before);
});

test('a double knock-out is won by whoever has another to send', options, () => {
  const blast = () => fighter(101, ['explosion'], { ability: 'static' });
  const rest = () => fighter(9, ['surf']);
  const hostLeft = friendly([blast(), rest()], [fighter(10, ['splash'], { hp: 1 })]);
  hostLeft.takeTurn(AUTO);
  assert.equal(hostLeft.outcome, 'won');
  const guestLeft = friendly([fighter(10, ['splash'], { hp: 1 })], [blast(), rest()]);
  guestLeft.takeTurn(AUTO);
  assert.equal(guestLeft.outcome, 'lost');
});

test('a hand-picked switch takes a primal weather away with its caller', options, () => {
  const host = [fighter(382, ['surf'], { heldItem: 'blue-orb' }), fighter(143, ['tackle'])];
  const battle = friendly(host, [fighter(143, ['tackle'])]);
  assert.equal(battle.field.primal, true);
  const log = battle.takeTurn([1, AUTO_ATTACK]);
  assert.equal(log.find((entry) => entry.kind === 'sendOut').field.weather, null);
});

test('a Beat Up brings the whole party in, on either side', options, () => {
  const party = () => [fighter(461, ['beat-up']), fighter(9, ['surf']), fighter(6, ['flamethrower'])];
  for (const side of [0, 1]) {
    const wall = [fighter(143, ['splash'])];
    const battle = side === 0 ? friendly(party(), wall) : friendly(wall, party());
    const combatant = side === 0 ? battle.player : battle.foe;
    assert.equal(battle.beatUpParty(combatant).length, 3);
  }
});

test('the guest\'s window reads the fight from its own side', options, () => {
  const build = () => friendly([fighter(6, ['flamethrower'])], [fighter(143, ['body-slam'])], 9);
  const plain = build().takeTurn(AUTO);
  const guest = friendlyView(build(), true);
  assert.equal(guest.player.pokemon.speciesId, 143);
  const turned = guest.takeTurn(AUTO);
  assert.equal(turned.length, plain.length);
  for (const [index, entry] of turned.entries()) {
    const own = plain[index];
    if (own.side) assert.notEqual(entry.side, own.side);
    assert.deepEqual(entry.hp, { player: own.hp.foe, foe: own.hp.player });
    assert.deepEqual(entry.statuses, { player: own.statuses.foe, foe: own.statuses.player });
    assert.deepEqual(entry.dolls, { player: own.dolls.foe, foe: own.dolls.player });
  }
  // The host's is the engine as it stands.
  const engine = build();
  assert.equal(friendlyView(engine, false), engine);
});

test('a turn\'s choice reads back as the slot and the Mega Evolution it was', () => {
  assert.deepEqual([AUTO_ATTACK, 0, 5, FRIENDLY_MEGA_AUTO, FRIENDLY_MOVE + 4].map(chosenSlot), [-1, -1, -1, -1, -1]);
  assert.deepEqual([FRIENDLY_MOVE + 2, FRIENDLY_MEGA + 3].map(chosenSlot), [2, 3]);
  assert.deepEqual([AUTO_ATTACK, FRIENDLY_MOVE, FRIENDLY_MEGA, FRIENDLY_MEGA_AUTO].map(choosesMega), [false, false, true, true]);
});

test('every line the friend room shows has a key, in every language', () => {
  const root = new URL('../../', import.meta.url);
  const read = (path) => readFileSync(new URL(path, root), 'utf8');
  const sheets = readdirSync(new URL('data/authored/i18n/', root)).filter((file) => file !== 'languages.json')
    .map((file) => [file, JSON.parse(read(`data/authored/i18n/${file}`))]);
  const korean = sheets.find(([file]) => file === 'ko.json')[1];
  const keys = new Map(Object.entries(korean).filter(([key]) => key.startsWith('friends.text.')).map(([key, text]) => [text, key]));
  const sources = ['app/renderer/friends.mjs', 'app/main/friends.mjs', 'app/main/ipc.mjs', 'app/main/save.mjs'].map(read).join('\n');
  for (const [, line] of sources.matchAll(/'([^'\n]*[가-힣][^'\n]*)'/g)) {
    const key = keys.get(line);
    assert.ok(key, line);
    for (const [file, sheet] of sheets) assert.ok(sheet[key], `${key} in ${file}`);
  }
});
