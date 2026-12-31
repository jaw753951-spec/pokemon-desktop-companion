/**
 * Give the move animations Emerald's sounds.
 *
 *   node dev/tools/move-sounds.mjs [the animations as they were made] [assets] [data]
 *
 * The first is a `move-animations.json` that still has the sounds the
 * animations came with, whose timing the new ones take: by default the one in
 * `move-sounds-source/`, kept with those sounds. Writes the effects and
 * their samples into the assets, and the finished `move-animations.json` into
 * the generated data. Nothing else there is touched.
 */
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { buildMoveSounds, placeSounds, soundsOf } from './build/move-sounds.mjs';
import { createPool } from './lib/http.mjs';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const [made = join(ROOT, 'dev', 'tools', 'move-sounds-source', 'move-animations.json'), assetDir = join(ROOT, 'assets'), data = join(ROOT, 'data', 'generated')] = process.argv.slice(2);

const clips = JSON.parse(await readFile(made, 'utf8'));
const moves = JSON.parse(await readFile(join(data, 'moves.json'), 'utf8'));
const { scripts, seconds } = await buildMoveSounds({ assetDir, log: console.log, pool: createPool(16) });
for (const [slug, variants] of Object.entries(clips)) {
  const sounds = soundsOf(slug, moves[slug], scripts);
  for (const [name, clip] of Object.entries(variants)) {
    variants[name] = placeSounds(clip, (name.startsWith('charge') && sounds.charge) || sounds.strike, seconds);
  }
}
await writeFile(join(data, 'move-animations.json'), JSON.stringify(clips));
console.log(`${Object.keys(clips).length} moves`);
