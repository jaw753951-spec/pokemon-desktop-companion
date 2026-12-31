/**
 * What a terrain and a room do to the place a battle is fought in.
 *
 * A terrain is on the ground, so it is the two platforms the Pokémon stand on
 * that change. A room is a space laid over the whole field, so it is
 * everything behind the platforms that does. The two are independent, as they
 * are in a battle: a Psychic Terrain laid inside a Trick Room shows both.
 *
 * Both are pictures the size of a backdrop — a terrain's is its two platforms
 * alone, a room's the whole of it. The backdrop itself is one flat picture,
 * but every one is drawn the same way, bands of one colour a row with the
 * platforms laid over them, so its own platforms are lifted off it here, by
 * whatever differs from its row's band.
 */
import { FIELD_HEIGHT as HEIGHT, FIELD_WIDTH as WIDTH } from '../../shared/constants.mjs';
import { loadImage } from '../core/assets.mjs';

/** How long one ground takes to turn into the next, in milliseconds. */
const FADE_MS = 420;

const TERRAINS = new Set(['electric', 'grassy', 'misty', 'psychic']);
const ROOMS = new Set(['trick', 'magic', 'wonder']);

/**
 * The two platforms as every backdrop draws them: the same ellipse twice, the
 * near one cut off where the ground under the message box begins. `x` is its
 * middle, and `band` a column its rows' own colour can be read at.
 */
const PLATFORMS = [
  { x: 175.5, top: 58, bottom: 89, band: 100 },
  { x: 63.5, top: 101, bottom: 111, band: 200 },
];
/** How far one reaches to either side of its middle. */
const REACH = 64;

/**
 * A backdrop in two: its platforms alone, and the ground without them. A row
 * of a platform runs from its first pixel to its last: the odd speck on it
 * that happens to be its band's colour is still platform.
 *
 * @param {ArrayLike<number>} data the backdrop's pixels, at the field's size
 */
export function liftPlatforms(data) {
  const platforms = new Uint8ClampedArray(WIDTH * HEIGHT * 4);
  const bare = Uint8ClampedArray.from(data);
  for (const spot of PLATFORMS) {
    for (let y = spot.top; y <= spot.bottom; y++) {
      const row = y * WIDTH;
      const band = [0, 1, 2, 3].map((part) => data[(row + spot.band) * 4 + part]);
      const own = (/** @type {number} */ x) => band.some((value, part) => data[(row + x) * 4 + part] !== value);
      let left = Math.max(0, Math.floor(spot.x - REACH));
      let right = Math.min(WIDTH - 1, Math.ceil(spot.x + REACH));
      while (left <= right && !own(left)) left++;
      while (right >= left && !own(right)) right--;
      for (let at = (row + left) * 4; at < (row + right + 1) * 4; at++) {
        platforms[at] = data[at];
        bare[at] = band[at % 4];
      }
    }
  }
  return { platforms, bare };
}

/**
 * The rooms standing, in the order they went up: the one up last is the one
 * seen, and the one under it is seen again once that is gone.
 *
 * @param {string[]} before
 * @param {string[]} standing
 */
export function roomOrder(before, standing) {
  return [...before.filter((room) => standing.includes(room)), ...standing.filter((room) => !before.includes(room))];
}

/** A canvas the size of the field, and its context. @param {CanvasRenderingContext2DSettings} [settings] */
function sheet(settings) {
  const canvas = document.createElement('canvas');
  canvas.width = WIDTH;
  canvas.height = HEIGHT;
  return { canvas, context: /** @type {CanvasRenderingContext2D} */ (canvas.getContext('2d', settings)) };
}

/** @param {Uint8ClampedArray} pixels */
function canvasOf(pixels) {
  const { canvas, context } = sheet();
  const image = context.createImageData(WIDTH, HEIGHT);
  image.data.set(pixels);
  context.putImageData(image, 0, 0);
  return canvas;
}

/** One battle's ground, over the backdrop it is fought in front of. */
export class BattleGround {
  /** @param {CanvasImageSource} backdrop */
  constructor(backdrop) {
    const { context } = sheet({ willReadFrequently: true });
    context.drawImage(backdrop, 0, 0, WIDTH, HEIGHT);
    const lifted = liftPlatforms(context.getImageData(0, 0, WIDTH, HEIGHT).data);
    this.platforms = canvasOf(lifted.platforms);
    this.bare = canvasOf(lifted.bare);
    /** Each picture asked for, null until it is in. @type {Map<string, CanvasImageSource|null>} */
    this.pictures = new Map();
    /** How far in each is, 0 to 1. @type {Map<string, number>} */
    this.levels = new Map();
    /** @type {string|null} */
    this.terrain = null;
    /** @type {string[]} */
    this.rooms = [];
  }

  /** @param {{terrain?: string|null, rooms?: string[]}} field */
  show(field) {
    this.terrain = field.terrain && TERRAINS.has(field.terrain) ? field.terrain : null;
    this.rooms = roomOrder(this.rooms, (field.rooms ?? []).filter((room) => ROOMS.has(room)));
    for (const slug of this.wanted()) {
      if (!this.levels.has(slug)) this.levels.set(slug, 0);
      if (this.pictures.has(slug)) continue;
      this.pictures.set(slug, null);
      loadImage(`battle/${ROOMS.has(slug) ? 'room' : 'terrain'}-${slug}.png`)
        .then((image) => { this.pictures.set(slug, image); })
        .catch(() => {});
    }
  }

  /** The pictures to be seen now. @returns {string[]} */
  wanted() {
    return [this.rooms.at(-1), this.terrain].filter((slug) => typeof slug === 'string');
  }

  /** @param {number} deltaMs */
  update(deltaMs) {
    const wanted = this.wanted();
    for (const [slug, level] of this.levels) {
      // One still loading waits where it is, to come in whole.
      const step = !wanted.includes(slug) ? -1 : this.pictures.get(slug) ? 1 : 0;
      const next = level + step * (deltaMs / FADE_MS);
      if (next <= 0 && step < 0) this.levels.delete(slug);
      else this.levels.set(slug, Math.min(1, next));
    }
  }

  /**
   * Draw it over the backdrop, under everything else.
   *
   * @param {CanvasRenderingContext2D} context in field space
   */
  draw(context) {
    const seen = [...this.levels].filter(([, level]) => level > 0);
    if (!seen.length) return;
    const rooms = seen.filter(([slug]) => ROOMS.has(slug));
    const terrains = seen.filter(([slug]) => TERRAINS.has(slug));
    /** @param {CanvasImageSource|null|undefined} picture @param {number} level */
    const lay = (picture, level) => {
      if (!picture || level <= 0) return;
      context.globalAlpha = Math.min(1, level);
      context.drawImage(picture, 0, 0);
    };
    context.save();
    lay(this.bare, 1);
    for (const [slug, level] of rooms) lay(this.pictures.get(slug), level);
    // A terrain comes in over the platforms and only then are they taken from
    // under it, since not every one of them covers the same ground.
    lay(this.platforms, 2 - 2 * Math.max(0, ...terrains.map(([, level]) => level)));
    for (const [slug, level] of terrains) lay(this.pictures.get(slug), level * 2);
    context.restore();
  }
}
