/**
 * The legendaries' shapes: the ones a held item gives, the ones a battle
 * opens in, and the ones a key item from the bag steps through.
 */
import test from 'node:test';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

import { NEEDS_ASSETS, useRealGameData } from './helpers/data.mjs';
import { Rng } from '../../app/renderer/core/rng.mjs';
import { gameData, moveOf, speciesIdBySlug } from '../../app/renderer/core/data.mjs';
import { abilityName } from '../../app/renderer/engine/abilities.mjs';
import { Battle, choosePolicyMove } from '../../app/renderer/engine/battle.mjs';
import { WEATHER } from '../../app/renderer/engine/field.mjs';
import {
  settleForme,
  signatureItems,
  standingForme,
  standingTypes,
  useFormeItem,
} from '../../app/renderer/engine/forms.mjs';
import {
  COLLECTION_FIND_CHANCE,
  FIRST_RUN_SIGNATURE_FIND_CHANCE,
  itemActions,
  signatureFind,
  SIGNATURE_FIND_CHANCE,
  useItem,
} from '../../app/renderer/engine/items.mjs';
import { createPokemon, maxHp, setMove } from '../../app/renderer/engine/pokemon.mjs';
import { defaultAutoBattle, Session } from '../../app/renderer/engine/session.mjs';

const ready = await useRealGameData();
const options = { skip: ready ? false : NEEDS_ASSETS };

/** @param {string} slug @param {number} [level] @param {string[]} [moves] */
function make(slug, level = 60, moves = []) {
  const pokemon = createPokemon(new Rng(1), /** @type {number} */ (speciesIdBySlug(slug)), level, { ivFloor: 31 });
  pokemon.heldItem = null;
  settleForme(pokemon);
  if (moves.length) {
    pokemon.moves = [];
    moves.forEach((move, index) => setMove(pokemon, index, move));
  }
  pokemon.hp = maxHp(pokemon);
  return pokemon;
}

/** @param {any} player @param {Record<string, any>} [extra] */
function fight(player, extra = {}) {
  return new Battle({
    rng: new Rng(3),
    player,
    foes: [make('geodude', 20, ['defense-curl'])],
    policy: defaultAutoBattle(),
    ...extra,
  });
}

/** @param {Record<string, number>} bag @param {any} active */
function fakeSession(bag, active) {
  return /** @type {any} */ ({
    bag,
    active,
    box: [],
    rng: { chance: () => true, pick: (list) => list[0] },
    countOf: (slug) => bag[slug] ?? 0,
    removeItem: (slug) => {
      bag[slug] -= 1;
    },
  });
}

test('Terapagos has no Terastal formes, and the Tera Orb is not in the game', options, () => {
  const terapagos = make('terapagos', 60, ['tera-starstorm']);
  assert.deepEqual(gameData().species[String(terapagos.speciesId)].forms ?? [], []);
  assert.equal(gameData().items['tera-orb'], undefined);

  const battle = fight(terapagos, { weather: WEATHER.RAIN });
  assert.equal(battle.player.marks.forme ?? null, null, 'Tera Shift changes nothing');
  assert.equal(abilityName(terapagos), 'tera-shift');
  assert.equal(battle.field.weather, WEATHER.RAIN);
  assert.equal(battle.effectiveMove(battle.player, battle.foe, moveOf('tera-starstorm')).type, 'normal');

  // A save from before they went takes the forme off on the way in.
  const worn = make('terapagos');
  worn.forme = 'terapagos-stellar';
  settleForme(worn);
  assert.equal('forme' in worn, false);
});

test('a save carrying a Tera Orb loses it, from the bag and from the Terapagos holding it', options, () => {
  const terapagos = make('terapagos');
  terapagos.heldItem = 'tera-orb';
  terapagos.forme = 'terapagos-terastal';
  const kyogre = make('kyogre');
  kyogre.heldItem = 'blue-orb';
  const session = new Session({
    slot: 0,
    save: { seed: 1, party: { active: terapagos, box: [kyogre] }, bag: { 'tera-orb': 1, potion: 2 } },
  });
  assert.equal(session.active.heldItem, null);
  assert.equal('forme' in session.active, false);
  assert.equal(/** @type {any} */ (session.box[0]).heldItem, 'blue-orb', 'an item the game carries stays held');
  assert.deepEqual(session.bag, { potion: 2 });
});

test('a Primal orb, a rusted sword, a Z crystal take hold only in battle', options, () => {
  const kyogre = make('kyogre');
  kyogre.heldItem = 'blue-orb';
  settleForme(kyogre);
  assert.equal(standingForme(kyogre), null, 'not Primal on the road');
  const battle = fight(kyogre);
  assert.equal(battle.player.marks.forme, 'kyogre-primal');
  assert.equal(battle.field.weather, WEATHER.RAIN, 'Primordial Sea');
  settleForme(kyogre);
  assert.equal(kyogre.forme, undefined);

  const zacian = make('zacian');
  zacian.heldItem = 'rusted-sword';
  assert.equal(fight(zacian).player.marks.forme, 'zacian-crowned');

  // Crowned, its Iron Head is announced as the Behemoth Blade it is, and
  // the PP still comes off the Iron Head.
  for (const [slug, item, move] of [['zacian', 'rusted-sword', 'behemoth-blade'], ['zamazenta', 'rusted-shield', 'behemoth-bash']]) {
    const crowned = make(slug, 60, ['iron-head']);
    crowned.heldItem = item;
    const battle = fight(crowned, { foes: [make('snorlax', 80, ['splash'])] });
    const log = battle.takeTurn();
    assert.deepEqual(
      log.filter((entry) => entry.kind === 'move' && entry.side === 'player').map((entry) => entry.data.move),
      [move],
    );
    assert.equal(crowned.moves[0].move, 'iron-head');
    assert.equal(crowned.moves[0].pp, (moveOf('iron-head')?.pp ?? 0) - 1);
  }
  const plain = make('zacian', 60, ['iron-head']);
  const uncrowned = fight(plain, { foes: [make('snorlax', 80, ['splash'])] }).takeTurn();
  assert.equal(uncrowned.find((entry) => entry.kind === 'move' && entry.side === 'player')?.data.move, 'iron-head');

  // Ultra Burst needs a fused Necrozma first.
  const necrozma = make('necrozma');
  necrozma.heldItem = 'ultranecrozium-z--held';
  assert.notEqual(fight(necrozma).player.marks.forme, 'necrozma-ultra');
  settleForme(necrozma);
  assert.equal(useFormeItem(necrozma, 'n-solarizer--merge'), 'necrozma-dusk');
  assert.equal(fight(necrozma).player.marks.forme, 'necrozma-ultra');
  settleForme(necrozma);
  assert.equal(necrozma.forme, 'necrozma-dusk', 'and fused still, once the battle lets go');
});

test('a held crystal, plate, memory or drive is a shape worn everywhere', options, () => {
  const dialga = make('dialga');
  dialga.heldItem = 'adamant-crystal';
  settleForme(dialga);
  assert.equal(dialga.forme, 'dialga-origin');

  const arceus = make('arceus', 60, ['judgment']);
  arceus.heldItem = 'flame-plate';
  settleForme(arceus);
  assert.deepEqual(standingTypes(arceus), ['fire']);
  const battle = fight(arceus);
  assert.deepEqual(battle.typesOf(battle.player), ['fire']);
  assert.equal(battle.effectiveMove(battle.player, battle.foe, moveOf('judgment')).type, 'fire');

  const silvally = make('silvally', 60, ['multi-attack']);
  silvally.heldItem = 'water-memory';
  settleForme(silvally);
  assert.deepEqual(standingTypes(silvally), ['water']);

  const genesect = make('genesect', 60, ['techno-blast']);
  genesect.heldItem = 'chill-drive';
  settleForme(genesect);
  const drive = fight(genesect);
  assert.equal(drive.effectiveMove(drive.player, drive.foe, moveOf('techno-blast')).type, 'ice');
  assert.deepEqual(drive.typesOf(drive.player), ['bug', 'steel'], 'a drive changes the move, not the Pokémon');
});

test('the auto battle weighs a Judgment or a Multi-Attack as the type it leaves as', options, () => {
  const pick = (/** @type {any} */ player, /** @type {any} */ foe, seed = 3) => {
    const battle = fight(player, { foes: [foe], rng: new Rng(seed) });
    return choosePolicyMove(battle, battle.player, /** @type {any} */ (battle.foe), player.moves);
  };
  // A Ghost Judgment is not a Normal move a Gengar cannot take — which left
  // it a coin toss with the Tackle that really cannot.
  const ghost = make('arceus', 60, ['tackle', 'judgment']);
  ghost.heldItem = 'spooky-plate';
  settleForme(ghost);
  for (let seed = 1; seed <= 8; seed++) assert.equal(pick(ghost, make('gengar', 60, ['tackle']), seed), 'judgment');

  // A Fire one on a Venusaur outhits a Body Slam.
  const fire = make('arceus', 60, ['body-slam', 'judgment']);
  fire.heldItem = 'flame-plate';
  settleForme(fire);
  assert.equal(pick(fire, make('venusaur', 60, ['tackle'])), 'judgment');

  // A Fighting Multi-Attack on a Snorlax, the same.
  const silvally = make('silvally', 60, ['body-slam', 'multi-attack']);
  silvally.heldItem = 'fighting-memory';
  settleForme(silvally);
  assert.equal(pick(silvally, make('snorlax', 60, ['tackle'])), 'multi-attack');
});

test('a key item steps its legendary through its shapes and is kept', options, () => {
  const kyurem = make('kyurem');
  const session = fakeSession({ 'dna-splicers': 1 }, kyurem);
  assert.equal(itemActions(session, 'dna-splicers').use, true);
  assert.ok(useItem(session, 'dna-splicers').ok);
  assert.equal(kyurem.forme, 'kyurem-black');
  useItem(session, 'dna-splicers');
  assert.equal(kyurem.forme, 'kyurem-white');
  useItem(session, 'dna-splicers');
  assert.equal(kyurem.forme, undefined);
  assert.equal(session.bag['dna-splicers'], 1, 'the splicers are a tool, not a potion');

  const deoxys = make('deoxys');
  const seen = [];
  for (let use = 0; use < 4; use++) seen.push(useFormeItem(deoxys, 'meteorite'));
  assert.deepEqual(seen, ['deoxys-attack', 'deoxys-defense', 'deoxys-speed', null]);

  // Somebody else's item does nothing, and the bag does not offer it.
  const pikachu = make('pikachu');
  assert.equal(useFormeItem(pikachu, 'gracidea'), false);
  assert.equal(itemActions(fakeSession({ gracidea: 1 }, pikachu), 'gracidea').use, false);

  // A Zygarde going down to 10% keeps within its smaller bar.
  const zygarde = make('zygarde');
  useFormeItem(zygarde, 'zygarde-cube');
  assert.equal(zygarde.forme, 'zygarde-10');
  assert.equal(zygarde.hp, maxHp(zygarde));
});

test('a Relic Song turns Meloetta, and the next turns it back', options, () => {
  const meloetta = make('meloetta', 60, ['relic-song']);
  const battle = new Battle({
    rng: new Rng(4),
    player: meloetta,
    foes: [make('chansey', 100, ['splash'])],
    policy: defaultAutoBattle(),
  });
  battle.takeTurn();
  assert.equal(battle.player.marks.forme, 'meloetta-pirouette');
  battle.takeTurn();
  assert.notEqual(battle.player.marks.forme, 'meloetta-pirouette');
});

test("a legendary's own item is found only while it is the one travelling", options, () => {
  assert.ok(SIGNATURE_FIND_CHANCE > 0 && SIGNATURE_FIND_CHANCE < 0.5);
  const kyogre = make('kyogre');
  assert.equal(signatureFind(fakeSession({}, kyogre)), 'blue-orb');
  assert.equal(signatureFind(fakeSession({ 'blue-orb': 1 }, kyogre)), null, 'not twice');
  assert.equal(signatureFind(fakeSession({}, make('tauros'))), null, 'nothing for a Tauros');
  assert.equal(signatureFind(fakeSession({}, make('gimmighoul'))), 'gimmighoul-coin', 'a coin for a Gimmighoul');

  // None of them is in the ordinary finds.
  const tiers = new Set(
    Object.values(JSON.parse(readFileSync(new URL('../../data/generated/item-tiers.json', import.meta.url), 'utf8'))).flat(),
  );
  assert.ok(tiers.size > 100);
  for (const item of signatureItems().keys()) assert.ok(!tiers.has(item), `${item} is in the ordinary finds`);
});

test("a legendary's own item is rarer on the save's first run; plates, memories and drives more often once there is a champion", options, () => {
  assert.ok(FIRST_RUN_SIGNATURE_FIND_CHANCE > 0 && FIRST_RUN_SIGNATURE_FIND_CHANCE < SIGNATURE_FIND_CHANCE);
  assert.ok(COLLECTION_FIND_CHANCE > SIGNATURE_FIND_CHANCE && COLLECTION_FIND_CHANCE < 1);
  /** @param {string} slug @param {boolean} firstRun */
  const askedFor = (slug, firstRun) => {
    let odds = null;
    const session = fakeSession({}, make(slug));
    session.firstRun = firstRun;
    session.rng.chance = (/** @type {number} */ chance) => ((odds = chance), true);
    return { item: signatureFind(session), odds };
  };
  // A one-off item.
  assert.equal(askedFor('kyogre', true).odds, FIRST_RUN_SIGNATURE_FIND_CHANCE);
  assert.equal(askedFor('kyogre', false).odds, SIGNATURE_FIND_CHANCE);
  // A set to collect.
  for (const [slug, pattern] of /** @type {Array<[string, RegExp]>} */ ([['arceus', /-plate$/], ['silvally', /-memory$/], ['genesect', /-drive$/]])) {
    const found = askedFor(slug, false);
    assert.match(String(found.item), pattern, slug);
    assert.equal(found.odds, COLLECTION_FIND_CHANCE, slug);
    assert.equal(askedFor(slug, true).odds, FIRST_RUN_SIGNATURE_FIND_CHANCE, slug);
  }
});

test('every forme a battle or a bag can reach is named in Korean', options, () => {
  const unnamed = [];
  for (const species of Object.values(gameData().species)) {
    for (const form of species.forms ?? []) if (!/[가-힣]/.test(form.name?.ko ?? '')) unnamed.push(form.slug);
  }
  assert.deepEqual(unnamed, []);
});
