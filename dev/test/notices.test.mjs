/**
 * The lines the games say as something happens, and the moves whose whole
 * effect had gone missing behind one: what is named, when, and about whom.
 */
import test from 'node:test';
import assert from 'node:assert/strict';

import { NEEDS_ASSETS, useRealGameData } from './helpers/data.mjs';
import { settled } from './helpers/fixtures.mjs';
import { Rng } from '../../app/renderer/core/rng.mjs';
import { Battle } from '../../app/renderer/engine/battle.mjs';
import { Field, TERRAIN, WEATHER } from '../../app/renderer/engine/field.mjs';
import { defaultAutoBattle } from '../../app/renderer/engine/session.mjs';

const ready = await useRealGameData();
const options = { skip: ready ? false : NEEDS_ASSETS };

/** @param {string} slug @param {string[]} moves @param {{ability?: string, level?: number, item?: string}} [extra] */
const make = (slug, moves, { ability = 'no-ability', level = 60, item } = {}) => {
  const pokemon = settled(slug, level, moves, { ability });
  if (item) pokemon.heldItem = item;
  return pokemon;
};

/**
 * A battle in which each side uses its first move, whatever it thinks of it.
 *
 * @param {any} player @param {any} foe @param {Record<string, any>} [extra]
 */
function fight(player, foe, { seed = 3, ...extra } = {}) {
  const battle = new Battle({ rng: new Rng(seed), player, foes: [foe].flat(), policy: defaultAutoBattle(), ...extra });
  battle.chooseMove = (attacker) => attacker.pokemon.moves[0].move;
  return battle;
}

const keysOf = (log) => log.filter((entry) => entry.kind === 'message').map((entry) => entry.data.key);
const says = (log, key, side) => log.some((entry) => entry.kind === 'message' && entry.data.key === key && (!side || entry.side === side));
const notes = (log) => log.map((entry) => entry.data?.note).filter(Boolean);
const names = (log, ability) => log.some((entry) => entry.kind === 'ability' && entry.data.ability === ability);
const hurt = (log, side) => log.some((entry) => entry.kind === 'damage' && entry.side === side && entry.data.hit);

const idle = (extra) => make('snorlax', ['splash'], extra);

test('a Wide Guard stops what strikes everything around, and nothing else', options, () => {
  const spread = fight(make('blastoise', ['surf']), make('hitmontop', ['wide-guard'])).takeTurn();
  assert.equal(spread.find((entry) => entry.kind === 'protected')?.data?.move, 'wide-guard');
  assert.ok(!hurt(spread, 'foe'));
  assert.ok(hurt(fight(make('blastoise', ['hydro-pump']), make('hitmontop', ['wide-guard'], { ability: 'no-guard' })).takeTurn(), 'foe'));
});

test('a Quick Guard stops what cuts the queue, but not a Feint', options, () => {
  const quick = fight(make('snorlax', ['quick-attack']), make('ninjask', ['quick-guard']));
  const log = quick.takeTurn();
  assert.equal(log.find((entry) => entry.kind === 'protected')?.data?.move, 'quick-guard');
  assert.ok(!hurt(log, 'foe'));
  assert.ok(hurt(fight(make('snorlax', ['tackle']), make('ninjask', ['quick-guard'])).takeTurn(), 'foe'));

  const feint = fight(make('snorlax', ['feint']), make('ninjask', ['quick-guard'])).takeTurn();
  assert.ok(hurt(feint, 'foe'));
  assert.ok(says(feint, 'move.feint', 'foe'));
  // With nothing up there is nothing to fall for.
  assert.ok(!says(fight(make('snorlax', ['feint']), idle()).takeTurn(), 'move.feint'));
});

test('a Crafty Shield stops a status move and lets an attack through', options, () => {
  const log = fight(make('snorlax', ['growl']), make('klefki', ['crafty-shield'])).takeTurn();
  assert.equal(log.find((entry) => entry.kind === 'protected')?.data?.move, 'crafty-shield');
  assert.ok(!log.some((entry) => entry.kind === 'stat'));
  assert.ok(hurt(fight(make('snorlax', ['tackle']), make('klefki', ['crafty-shield'])).takeTurn(), 'foe'));
  // What its user does to itself is nobody else's business.
  assert.ok(fight(make('snorlax', ['harden']), make('klefki', ['crafty-shield'])).takeTurn().some((entry) => entry.kind === 'stat'));
});

test('a Shell Trap goes off only on a physical hit', options, () => {
  const shell = () => make('turtonator', ['shell-trap']);
  const set = fight(shell(), make('snorlax', ['tackle'])).takeTurn();
  assert.ok(says(set, 'move.shellTrap', 'player'));
  assert.ok(hurt(set, 'foe'));
  for (const move of ['swift', 'splash']) {
    const battle = fight(shell(), make('snorlax', [move]));
    const log = battle.takeTurn();
    assert.ok(says(log, 'move.shellTrap.failed', 'player'), move);
    assert.ok(!hurt(log, 'foe'), move);
    assert.equal(battle.player.pokemon.moves[0].pp, 4, 'the PP is spent');
  }
});

test('touching a Beak Blast while it heats up burns', options, () => {
  const against = (move) => {
    const battle = fight(make('toucannon', ['beak-blast']), make('snorlax', [move]));
    const log = battle.takeTurn();
    assert.ok(says(log, 'move.beakBlast', 'player'));
    return battle.foe.pokemon.status;
  };
  assert.equal(against('tackle'), 'brn');
  assert.equal(against('swift'), null);
});

test('a Spectral Thief takes the boosts before it strikes', options, () => {
  const battle = fight(make('marshadow', ['spectral-thief'], { level: 20 }), make('mewtwo', ['splash']));
  battle.foe.stages.def = 2;
  battle.foe.stages.spa = -1;
  const log = battle.takeTurn();
  assert.equal(battle.player.stages.def, 2);
  assert.equal(battle.foe.stages.def, 0);
  assert.equal(battle.foe.stages.spa, -1, 'a drop is left where it is');
  assert.ok(keysOf(log).includes('move.spectralThief'));
  assert.ok(log.findIndex((entry) => entry.kind === 'stat') < log.findIndex((entry) => entry.kind === 'damage'));
  // Nothing reaches a Normal type.
  const immune = fight(make('marshadow', ['spectral-thief']), idle());
  immune.foe.stages.def = 2;
  immune.takeTurn();
  assert.equal(immune.foe.stages.def, 2);
});

test('a Syrup Bomb slows its target at the end of three turns', options, () => {
  const battle = fight(make('hydrapple', ['syrup-bomb'], { level: 5, ability: 'no-guard' }), make('snorlax', ['splash'], { level: 90 }));
  assert.ok(says(battle.takeTurn(), 'move.syrupBomb', 'foe'));
  assert.equal(battle.foe.stages.spe, -1);
  battle.player.pokemon.moves[0].move = 'splash';
  for (let turn = 0; turn < 4; turn++) battle.takeTurn();
  assert.equal(battle.foe.stages.spe, -3);
});

test('a Gravity pulls a Fly out of the sky, and the move with it', options, () => {
  const battle = fight(make('pidgeot', ['fly']), make('slowbro', ['gravity']));
  const log = battle.takeTurn();
  const line = log.find((entry) => entry.data?.key === 'move.gravity.down');
  assert.equal(line?.side, 'player');
  assert.equal(line?.data.show, true);
  assert.equal(battle.player.charging, null);
  assert.equal(battle.player.marks.hidden, null);
  assert.ok(!says(fight(make('snorlax', ['splash']), make('slowbro', ['gravity'])).takeTurn(), 'move.gravity.down'));
});

test('an ability that is felt as its holder comes out says so', options, () => {
  for (const [ability, key] of Object.entries({
    pressure: 'ability.pressure', 'mold-breaker': 'ability.moldBreaker', turboblaze: 'ability.turboblaze', teravolt: 'ability.teravolt',
    'fairy-aura': 'ability.fairyAura', 'dark-aura': 'ability.darkAura', 'aura-break': 'ability.auraBreak', unnerve: 'ability.unnerve',
    'cloud-nine': 'ability.airLock', 'air-lock': 'ability.airLock', comatose: 'ability.comatose',
    'neutralizing-gas': 'ability.neutralizingGas', 'slow-start': 'ability.slowStart', 'as-one-glastrier': 'ability.asOne',
  })) {
    const { opening } = fight(idle({ ability }), idle());
    assert.ok(names(opening, ability), ability);
    assert.equal(keysOf(opening)[0], key);
  }
  assert.ok(names(fight(idle({ ability: 'as-one-spectrier' }), idle()).opening, 'unnerve'));
  assert.ok(says(fight(idle({ ability: 'orichalcum-pulse' }), idle(), { weather: WEATHER.SUN }).opening, 'ability.orichalcumPulse'));
  assert.ok(!says(fight(idle({ ability: 'orichalcum-pulse' }), idle()).opening, 'ability.orichalcumPulse'));
});

test('a Slow Start ends, and a Neutralizing Gas clears, with a line', options, () => {
  const slow = fight(idle({ ability: 'slow-start' }), idle());
  const ended = [];
  for (let turn = 1; turn <= 7; turn++) if (says(slow.takeTurn(), 'ability.slowStart.end')) ended.push(turn);
  assert.deepEqual(ended, [5]);

  const gas = fight(make('machamp', ['close-combat'], { level: 100 }), [make('koffing', ['splash'], { ability: 'neutralizing-gas', level: 5 }), idle()], { trainerBattle: true });
  const log = gas.takeTurn();
  assert.equal(keysOf(log).filter((key) => key === 'ability.neutralizingGas.end').length, 1);
});

test('what an ability does at the end of a turn is named', options, () => {
  const speed = fight(idle({ ability: 'speed-boost' }), idle());
  assert.ok(names(speed.takeTurn(), 'speed-boost'));
  speed.player.stages.spe = 6;
  assert.ok(!names(speed.takeTurn(), 'speed-boost'), 'silent at its height');

  const dry = fight(idle({ ability: 'dry-skin' }), idle(), { weather: WEATHER.SUN }).takeTurn();
  assert.ok(dry.findIndex((entry) => entry.kind === 'ability') < dry.findIndex((entry) => entry.kind === 'abilityDamage'));
  const rain = idle({ ability: 'rain-dish' });
  rain.hp -= 40;
  assert.ok(names(fight(rain, idle(), { weather: WEATHER.RAIN }).takeTurn(), 'rain-dish'));
  assert.ok(!names(fight(idle({ ability: 'rain-dish' }), idle()).takeTurn(), 'rain-dish'));
});

test('a Mimicry says so as it takes the terrain on and as it gives it back', options, () => {
  const battle = fight(idle({ ability: 'mimicry' }), make('snorlax', ['electric-terrain']));
  const start = battle.takeTurn();
  assert.ok(names(start, 'mimicry'));
  assert.deepEqual(start.find((entry) => entry.kind === 'typeChanged')?.data.types, ['electric']);
  battle.foe.pokemon.moves[0].move = 'splash';
  let ended = 0;
  for (let turn = 0; turn < 6; turn++) if (says(battle.takeTurn(), 'ability.mimicry.end', 'player')) ended++;
  assert.equal(ended, 1);
});

test('an ability that turns a move away is named, a Wonder Guard and a Sturdy with it', options, () => {
  for (const [ability, move] of [['wonder-guard', 'tackle'], ['wonder-guard', 'sonic-boom'], ['sturdy', 'fissure'], ['soundproof', 'hyper-voice'], ['good-as-gold', 'growl']]) {
    const battle = fight(make('machamp', [move], { level: 100 }), idle({ ability }));
    const log = battle.takeTurn();
    const refused = log.findIndex((entry) => entry.kind === 'noEffect' && entry.side === 'foe');
    assert.equal(log[refused - 1]?.kind, 'ability', `${ability} against ${move}`);
    assert.equal(battle.foe.pokemon.hp, battle.foe.maxHp);
    assert.ok(!log.some((entry) => entry.kind === 'miss'));
  }
  assert.ok(hurt(fight(make('machamp', ['close-combat']), idle({ ability: 'wonder-guard' })).takeTurn(), 'foe'));
});

test('a Sticky Hold and a pair of Suction Cups say what they hold on to', options, () => {
  const kept = (move, extra) => {
    const battle = fight(make('machamp', [move], extra), idle({ ability: 'sticky-hold', item: 'leftovers' }));
    const log = battle.takeTurn();
    assert.equal(battle.foe.pokemon.heldItem, 'leftovers', move);
    assert.ok(says(log, 'ability.stickyHold', 'foe'), move);
    return log;
  };
  kept('knock-off');
  kept('thief');
  assert.ok(kept('trick', { item: 'oran-berry' }).some((entry) => entry.kind === 'failed'));
  // Nothing was tried with a hand already full.
  assert.ok(!says(fight(make('machamp', ['thief'], { item: 'oran-berry' }), idle({ ability: 'sticky-hold', item: 'leftovers' })).takeTurn(), 'ability.stickyHold'));

  const cups = fight(make('machamp', ['roar']), idle({ ability: 'suction-cups' }));
  assert.ok(says(cups.takeTurn(), 'ability.suctionCups', 'foe'));
  assert.ok(cups.running);
  assert.ok(cups.player.marks.wasted?.moves.has('roar'), 'and it is not tried on it again');
});

test('damage that is not a blow says what it was', options, () => {
  const recoil = fight(make('snorlax', ['double-edge'], { item: 'life-orb' }), idle({ item: 'rocky-helmet' })).takeTurn();
  assert.deepEqual(notes(recoil), ['battle.recoil', 'item.lifeOrb']);
  assert.ok(recoil.some((entry) => entry.kind === 'damage' && entry.side === 'player' && entry.data.item === 'rocky-helmet'));
  assert.ok(fight(idle({ item: 'sticky-barb' }), idle()).takeTurn().some((entry) => entry.kind === 'damage' && entry.data.item === 'sticky-barb'));

  const drained = make('venusaur', ['giga-drain']);
  drained.hp -= 60;
  assert.deepEqual(notes(fight(drained, idle()).takeTurn()), ['battle.drained']);
  const ooze = fight(make('venusaur', ['giga-drain']), idle({ ability: 'liquid-ooze' })).takeTurn();
  assert.deepEqual(notes(ooze), ['ability.liquidOoze']);
});

test('a Quick Claw and a Custap Berry are named when they let their holder go first', options, () => {
  const battle = fight(idle({ item: 'custap-berry' }), make('ninjask', ['splash']));
  battle.player.pokemon.hp = 1;
  const log = battle.takeTurn();
  assert.equal(log[0].data?.key, 'item.movesFirst');
  assert.equal(log[0].data?.item, 'custap-berry');
  let claws = 0;
  const claw = fight(idle({ item: 'quick-claw' }), make('ninjask', ['splash']));
  for (let turn = 0; turn < 60; turn++) {
    const played = claw.takeTurn();
    const first = played.find((entry) => entry.kind === 'move');
    assert.equal(says(played, 'item.movesFirst'), first?.side === 'player');
    if (first?.side === 'player') claws++;
  }
  assert.ok(claws > 0);
});

test('a terrain that keeps a condition or a quick move off says so', options, () => {
  const under = (terrain, move, foe = idle()) => {
    const battle = fight(make('butterfree', [move], { ability: 'no-guard' }), foe);
    battle.field.setTerrain(terrain);
    return battle.takeTurn().find((entry) => entry.data?.terrain === terrain && entry.kind === 'noEffect');
  };
  assert.ok(under(TERRAIN.MISTY, 'toxic'));
  assert.ok(under(TERRAIN.MISTY, 'confuse-ray'));
  assert.ok(under(TERRAIN.ELECTRIC, 'spore'));
  assert.ok(under(TERRAIN.ELECTRIC, 'yawn'));
  assert.ok(under(TERRAIN.PSYCHIC, 'quick-attack'));
  assert.ok(!under(TERRAIN.ELECTRIC, 'toxic'));
  assert.ok(!under(TERRAIN.MISTY, 'toxic', make('steelix', ['splash'])), 'its own type kept it off');
});

test('each hazard hurts under its own name, and a screen ends under its', options, () => {
  const battle = fight(make('machamp', ['close-combat'], { level: 100 }), [make('koffing', ['splash'], { level: 5 }), idle()], { trainerBattle: true });
  battle.field.addHazard('foe', 'spikes');
  battle.field.addHazard('foe', 'stealthRock');
  const hurts = battle.takeTurn().filter((entry) => entry.kind === 'hazardDamage').map((entry) => entry.data.hazard);
  assert.deepEqual(hurts, ['stealthRock', 'spikes']);

  const field = new Field();
  field.setScreen('foe', 'physical', 3);
  field.setScreen('foe', 'both', 3);
  field.setScreen('player', 'both', 3);
  const ended = [];
  for (let turn = 0; turn < 3; turn++) ended.push(...field.tick());
  assert.deepEqual(ended.map(({ side, value }) => `${side} ${value}`), ['player both', 'foe physical', 'foe both']);
});

test('the lines a few moves have of their own', options, () => {
  const used = (move, extra, foe = idle({ item: 'leftovers' })) => keysOf(fight(make('machamp', [move], extra), foe).takeTurn());
  assert.ok(used('poltergeist', {}, make('mewtwo', ['splash'], { item: 'leftovers' })).includes('move.poltergeist'));
  assert.ok(used('pay-day').includes('move.payDay'));
  assert.ok(used('jaw-lock').includes('move.jawLock'));
  assert.ok(used('no-retreat').includes('move.noRetreat'));
  assert.ok(used('chilly-reception').includes('move.chillyReception'));
  assert.equal(used('struggle')[0], 'move.struggle');

  const light = fight(make('aggron', ['autotomize']), idle());
  const before = light.weightOf(light.player);
  assert.ok(says(light.takeTurn(), 'move.autotomize'));
  assert.equal(light.weightOf(light.player), before - 1000);
});

/** A Koffing that gives off its gas, frail enough to go down at a touch. */
const koffing = (moves = ['splash'], extra) => make('koffing', moves, { ability: 'neutralizing-gas', level: 5, ...extra });

test('a Neutralizing Gas that clears wakes what it kept quiet, as if it had just come out', options, () => {
  const out = (ability, extra = {}) => {
    const battle = fight(make('machamp', ['close-combat'], { level: 100, ability }), [koffing(), idle()], { trainerBattle: true, ...extra });
    assert.ok(!names(battle.opening, ability), `${ability} is quiet under the gas`);
    return { battle, log: battle.takeTurn() };
  };
  const rain = out('drizzle');
  assert.equal(rain.battle.field.weather, WEATHER.RAIN);
  const clears = rain.log.findIndex((entry) => entry.data?.key === 'ability.neutralizingGas.end');
  assert.ok(clears >= 0 && clears < rain.log.findIndex((entry) => entry.kind === 'weather'));
  // The one that gave it off is down, so there is nobody to be intimidated.
  assert.equal(out('intimidate').battle.foe.stages.atk, 0);
  // An Unnerve is back without a word.
  assert.ok(!says(out('unnerve').log, 'ability.unnerve'));
  // A Trace had nothing to copy but gas, and copies the next one out.
  assert.equal(out('trace').battle.player.marks.ability, 'no-ability');
});

test('a Neutralizing Gas called back clears before it goes, and an Intimidate meets it', options, () => {
  const battle = fight(make('gyarados', ['roar'], { ability: 'intimidate' }), [koffing(), idle()], { trainerBattle: true });
  const log = battle.takeTurn();
  const at = (kind) => log.findIndex((entry) => entry.kind === kind);
  assert.ok(names(log, 'intimidate'));
  assert.ok(at('stat') >= 0 && at('stat') < at('sendOut'));
  assert.equal(battle.foe.stages.atk, 0);
});

test('a Neutralizing Gas leaves alone what cannot be taken away, and an Ability Shield', options, () => {
  const under = (extra) => fight(idle(extra), koffing());
  const asleep = under({ ability: 'comatose' });
  assert.ok(asleep.abilityOf(asleep.player));
  assert.ok(says(asleep.opening, 'ability.comatose'));
  const shielded = under({ ability: 'drizzle', item: 'ability-shield' });
  assert.equal(shielded.field.weather, WEATHER.RAIN);
  // And an Air Lock under it holds no weather off.
  const locked = fight(idle({ ability: 'air-lock' }), koffing(), { weather: WEATHER.RAIN });
  assert.equal(locked.weatherFor(), WEATHER.RAIN);
  // It cannot be swapped away.
  const swap = fight(make('mewtwo', ['skill-swap'], { ability: 'pressure' }), koffing());
  swap.takeTurn();
  assert.equal(swap.abilitySlugOf(swap.foe), 'neutralizing-gas');
});

test('a gas coming out ends a primal weather and shows a Zoroark, and precedes the hazards', options, () => {
  const battle = fight(make('groudon', ['roar'], { ability: 'desolate-land' }), [idle(), koffing(['splash'], { level: 60 })], { trainerBattle: true });
  assert.equal(battle.field.primal, true);
  battle.field.addHazard('foe', 'stealthRock');
  const log = battle.takeTurn();
  assert.equal(battle.field.weather, null);
  assert.ok(log.findIndex((entry) => entry.data?.key === 'ability.neutralizingGas') < log.findIndex((entry) => entry.kind === 'hazardDamage'));
  // Gone again, it brings the sun back.
  battle.takeTurn();
  assert.equal(battle.field.weather, WEATHER.SUN);
});

test('a Gastro Acid does take the ability away', options, () => {
  const battle = fight(make('machamp', ['gastro-acid'], { ability: 'drizzle' }), koffing());
  assert.equal(battle.field.weather, null);
  const log = battle.takeTurn();
  assert.equal(battle.abilityOf(battle.foe), null);
  assert.ok(says(log, 'ability.neutralizingGas.end'));
  assert.equal(battle.field.weather, WEATHER.RAIN);
});

test('an Intrepid Sword is drawn once a battle', options, () => {
  const battle = fight(make('machamp', ['close-combat'], { level: 100, ability: 'intrepid-sword' }), [idle({ level: 5 }), koffing(), idle({ level: 5 }), idle()], { trainerBattle: true });
  // The first turn's log opens with what happened on the way in.
  const all = [];
  for (let turn = 0; turn < 3; turn++) all.push(...battle.takeTurn());
  assert.equal(all.filter((entry) => entry.kind === 'ability' && entry.data.ability === 'intrepid-sword').length, 1);
});

test('a Pay Day leaves five coins a level for the companion to pick up', options, () => {
  const battle = fight(make('meowth', ['pay-day'], { level: 40 }), idle({ level: 90 }));
  battle.takeTurn();
  battle.takeTurn();
  assert.equal(battle.coins, 400);
  const rain = fight(make('gholdengo', ['make-it-rain'], { level: 50 }), idle({ level: 90 }));
  assert.ok(says(rain.takeTurn(), 'move.payDay'));
  assert.equal(rain.coins, 250);
  // The other side's are not its to take, nor is there anything in a friendly.
  const theirs = fight(idle(), make('meowth', ['pay-day']));
  assert.ok(says(theirs.takeTurn(), 'move.payDay'));
  assert.equal(theirs.coins, 0);
  // Nothing is scattered by a hit that does not land.
  const ghost = fight(make('meowth', ['pay-day']), make('gengar', ['splash']));
  ghost.takeTurn();
  assert.equal(ghost.coins, 0);
});
