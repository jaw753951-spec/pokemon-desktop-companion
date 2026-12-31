/**
 * The doll a Substitute puts in its Pokémon's place.
 *
 * Its picture is the one the move's own animation drops onto the field, cut
 * out of that animation's sheet: the doll from the front, looking left. Both
 * sides stand behind the same one, mirrored for the companion's, since every
 * Pokémon here is drawn from the front whichever side it is on.
 */
import { loadImage, Sprite } from '../core/assets.mjs';
import { sheetOf } from './move-animation.mjs';

/** The doll's own box in the first cell of the sheet, its feet on the lower edge. */
const DOLL = { x: 64, y: 58, width: 60, height: 64 };

/** @returns {Promise<Sprite>} */
export async function loadDoll() {
  const image = await loadImage(await sheetOf('substitute'));
  const canvas = document.createElement('canvas');
  canvas.width = DOLL.width;
  canvas.height = DOLL.height;
  /** @type {CanvasRenderingContext2D} */ (canvas.getContext('2d')).drawImage(image, -DOLL.x, -DOLL.y);
  return new Sprite(/** @type {any} */ (canvas), { width: DOLL.width, height: DOLL.height, frames: 1, delay: 120, facing: 'left' });
}
