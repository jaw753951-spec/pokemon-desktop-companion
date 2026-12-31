/**
 * Lay the plus build's own files over what the other steps made.
 *
 * Version 1.1 came from the plus build, whose move animations, Mega Evolution
 * sprites and effects, move sounds, and much of its data (Mega forms, tutor
 * moves, the translations into five more languages) were made outside this
 * pipeline. They are kept in `data/vendor/plus` as the plus build shipped them:
 *
 * - `assets/` holds the pictures and sounds the pipeline does not make, or
 *   makes differently, at the paths the game loads them from.
 * - `generated/` holds the data files as plus had them, in place of the ones
 *   the dex and items steps write. `actors`, `bgm`, `battle` and `credits` are
 *   left to the pipeline, since they describe the pictures it drew.
 *
 * Where the pictures and sounds come from is in `dev/build/extra`.
 */
import { cp, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const PLUS_DIR = fileURLToPath(new URL('../../../data/vendor/plus/', import.meta.url));

/** @param {{assetDir: string, dataDir: string, log: (message: string) => void}} context */
export async function buildPlus({ assetDir, dataDir, log }) {
  await cp(join(PLUS_DIR, 'assets'), assetDir, { recursive: true });
  const files = await readdir(join(PLUS_DIR, 'generated'));
  for (const name of files) await cp(join(PLUS_DIR, 'generated', name), join(dataDir, name));
  log(`plus: assets laid over, ${files.length} data files replaced`);
}
