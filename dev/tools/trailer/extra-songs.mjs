/**
 * Turn songs of the decompilation that the game does not ship into the game's
 * own note-event JSON, for a reel's music: the same conversion `build/audio.mjs`
 * makes, written to a folder of the reel's rather than into the game.
 *
 *   node dev/tools/trailer/extra-songs.mjs --list
 *   node dev/tools/trailer/extra-songs.mjs --out trailer/update-1.1/music/songs mus_b_frontier mus_vs_rayquaza ...
 *
 * Beside each `<song>.json` it writes `<song>.tempo.json`: the song's tempo
 * changes as [seconds, beats per minute], so the cuts can fall on its bars.
 * The samples the songs are played on go to `samples/`. Nothing here ships.
 */
import { join, resolve } from 'node:path';

import { createPool, fetchBuffer, writeOut } from '../lib/http.mjs';
import { parseMidi } from '../lib/midi.mjs';
import { instrumentFor, parseMidiConfig, parseSample } from '../lib/voicegroups.mjs';
import { loadInstruments } from '../build/audio.mjs';
import { EMERALD } from '../sources.mjs';

const args = process.argv.slice(2);
const option = (flag, fallback) => (args.includes(flag) ? args[args.indexOf(flag) + 1] : fallback);
const OUT = resolve(option('--out', 'trailer/update-1.1/music/songs'));
const names = args.filter((arg, i) => !arg.startsWith('--') && args[i - 1] !== '--out');
const pool = createPool(8);
const text = async (path) => (await fetchBuffer(`${EMERALD}/${path}`)).toString('utf8');

const songs = parseMidiConfig(await text('sound/songs/midi/midi.cfg'));
if (args.includes('--list')) {
  console.log([...songs.keys()].sort().join('\n'));
  process.exit(0);
}

// The instruments, loaded as the game's build loads them.
const library = await loadInstruments(pool);

/** The file's tempo changes, in seconds from its start. */
function tempoOf(buffer) {
  const division = buffer.readUInt16BE(12);
  const changes = [];
  let at = 14;
  while (at < buffer.length && buffer.toString('ascii', at, at + 4) === 'MTrk') {
    const end = at + 8 + buffer.readUInt32BE(at + 4);
    let p = at + 8;
    let tick = 0;
    let status = 0;
    const vlq = () => { let value = 0; let byte; do { byte = buffer[p++]; value = (value << 7) | (byte & 0x7f); } while (byte & 0x80); return value; };
    while (p < end) {
      tick += vlq();
      let byte = buffer[p];
      if (byte & 0x80) { status = byte; p++; } else byte = status;
      if (status === 0xff) {
        const type = buffer[p++];
        const length = vlq();
        if (type === 0x51) changes.push({ tick, us: (buffer[p] << 16) | (buffer[p + 1] << 8) | buffer[p + 2] });
        p += length;
      } else if (status === 0xf0 || status === 0xf7) p += vlq();
      else p += (status & 0xf0) === 0xc0 || (status & 0xf0) === 0xd0 ? 1 : 2;
    }
    at = end;
  }
  changes.sort((a, b) => a.tick - b.tick);
  let seconds = 0;
  let last = { tick: 0, us: 500000 };
  const out = [];
  for (const change of changes) {
    seconds += ((change.tick - last.tick) / division) * (last.us / 1e6);
    out.push([Math.round(seconds * 1e4) / 1e4, Math.round((6e7 / change.us) * 100) / 100]);
    last = change;
  }
  return out;
}

const samples = new Set();
for (const name of names) {
  const source = await fetchBuffer(`${EMERALD}/sound/songs/midi/${name}.mid`, { allowMissing: true });
  if (!source) { console.log(`${name}: no such song`); continue; }
  const song = parseMidi(source);
  const options = songs.get(name);
  const tracks = song.tracks.flatMap((track) => {
    const instrument = options ? instrumentFor(library, options.group, track.program, track.notes.map((note) => note.n)) : null;
    for (const voice of [instrument?.voice, ...(instrument?.split ?? []).map((range) => range.voice), ...Object.values(instrument?.kit ?? {})]) {
      if (voice?.w === 'sample') samples.add(voice.s);
    }
    return [{ channel: track.channel, program: track.program, ...instrument, notes: track.notes }];
  });
  const volume = Math.round(((options?.volume ?? 127) / 127) * 1000) / 1000;
  await writeOut(join(OUT, `${name}.json`), JSON.stringify({ ...song, volume, tracks }));
  const tempo = tempoOf(source);
  await writeOut(join(OUT, `${name}.tempo.json`), JSON.stringify(tempo));
  console.log(`${name}: ${song.duration.toFixed(1)}s, loop ${song.loop?.toFixed(2) ?? '-'}, tempo ${tempo.map(([t, bpm]) => `${bpm}@${t}`).join(' ')}`);
}
await Promise.all([...samples].map((sample) => pool(async () => {
  const source = await fetchBuffer(`${EMERALD}/sound/direct_sound_samples/${sample}.wav`, { allowMissing: true });
  if (source) await writeOut(join(OUT, 'samples', `${sample}.json`), JSON.stringify(parseSample(source)));
})));
console.log(`samples: ${samples.size}`);
