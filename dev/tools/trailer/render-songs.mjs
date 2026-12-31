#!/usr/bin/env electron
/**
 * Record songs to WAV on the game's own synthesiser, as the game records a
 * song before it plays it (`recordSong` in core/audio.mjs): once through and
 * its loop once more.
 *
 *   npx electron dev/tools/trailer/render-songs.mjs --songs trailer/update-1.1/music/songs [--out trailer/update-1.1/music/wav] [mus_b_frontier ...]
 *
 * The songs are the JSON `extra-songs.mjs` writes, with their samples beside
 * them in `samples/`; a sample not there is fetched from the game's own. The
 * page is the game's, hidden. Nothing here ships.
 */
import { app, BrowserWindow } from 'electron';
import { existsSync, readdirSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const option = (flag, fallback) => (args.includes(flag) ? args[args.indexOf(flag) + 1] : fallback);
const SONGS = resolve(option('--songs', 'trailer/update-1.1/music/songs'));
const OUT = resolve(option('--out', join(SONGS, '..', 'wav')));
const RATE = 48000;
const named = args.filter((arg, i) => !arg.startsWith('--') && !['--songs', '--out'].includes(args[i - 1]));
const names = named.length ? named : readdirSync(SONGS).filter((file) => /^mus_.*(?<!\.tempo)\.json$/.test(file)).map((file) => file.replace(/\.json$/, ''));

app.setPath('userData', await mkdtemp(join(tmpdir(), 'pdc-songs-')));
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
process.on('uncaughtException', (error) => { console.error(error); app.exit(1); });
process.on('unhandledRejection', (error) => { console.error(error); app.exit(1); });

const { registerHandlers, registerProtocolHandler, registerProtocolScheme } = await import('../../../app/main/ipc.mjs');
const { RENDERER_DIR } = await import('../../../app/main/paths.mjs');
registerProtocolScheme();

/** 16-bit stereo PCM in a WAV file. */
function wav(left, right) {
  const frames = left.length;
  const out = Buffer.alloc(44 + frames * 4);
  out.write('RIFF', 0); out.writeUInt32LE(36 + frames * 4, 4); out.write('WAVE', 8);
  out.write('fmt ', 12); out.writeUInt32LE(16, 16); out.writeUInt16LE(1, 20); out.writeUInt16LE(2, 22);
  out.writeUInt32LE(RATE, 24); out.writeUInt32LE(RATE * 4, 28); out.writeUInt16LE(4, 32); out.writeUInt16LE(16, 34);
  out.write('data', 36); out.writeUInt32LE(frames * 4, 40);
  for (let i = 0; i < frames; i++) {
    out.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(left[i] * 32767))), 44 + i * 4);
    out.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(right[i] * 32767))), 46 + i * 4);
  }
  return out;
}

app.whenReady().then(async () => {
  registerProtocolHandler();
  registerHandlers();
  await mkdir(OUT, { recursive: true });
  const window = new BrowserWindow({ width: 400, height: 300, show: false, skipTaskbar: true, webPreferences: { preload: join(RENDERER_DIR, '..', 'preload', 'bridge.cjs'), contextIsolation: true, sandbox: false, backgroundThrottling: false } });
  await window.loadFile(join(RENDERER_DIR, 'index.html'));
  const run = (code) => window.webContents.executeJavaScript(code, true);
  const sampleDir = join(SONGS, 'samples');
  const samples = existsSync(sampleDir) ? Object.fromEntries(await Promise.all(readdirSync(sampleDir).map(async (file) => [file.replace(/\.json$/, ''), JSON.parse(await readFile(join(sampleDir, file), 'utf8'))]))) : {};
  await run(`(() => {
    window.__extraSamples = ${JSON.stringify(samples)};
    const plain = window.fetch.bind(window);
    window.fetch = (input, init) => {
      const name = String(input).match(/samples\\/([^/]+)\\.json$/)?.[1];
      if (name && window.__extraSamples[name]) return Promise.resolve(new Response(JSON.stringify(window.__extraSamples[name])));
      return plain(input, init);
    };
    return true;
  })()`);
  for (const name of names) {
    const song = await readFile(join(SONGS, `${name}.json`), 'utf8');
    const [left, right] = await run(`(async () => {
      const { loadSamples, recordSong } = await import('./core/audio.mjs');
      const song = ${song};
      await loadSamples(song);
      const buffer = await recordSong(song, ${RATE});
      const pack = (data) => { const bytes = new Uint8Array(data.buffer, data.byteOffset, data.byteLength); let text = ''; for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000)); return btoa(text); };
      return [pack(buffer.getChannelData(0)), pack(buffer.getChannelData(1))];
    })()`);
    const unpack = (text) => { const bytes = Buffer.from(text, 'base64'); return new Float32Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / 4); };
    await writeFile(join(OUT, `${name}.wav`), wav(unpack(left), unpack(right)));
    console.log(`${name}.wav`);
  }
  app.quit();
});
