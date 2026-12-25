/**
 * The legendaries' shapes: the ones a held item gives, the ones a battle
 * opens in, and the ones a key item from the bag steps through.
 */
import test from 'node:test';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

import { NEEDS_ASSETS, useRealGameData } from './helpers/data.mjs';
import { Rng } from '../../app/renderer/core/rng.mjs';
import { gameData, itemOf, moveOf, speciesIdBySlug } from '../../app/renderer/core/data.mjs';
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
  itemActions,
  itemSuits,
  signatureFind,
  SIGNATURE_FIND_CHANCES,
  useItem,
} from '../../app/renderer/engine/items.mjs';
import { availableMoves, createPokemon, defaultMoves, gainFromDefeat, levelOf, maxHp, noteLearnedMoves, setMove } from '../../app/renderer/engine/pokemon.mjs';
import { defaultAutoBattle, Session } from '../../app/renderer/engine/session.mjs';
import { priceOf } from '../../app/renderer/engine/shop.mjs';
import { roadFind } from '../../app/renderer/scenes/fieldevents.mjs';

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
  assert.ok(SIGNATURE_FIND_CHANCES.every((chance) => chance > 0 && chance < 0.5));
  const kyogre = make('kyogre');
  assert.equal(signatureFind(fakeSession({}, kyogre)), 'blue-orb');
  assert.equal(signatureFind(fakeSession({ 'blue-orb': 1 }, kyogre)), null, 'not twice');
  assert.equal(signatureFind(fakeSession({}, make('tauros'))), null, 'nothing for a Tauros');
  assert.equal(signatureFind(fakeSession({}, make('gimmighoul'))), 'gimmighoul-coin', 'a coin for a Gimmighoul');

  // The tools only one line can use are its own to find, and nobody else's.
  for (const [slug, tools] of /** @type {Array<[string, string[]]>} */ ([
    ['pikachu', ['light-ball']], ['cubone', ['thick-club']], ['marowak', ['thick-club']], ['marowak-alola', ['thick-club']],
    ['farfetchd', ['stick']], ['farfetchd-galar', ['stick']], ['sirfetchd', ['stick']], ['chansey', ['lucky-punch']],
    ['ditto', ['metal-powder', 'quick-powder']], ['latias', ['soul-dew']], ['latios', ['soul-dew']],
    ['dialga', ['adamant-orb']], ['palkia', ['lustrous-orb']],
  ])) {
    const pokemon = make(slug, 100);
    const found = [];
    /** @type {Record<string, number>} */
    const bag = {};
    for (let item = signatureFind(fakeSession(bag, pokemon)); item; item = signatureFind(fakeSession(bag, pokemon))) {
      bag[item] = 1;
      found.push(item);
    }
    for (const tool of tools) {
      assert.ok(found.includes(tool), `${slug} finds ${tool}`);
      assert.ok(itemSuits(itemOf(tool).held, pokemon), `${tool} works for ${slug}`);
    }
  }
  // Whatever else names the species it works for is one of these, or sold.
  for (const [slug, item] of Object.entries(gameData().items)) {
    if (item.held?.species?.length) assert.ok(signatureItems().has(slug) || priceOf(slug) !== null, `${slug} can be had`);
  }

  // None of them is in the ordinary finds.
  const tiers = new Set(
    Object.values(JSON.parse(readFileSync(new URL('../../data/generated/item-tiers.json', import.meta.url), 'utf8'))).flat(),
  );
  assert.ok(tiers.size > 100);
  for (const item of signatureItems().keys()) assert.ok(!tiers.has(item), `${item} is in the ordinary finds`);
});

test("a legendary's own item is one find in fifty; plates, memories and drives more often once there is a champion", options, () => {
  assert.deepEqual(SIGNATURE_FIND_CHANCES, [0.02, 0.03, 0.04, 0.05]);
  const [first] = SIGNATURE_FIND_CHANCES;
  assert.equal(COLLECTION_FIND_CHANCE, 0.3);
  assert.ok(COLLECTION_FIND_CHANCE > Math.max(...SIGNATURE_FIND_CHANCES) && COLLECTION_FIND_CHANCE < 1);
  /** @param {string} slug @param {boolean} firstRun */
  const askedFor = (slug, firstRun) => {
    let odds = null;
    const session = fakeSession({}, make(slug));
    session.firstRun = firstRun;
    session.rng.chance = (/** @type {number} */ chance) => ((odds = chance), true);
    return { item: signatureFind(session), odds };
  };
  // A one-off item.
  assert.equal(askedFor('kyogre', true).odds, first);
  assert.equal(askedFor('kyogre', false).odds, first);
  // A set to collect.
  for (const [slug, pattern] of /** @type {Array<[string, RegExp]>} */ ([['arceus', /-plate$/], ['silvally', /-memory$/], ['genesect', /-drive$/]])) {
    const found = askedFor(slug, false);
    assert.match(String(found.item), pattern, slug);
    assert.equal(found.odds, COLLECTION_FIND_CHANCE, slug);
    assert.equal(askedFor(slug, true).odds, first, slug);
  }
});

test('each of its own items a Pokémon has makes the next one likelier', options, () => {
  /** @param {string} slug @param {number} had @param {{firstRun?: boolean, holding?: boolean}} [how] */
  const odds = (slug, had, { firstRun = false, holding = false } = {}) => {
    const own = [...signatureItems()].filter(([, owners]) => owners.includes(slug)).map(([item]) => item).slice(0, had);
    const session = fakeSession(Object.fromEntries(own.slice(holding ? 1 : 0).map((item) => [item, 1])), make(slug));
    if (holding) session.active.heldItem = own[0];
    session.firstRun = firstRun;
    let asked = null;
    session.rng.chance = (/** @type {number} */ chance) => ((asked = chance), false);
    assert.equal(signatureFind(session), null);
    return asked;
  };
  for (const firstRun of [true, false]) {
    assert.deepEqual([0, 1, 2, 3].map((had) => odds('oricorio', had, { firstRun })), [0.02, 0.03, 0.04, 0.05]);
  }
  assert.equal(odds('charizard', 1, { holding: true }), 0.03, 'one held is one had');
  assert.equal(odds('arceus', 9, { firstRun: true }), 0.05, 'and no likelier past the last');
  assert.equal(odds('arceus', 9), COLLECTION_FIND_CHANCE);
});

test('at level 100 every find is one of its own items still missing, until it has them all', options, () => {
  for (const firstRun of [true, false]) {
    for (const [slug, count] of /** @type {Array<[string, number]>} */ ([['kyogre', 1], ['charizard', 2], ['ogerpon', 3], ['arceus', 17]])) {
      /** @type {Record<string, number>} */
      const bag = {};
      const session = fakeSession(bag, make(slug, 100));
      session.firstRun = firstRun;
      // Dice that never fall the player's way.
      session.rng.chance = () => false;
      for (let found = 0; found < count; found++) {
        const item = String(signatureFind(session));
        assert.ok(signatureItems().get(item)?.includes(slug), `${slug} found ${item}`);
        assert.equal(bag[item], undefined, 'not twice');
        // One of them held rather than in the bag counts as had.
        if (found === 0) session.active.heldItem = item;
        else bag[item] = 1;
      }
      assert.equal(signatureFind(session), null, `${slug} has them all`);
    }
    // A level short, it is still the dice's to give; and nothing for a Tauros.
    for (const [slug, level] of /** @type {Array<[string, number]>} */ ([['kyogre', 99], ['tauros', 100]])) {
      const session = fakeSession({}, make(slug, level));
      session.firstRun = firstRun;
      session.rng.chance = () => false;
      assert.equal(signatureFind(session), null, slug);
    }
  }
});

test('at level 100 the ball on the road holds it, whatever the ball', options, () => {
  const session = new Session({ slot: 0, save: {
    seed: 7,
    party: { active: make('kyogre', 100), box: [] },
    bag: {},
    progress: { badges: [], champion: false, trainerWins: 0, playtime: 0, areaId: null, machines: [] },
    dex: { seen: [], caught: [], champions: [] },
    autoBattle: defaultAutoBattle(),
  } });
  const { item, count } = roadFind(session);
  assert.deepEqual([item, count], ['blue-orb', 1]);
  session.addItem(item, count);
  for (let ball = 0; ball < 50; ball++) assert.notEqual(roadFind(session).item, 'blue-orb');
});

/** @param {any} active */
const saveWith = (active) => new Session({ slot: 0, save: {
  seed: 7,
  party: { active, box: [] },
  bag: {},
  progress: { badges: [], champion: false, trainerWins: 0, playtime: 0, areaId: null, machines: [] },
  dex: { seen: [], caught: [], champions: [] },
  autoBattle: defaultAutoBattle(),
} });

test('Rayquaza learns Dragon Ascent on reaching level 100, by a battle or a Rare Candy', options, () => {
  const rayquaza = make('rayquaza', 99, ['outrage', 'fly', 'hurricane', 'crunch']);
  assert.ok(!availableMoves(rayquaza).includes('dragon-ascent'));
  assert.ok(!defaultMoves(rayquaza).includes('dragon-ascent'));

  const reward = gainFromDefeat(rayquaza, { baseStats: {}, baseExp: 5000, level: 100, effort: {} });
  assert.equal(levelOf(rayquaza), 100);
  assert.deepEqual(reward.learnable, ['dragon-ascent'], 'said so as it levels, once');
  noteLearnedMoves(rayquaza);
  assert.ok(availableMoves(rayquaza).includes('dragon-ascent'));
  assert.ok(rayquaza.newMoves?.includes('dragon-ascent'), 'marked as new in the move list');

  const fed = make('rayquaza', 99, ['outrage']);
  const session = saveWith(fed);
  session.addItem('rare-candy', 1);
  assert.equal(useItem(session, 'rare-candy').ok, true);
  assert.ok(availableMoves(fed).includes('dragon-ascent'));
});

test('a Rayquaza from an older save has Dragon Ascent if it is at level 100, awakened or not, and not before', options, () => {
  for (const awakened of [true, false]) {
    const old = make('rayquaza', 100, ['outrage']);
    old.learned = ['outrage'];
    old.newMoves = [];
    if (awakened) /** @type {any} */ (old).dragonAscentAwakened = true;
    const session = saveWith(old);
    noteLearnedMoves(session.active);
    assert.ok(session.active.newMoves?.includes('dragon-ascent'));
  }
  const early = saveWith(make('rayquaza', 60, ['dragon-ascent', 'outrage'])).active;
  assert.deepEqual(early.moves.map((slot) => slot.move), ['outrage']);
  assert.ok(!availableMoves(early).includes('dragon-ascent'));
});

test('every forme a battle or a bag can reach is named in Korean', options, () => {
  const unnamed = [];
  for (const species of Object.values(gameData().species)) {
    for (const form of species.forms ?? []) if (!/[가-힣]/.test(form.name?.ko ?? '')) unnamed.push(form.slug);
  }
  assert.deepEqual(unnamed, []);
});
