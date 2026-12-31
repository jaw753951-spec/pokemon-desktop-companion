/**
 * The sounds a take heard, kept beside it: each one played offline in the
 * page as the game plays it (`update-director.js`), written once to
 * `sfx/<id>.wav` and listed with its moment in `<take>.sfx.json`, for
 * `update-reel.mjs` to lay under the picture. Nothing here ships.
 */
import { createHash } from 'node:crypto';
import { existsSync, statSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

/**
 * @param {(code: string) => Promise<any>} run code run in the page, its value back
 * @param {string} folder where the WAVs go
 * @param {string} file the take's own list
 */
export async function keepSounds(run, folder, file) {
  await mkdir(folder, { recursive: true });
  const log = await run('return window.__update.log()');
  for (const sound of log.sounds) {
    const id = createHash('sha1').update(JSON.stringify([sound.kind, sound.args.map((arg) => (arg?.seconds ? { ...arg, seconds: Math.round(arg.seconds * 4) / 4 } : arg))])).digest('hex').slice(0, 12);
    const wav = join(folder, `${id}.wav`);
    if (!existsSync(wav)) {
      const made = await run(`return await window.__update.renderSound(${JSON.stringify(sound.kind)}, ${JSON.stringify(sound.args)})`);
      await writeFile(wav, Buffer.from(made.wav, 'base64'));
    }
    sound.id = id;
    sound.seconds = +((statSync(wav).size - 44) / 4 / 48000).toFixed(3);
  }
  await writeFile(file, JSON.stringify(log, null, 1));
  return log;
}
