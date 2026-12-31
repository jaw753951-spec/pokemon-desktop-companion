/**
 * The two abilities that change a Pokémon's shape in the middle of a battle
 * and keep it changed: a Greninja's Battle Bond and a Zygarde's Power
 * Construct — and the abilities the games keep to one special Pokémon.
 */
import test from 'node:test';
import assert from 'node:assert/strict';

import { NEEDS_ASSETS, useRealGameData } from './helpers/data.mjs';
import { settled } from './helpers/fixtures.mjs';
import { Rng } from '../../app/renderer/core/rng.mjs';
import { gameData, moveOf, speciesIdBySlug, speciesOf } from '../../app/renderer/core/data.mjs';
import { Battle, expectedDamage } from '../../app/renderer/engine/battle.mjs';
import { settleForme } from '../../app/renderer/engine/forms.mjs';
import { createPokemon, maxHp, pendingEvolution, statsOf } from '../../app/renderer/engine/pokemon.mjs';
import { defaultAutoBattle } from '../../app/renderer/engine/session.mjs';

const ready = await useRealGameData();
const options = { skip: ready ? false : NEEDS_ASSETS };

const make = (slug, moves, ability = 'no-ability', level = 60, item = null) => settled(slug, level, moves, { ability, item });
const fight = (player, foes, more = {}) =>
  new Battle({ rng: new Rng(5), player, foes, policy: defaultAutoBattle(), trainerBattle: true, ...more });
const said = (log, key) => log.findIndex((entry) => entry.data?.key === key);
const changes = (log) => log.filter((entry) => entry.kind === 'formChanged').map((entry) => entry.data.forme);
const weak = () => make('rattata', ['splash'], 'no-ability', 5);

// ------------------------------------------------------------ Battle Bond

test('a knock-out with another to come turns a Greninja into Ash-Greninja, to the end of the battle', options, () => {
  const greninja = make('greninja', ['water-shuriken'], 'battle-bond');
  const battle = fight(greninja, [weak(), make('snorlax', ['splash'], 'no-ability', 100)]);
  const log = battle.takeTurn();
  assert.deepEqual(changes(log), ['greninja-ash']);
  const faint = log.findIndex((entry) => entry.kind === 'faint');
  const named = log.findIndex((entry) => entry.kind === 'ability' && entry.data.ability === 'battle-bond');
  assert.ok(faint < named && named < said(log, 'ability.battleBond'));
  assert.ok(said(log, 'ability.battleBond') < log.findIndex((entry) => entry.kind === 'formChanged'));
  assert.equal(statsOf(greninja).atk > statsOf(greninja, null).atk, true);
  assert.equal(battle.abilitySlugOf(battle.player), 'battle-bond');
  battle.takeTurn();
  assert.equal(battle.player.marks.forme, 'greninja-ash');
  settleForme(greninja);
  assert.equal(greninja.forme, undefined);
});

test('a knock-out by a move that deals a set amount counts too', options, () => {
  for (const move of ['night-shade', 'bide']) {
    const greninja = make('greninja', [move], 'battle-bond');
    const target = make('machop', [move === 'bide' ? 'tackle' : 'splash'], 'no-ability', 8);
    target.hp = 1;
    const battle = fight(greninja, [target, weak()]);
    const seen = [];
    for (let turn = 0; turn < 4 && !seen.length; turn++) seen.push(...changes(battle.takeTurn()));
    assert.deepEqual(seen, ['greninja-ash'], move);
  }
});

test('the last knock-out of a battle, or one the attack did not land, changes nothing', options, () => {
  const last = fight(make('greninja', ['water-shuriken'], 'battle-bond'), [weak()]);
  assert.deepEqual(changes(last.takeTurn()), []);
  const other = fight(make('greninja', ['water-shuriken'], 'torrent'), [weak(), weak()]);
  assert.deepEqual(changes(other.takeTurn()), []);

  const poisoned = make('snorlax', ['splash'], 'no-ability', 60);
  poisoned.hp = 1;
  poisoned.status = 'psn';
  const slow = fight(make('greninja', ['splash'], 'battle-bond'), [poisoned, weak()]);
  const log = slow.takeTurn();
  assert.ok(log.some((entry) => entry.kind === 'faint'));
  assert.deepEqual(changes(log), []);
});

test('an Ash-Greninja throws three Water Shuriken of 20 power every time', options, () => {
  const battle = fight(make('greninja', ['water-shuriken'], 'battle-bond'), [make('snorlax', ['splash'], 'no-ability', 100)]);
  const foe = /** @type {any} */ (battle.foe);
  const shuriken = { ...moveOf('water-shuriken'), slug: 'water-shuriken' };
  const before = battle.effectiveMove(battle.player, foe, moveOf('water-shuriken'), 'water-shuriken');
  assert.equal(before.power, 15);
  battle.player.marks.bonded = true;
  battle.applyForme(battle.player, battle.formeState(battle.player), []);
  assert.equal(battle.effectiveMove(battle.player, foe, moveOf('water-shuriken'), 'water-shuriken').power, 20);
  for (let roll = 0; roll < 20; roll++) assert.equal(battle.hitCount(battle.player, shuriken), 3);
  assert.ok(expectedDamage(battle, battle.player, foe, { ...shuriken, power: 20 }) > 0);
});

test('Ash-Greninja does not Mega Evolve', options, () => {
  const stone = speciesOf(658).forms.find((form) => form.megaStone).megaStone;
  const battle = fight(make('greninja', ['splash'], 'battle-bond', 60, stone), [weak()], { megaRing: true });
  assert.equal(battle.megaFormeOf(battle.player), 'greninja-mega');
  battle.player.marks.bonded = true;
  assert.equal(battle.megaFormeOf(battle.player), null);
});

// -------------------------------------------------------- Power Construct

test('at half its health a Zygarde is made whole as the turn ends, keeping what it had lost', options, () => {
  for (const standing of [null, 'zygarde-10']) {
    const zygarde = make('zygarde', ['splash'], 'power-construct', 100);
    if (standing) {
      zygarde.standing = standing;
      settleForme(zygarde);
    }
    const top = maxHp(zygarde);
    zygarde.hp = Math.floor(top / 2) + 1;
    const battle = fight(zygarde, [make('snorlax', ['splash'])]);
    assert.deepEqual(changes(battle.takeTurn()), [], 'above half');
    zygarde.hp = Math.floor(top / 2);
    const lost = top - zygarde.hp;
    const log = battle.takeTurn();
    assert.deepEqual(changes(log), ['zygarde-complete']);
    assert.ok(said(log, 'ability.powerConstruct') >= 0);
    assert.equal(maxHp(zygarde) - zygarde.hp, lost);
    // Healed over half again, it stays whole.
    zygarde.hp = maxHp(zygarde);
    assert.deepEqual(changes(battle.takeTurn()), []);
    assert.equal(zygarde.forme, 'zygarde-complete');

    // Out of the battle it is the shape it was, with what health that can hold.
    settleForme(zygarde);
    assert.equal(zygarde.forme ?? null, standing);
    assert.equal(zygarde.hp, maxHp(zygarde));
    zygarde.forme = 'zygarde-complete';
    zygarde.hp = 40;
    settleForme(zygarde);
    assert.equal(zygarde.hp, 40);
  }
});

test('an Aura Break Zygarde, or one that has gone down, is not', options, () => {
  const zygarde = make('zygarde', ['splash'], 'aura-break', 100);
  zygarde.hp = 10;
  assert.deepEqual(changes(fight(zygarde, [make('snorlax', ['splash'])]).takeTurn()), []);
});

test('a Complete Zygarde called back comes out as it went in', options, () => {
  const zygarde = make('zygarde', ['splash'], 'power-construct', 100);
  zygarde.hp = 20;
  const battle = fight(zygarde, [make('snorlax', ['splash'])]);
  battle.takeTurn();
  const { hp } = zygarde;
  battle.leaveField(battle.player);
  assert.equal(zygarde.forme, 'zygarde-complete');
  const log = [];
  battle.enter(battle.player, log);
  assert.deepEqual(changes(log), []);
  assert.equal(zygarde.hp, hp);
});

// ----------------------------------------------------- who has which ability

test('the special abilities turn up in the wild and never on a trainer\'s Pokémon', options, () => {
  for (const [slug, ability] of [['greninja', 'battle-bond'], ['zygarde', 'power-construct'], ['rockruff', 'own-tempo']]) {
    const id = /** @type {number} */ (speciesIdBySlug(slug));
    const rolled = (hiddenAbility) => {
      const rng = new Rng(9);
      return new Set(Array.from({ length: 120 }, () => createPokemon(rng, id, 50, { hiddenAbility }).ability));
    };
    assert.ok(rolled(true).has(ability), slug);
    assert.ok(!rolled(false).has(ability), slug);
    assert.ok(gameData().abilities[ability].name.ko);
  }
});

test('a Rockruff with Own Tempo waits for dusk, and the others do as they did', options, () => {
  const evolves = (ability, timeOfDay) =>
    speciesOf(pendingEvolution(make('rockruff', ['splash'], ability, 30), { timeOfDay })?.to ?? 0)?.slug ?? null;
  assert.deepEqual(['day', 'night', 'dusk'].map((hour) => evolves('own-tempo', hour)), [null, null, 'lycanroc-dusk']);
  assert.deepEqual(['day', 'night'].map((hour) => evolves('keen-eye', hour)), ['lycanroc', 'lycanroc-midnight']);
});

test('a Mega Evolution has the one ability it has in the games, whichever its Pokémon had', options, () => {
  for (const [slug, hidden, mega] of [['tyranitar', 'unnerve', 'sand-stream'], ['medicham', 'telepathy', 'pure-power'], ['abomasnow', 'soundproof', 'snow-warning']]) {
    const stone = speciesOf(speciesIdBySlug(slug)).forms.find((form) => form.megaStone).megaStone;
    const battle = fight(make(slug, ['splash'], hidden, 60, stone), [weak()], { megaRing: true });
    assert.ok(battle.megaEvolve(battle.player, []));
    assert.equal(battle.abilitySlugOf(battle.player), mega);
  }
  for (const entry of Object.values(gameData().species)) {
    for (const form of entry.forms ?? []) if (form.megaStone || form.megaMove) assert.equal(form.abilities.length, 1, form.slug);
  }
});
