/**
 * The moves' sounds: read from Emerald's scripts, put into animations made for
 * other sounds, and all there in the assets.
 */
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

import { placeSounds, readScripts, soundsOf } from '../tools/build/move-sounds.mjs';

const SCRIPT = `
gBattleAnims_Moves::
	.4byte Move_EMBER
	.4byte Move_SOLAR_BEAM
	.4byte Move_FAINT_ATTACK
	.4byte Move_BRICK_BREAK
	.4byte Move_GROWL

Move_EMBER:
	playsewithpan SE_M_EMBER, SOUND_PAN_ATTACKER
	call Hit
	end

Hit:
	playsewithpan SE_M_FLAME_WHEEL, SOUND_PAN_TARGET
	return

Move_SOLAR_BEAM:
	choosetwoturnanim SolarBeamSetUp, SolarBeamUnleash
SolarBeamEnd:
	end
SolarBeamSetUp:
	playsewithpan SE_M_MEGA_KICK, SOUND_PAN_ATTACKER
	goto SolarBeamEnd
SolarBeamUnleash:
	playsewithpan SE_M_SOLAR_BEAM, SOUND_PAN_ATTACKER
	goto SolarBeamEnd

Move_FAINT_ATTACK:
	playsewithpan SE_M_FAINT_ATTACK, SOUND_PAN_ATTACKER
	end

Move_BRICK_BREAK:
	choosetwoturnanim BrickBreakPlain, BrickBreakScreen
	end
BrickBreakPlain:
	playsewithpan SE_M_VITAL_THROW, SOUND_PAN_ATTACKER
	end
BrickBreakScreen:
	playsewithpan SE_M_BRICK_BREAK, SOUND_PAN_ATTACKER
	end

Move_GROWL:
	createvisualtask SoundTask_PlayDoubleCry, 2
	end
`;

test('a move\'s script gives its effects in order, its two turns apart', () => {
  assert.deepEqual(readScripts(SCRIPT), {
    ember: { strike: ['se_m_ember', 'se_m_flame_wheel'] },
    'solar-beam': { strike: ['se_m_solar_beam'], charge: ['se_m_mega_kick'] },
    'feint-attack': { strike: ['se_m_faint_attack'] },
    'brick-break': { strike: ['se_m_vital_throw'] },
  });
});

test('a move Emerald does not have borrows from its nearest, or from its type', () => {
  const scripts = { ember: { strike: ['own'] }, 'solar-beam': { strike: ['beam'] }, flamethrower: { strike: ['type'] } };
  assert.equal(soundsOf('ember', { type: 'fire', damageClass: 'special' }, scripts).strike[0], 'own');
  assert.equal(soundsOf('electro-shot', { type: 'electric', damageClass: 'special' }, scripts).strike[0], 'beam');
  assert.equal(soundsOf('not-made-yet', { type: 'fire', damageClass: 'special' }, scripts).strike[0], 'type');
});

/** @param {number} frames @param {any[][]} events */
const clip = (frames, events) => ({ frames: Array(frames).fill([]), events });
const placed = (made, effects, seconds) => placeSounds(made, effects, seconds).events.filter((event) => event[1] === 0).map((event) => [event[0], event[2]]);

test('effects land where the animation had its sounds, and the rest follow', () => {
  const picture = [3, 1, 'fire.png', 100];
  const made = clip(40, [[2, 0, 'a.wav', 80, 100], picture, [20, 0, 'b.wav', 80, 100]]);
  assert.deepEqual(placed(made, ['x', 'y'], { x: 1, y: 1 }), [[2, 'x'], [20, 'y']]);
  assert.deepEqual(placed(made, ['x', 'y', 'z'], { x: 1, y: 1, z: 1 }), [[2, 'x'], [20, 'y'], [25, 'z']]);
  assert.ok(placeSounds(made, ['x'], { x: 1 }).events.includes(picture));
  assert.deepEqual(placed(clip(20, []), ['x'], { x: 1 }), [[0, 'x']]);
});

test('a short blow repeats with the hits, a long rumble does not', () => {
  const made = clip(40, [3, 9, 15].map((frame) => [frame, 0, 'hit.wav', 100, 100]));
  assert.deepEqual(placed(made, ['blow'], { blow: 0.2 }), [[3, 'blow'], [9, 'blow'], [15, 'blow']]);
  assert.deepEqual(placed(made, ['rumble'], { rumble: 3.8 }), [[3, 'rumble']]);
});

const assets = fileURLToPath(new URL('../../assets/', import.meta.url));
const generated = fileURLToPath(new URL('../../data/generated/move-animations.json', import.meta.url));
test('every sound an animation asks for is in the assets, with its samples', { skip: !existsSync(generated) }, () => {
  const names = new Set();
  for (const [move, clips] of Object.entries(JSON.parse(readFileSync(generated, 'utf8')))) {
    for (const [variant, made] of Object.entries(clips)) {
      const sounds = made.events.filter((/** @type {any[]} */ event) => event[1] === 0);
      assert.ok(sounds.length, `${move} ${variant} is silent`);
      for (const [frame, , name] of sounds) {
        assert.ok(frame < made.frames.length, `${move} ${variant}: ${name} after the end`);
        names.add(name);
      }
    }
  }
  for (const name of names) {
    const song = JSON.parse(readFileSync(`${assets}bgm/${name}.json`, 'utf8'));
    assert.ok(song.tracks.some((/** @type {any} */ track) => track.notes.length), name);
    for (const track of song.tracks) {
      if (track.voice?.w === 'sample') assert.ok(existsSync(`${assets}samples/${track.voice.s}.json`), `${name}: ${track.voice.s}`);
    }
  }
});
