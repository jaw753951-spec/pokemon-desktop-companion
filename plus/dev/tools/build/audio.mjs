/**
 * Convert the decompilation's MIDI soundtrack into note-event JSON.
 *
 * The game does not ship a sampled instrument bank — the renderer plays these
 * events on a small WebAudio synth (see `src/renderer/core/audio.mjs`), which
 * keeps the download tiny and suits the GBA-era material. What each track is
 * played on comes from the song's own voicegroup, as the cartridge has it
 * (see `lib/voicegroups.mjs`), and the song carries its master volume.
 */
import { join } from 'node:path';
import { readFile } from 'node:fs/promises';

import { fetchBuffer, writeOut } from '../lib/http.mjs';
import { parseMidi } from '../lib/midi.mjs';
import { instrumentFor, parseKeysplits, parseMidiConfig, parseSample, parseVoicegroups, waveSteps } from '../lib/voicegroups.mjs';
import { EMERALD } from '../sources.mjs';
import { BGM_TRIM_DB } from './bgm-levels.mjs';

/**
 * Tracks the game needs beyond the per-area music, keyed by the role the game
 * asks for rather than by the cartridge's own constant names.
 */
export const CUES = {
  title: 'mus_littleroot',
  battleWild: 'mus_vs_wild',
  battleTrainer: 'mus_vs_trainer',
  battleLeader: 'mus_vs_gym_leader',
  battleEliteFour: 'mus_vs_elite_four',
  battleChampion: 'mus_vs_champion',
  // Played for their intro only — see `playJingle`'s `intro`.
  victoryWild: 'mus_victory_wild',
  victoryTrainer: 'mus_victory_trainer',
  victoryLeader: 'mus_victory_gym_leader',
  victoryLeague: 'mus_victory_league',
  // The room a new champion is entered into, played over the ceremony.
  hallOfFame: 'mus_hall_of_fame',
  league: 'mus_victory_road',
  encounterTrainer: 'mus_encounter_male',
  encounterLeader: 'mus_encounter_cool',
  encounterChampion: 'mus_encounter_champion',
  heal: 'mus_heal',
  levelUp: 'mus_level_up',
  evolution: 'mus_evolution',
  evolved: 'mus_evolved',
  // The capture fanfare Fire Red plays on "Gotcha!", which Emerald's sound
  // folder carries. Emerald's own `mus_caught` is the fourteen-second loop
  // that holds the screen while the new Pokémon is named, not a fanfare.
  caught: 'mus_rg_caught_intro',
  obtainItem: 'mus_obtain_item',
  obtainBerry: 'mus_obtain_berry',
  obtainTm: 'mus_obtain_tmhm',
  obtainBadge: 'mus_obtain_badge',
};

/**
 * Maps a map's music constant to a real track where the cartridge used a
 * sentinel instead. Route 118 picks its theme at runtime from which half of
 * the map the player stands on; we use the eastern half's track.
 */
const MUSIC_ALIASES = { mus_route118: 'mus_route119' };

/**
 * Cues played without their Game Boy pulse parts. The berry's fanfare is a
 * xylophone and a piano with two square-wave chirps over them, and in this
 * synth the chirps come out as a different game's beeps on top of the
 * recorded instruments; the tune is all in the rest.
 */
const WITHOUT_PULSE = new Set(['mus_obtain_berry']);

/**
 * The decomp's instruments: every song's voicegroup and the drum kits and key
 * splits they share, the key split tables, the Game Boy wave tables, and the
 * voicegroup and volume each song is built with.
 *
 * @param {<T>(task: () => Promise<T>) => Promise<T>} pool
 */
export async function loadInstruments(pool) {
  const text = async (path) => (await fetchBuffer(`${EMERALD}/${path}`)).toString('utf8');
  const songs = parseMidiConfig(await text('sound/songs/midi/midi.cfg'));
  const index = await text('sound/voice_groups.inc');
  const files = [...index.matchAll(/\.include "(sound\/voicegroups\/[\w/]+\.inc)"/g)].map((match) => match[1]);
  const own = new Set([...songs.values()].map((song) => `sound/voicegroups/${song.group}.inc`));
  // The kits and splits the songs share, and the songs' own groups.
  const sources = await Promise.all(
    files.filter((file) => /voicegroups\/(drumsets|keysplits)\//.test(file) || own.has(file)).map((file) => pool(() => text(file))),
  );
  const groups = parseVoicegroups(sources.join('\n'));
  const keysplits = parseKeysplits(await text('sound/keysplit_tables.inc'));
  const waveFiles = [...(await text('sound/programmable_wave_data.inc')).matchAll(/(ProgrammableWaveData_\d+)::\s*\.incbin "([^"]+)"/g)];
  /** @type {Map<string, number[]>} */
  const waves = new Map();
  await Promise.all(
    waveFiles.map(([, label, file]) => pool(async () => waves.set(label, waveSteps(await fetchBuffer(`${EMERALD}/${file}`))))),
  );
  return { songs, groups, keysplits, wave: (label) => waves.get(label) ?? null };
}

/**
 * A song with every track given the instrument its voicegroup has for it, and
 * the volume it is played at. The samples it needs are added to `samples`.
 *
 * @param {string} name
 * @param {ReturnType<typeof parseMidi>} song
 * @param {Awaited<ReturnType<typeof loadInstruments>>} library
 * @param {Set<string>} samples
 * @param {(message: string) => void} log
 */
export function convertSong(name, song, library, samples, log) {
  const options = library.songs.get(name);
  if (!options) log(`  ${name}: no voicegroup in midi.cfg`);
  const tracks = song.tracks.flatMap((track) => {
    const instrument = options
      ? instrumentFor(library, options.group, track.program, track.notes.map((note) => note.n))
      : null;
    if (options && !instrument) log(`  ${name}: program ${track.program} is not a sound in ${options.group}`);
    for (const voice of [instrument?.voice, ...(instrument?.split ?? []).map((range) => range.voice), ...Object.values(instrument?.kit ?? {})]) {
      if (voice?.w === 'sample') samples.add(voice.s);
    }
    if (WITHOUT_PULSE.has(name) && instrument?.voice?.w === 'square') return [];
    return [{ channel: track.channel, program: track.program, ...instrument, notes: track.notes }];
  });
  // The cartridge's master volume, and the trim that levels it with the
  // rest (see `bgm-levels.mjs`).
  const volume = Math.round(((options?.volume ?? 127) / 127) * 10 ** ((BGM_TRIM_DB[name] ?? 0) / 20) * 1000) / 1000;
  return { ...song, volume, tracks };
}

/**
 * Write the samples songs are played on, each as the game plays it (see
 * `parseSample`). Returns the ones that would not download.
 *
 * @param {Set<string>} samples
 * @param {string} assetDir
 * @param {<T>(task: () => Promise<T>) => Promise<T>} pool
 */
export async function writeSamples(samples, assetDir, pool) {
  /** @type {string[]} */
  const missing = [];
  await Promise.all(
    [...samples].map((sample) =>
      pool(async () => {
        // The one numbered sample has a zero in its file's name.
        const file = sample.replace(/^unknown_(\d)$/, 'unknown_0$1');
        const source = await fetchBuffer(`${EMERALD}/sound/direct_sound_samples/${file}.wav`, { allowMissing: true });
        if (!source) {
          missing.push(sample);
          return;
        }
        await writeOut(join(assetDir, 'samples', `${sample}.json`), JSON.stringify(parseSample(source)));
      }),
    ),
  );
  return missing;
}

/**
 * @param {{assetDir: string, dataDir: string, log: (message: string) => void, pool: <T>(task: () => Promise<T>) => Promise<T>}} context
 */
export async function buildAudio({ assetDir, dataDir, log, pool }) {
  /** @type {Array<{id: string, music: string|null}>} */
  const areas = JSON.parse(await readFile(join(dataDir, 'areas.json'), 'utf8'));
  for (const area of areas) {
    if (area.music && MUSIC_ALIASES[area.music]) area.music = MUSIC_ALIASES[area.music];
  }

  const wanted = new Set([
    ...areas.map((area) => area.music).filter(Boolean),
    ...Object.values(CUES),
  ]);

  /** @type {Record<string, {duration: number, tracks: number, notes: number}>} */
  const built = {};
  const missing = [];
  const library = await loadInstruments(pool);
  /** The recorded samples the songs are played on. */
  const samples = new Set();

  await Promise.all(
    [...wanted].map((name) =>
      pool(async () => {
        const source = await fetchBuffer(`${EMERALD}/sound/songs/midi/${name}.mid`, { allowMissing: true });
        if (!source) {
          missing.push(name);
          return;
        }
        const song = parseMidi(source);
        if (song.tracks.length === 0) {
          missing.push(name);
          return;
        }
        await writeOut(join(assetDir, 'bgm', `${name}.json`), JSON.stringify(convertSong(name, song, library, samples, log)));
        built[name] = {
          duration: song.duration,
          tracks: song.tracks.length,
          notes: song.tracks.reduce((sum, track) => sum + track.notes.length, 0),
        };
      }),
    ),
  );

  // The samples, each as the game plays it (see `parseSample`). One that will
  // not download is left to the synth's stand-in for it.
  const unsampled = await writeSamples(samples, assetDir, pool);

  // Cues whose track is missing fall back to one that exists, so the game never
  // asks the audio layer for a file that was never written.
  /** @type {Record<string, string>} */
  const cues = {};
  for (const [role, name] of Object.entries(CUES)) {
    cues[role] = built[name] ? name : Object.keys(built)[0] ?? null;
  }

  // Same for areas: an area must never name a track the audio layer cannot load.
  const areaFallback = areas.find((area) => area.music && built[area.music])?.music ?? null;
  for (const area of areas) {
    if (area.music && !built[area.music]) area.music = areaFallback;
  }
  await writeOut(join(dataDir, 'areas.json'), JSON.stringify(areas));

  await writeOut(join(dataDir, 'bgm.json'), JSON.stringify({ cues, tracks: built }));
  log(`bgm ${Object.keys(built).length}/${wanted.size} tracks`);
  if (missing.length) log(`  missing: ${missing.join(', ')}`);
  log(`samples ${samples.size - unsampled.length}/${samples.size}`);
  if (unsampled.length) log(`  missing: ${unsampled.join(', ')}`);
  return built;
}
