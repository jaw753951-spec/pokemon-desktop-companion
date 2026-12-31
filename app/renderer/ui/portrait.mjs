/**
 * A Pokémon as the field draws it, for the screens that show one outside it.
 *
 * The Pokémon tab and the starter table used to show the battle sprite — a
 * different drawing, facing the other way, at a different size — so the
 * companion looked like one Pokémon on the road and another in the menu. This
 * draws its one picture with the field's own `drawWalker`: the same picture,
 * facing down the road, at the field's scale, standing on its shadow and
 * bobbing the way it does when it stops on the road.
 */
import { FIELD_ZOOM } from '../../shared/constants.mjs';
import { loadSprite } from '../core/assets.mjs';
import { el } from '../core/dom.mjs';
import { artOf, speciesOf } from '../core/data.mjs';
import { actorScale, drawWalker, IDLE_BOB_HEIGHT } from '../render/field.mjs';
import { companionMotion, LIFT_ROOM } from '../render/companion-motion.mjs';
import { fieldArticulation, portraitOverhang, spriteFootprint, walkerShadowWidth } from '../render/companion-parts.mjs';

/**
 * @param {{speciesId: number, shiny?: boolean, forme?: string|null}} pokemon
 * @param {{zoom?: number, maxHeight?: number, label?: string, animateParts?: boolean}} [options] `zoom`
 *   is screen pixels per field pixel — the field's own two by default, so the
 *   Pokémon is the size it walks at; `maxHeight` brings one too tall for the
 *   space it is given down a whole step of zoom at a time, so it stays made of
 *   whole pixels, and no further than one screen pixel to each of its own
 * @returns {HTMLElement|null} null when the species has no art
 */
export function walkerPortrait(pokemon, { zoom = FIELD_ZOOM, maxHeight = Infinity, label = '', animateParts = false } = {}) {
  const art = artOf(pokemon);
  if (!art) return null;

  const canvas = /** @type {HTMLCanvasElement} */ (el('canvas.walker-portrait', { role: 'img', 'aria-label': label }));
  loadSprite(art.path, art.meta)
    .then((sprite) => {
      const scale = actorScale(sprite, pokemon);
      const width = sprite.width * scale;
      const height = sprite.height * scale;
      // Room under the feet for the shadow, which is as deep as drawShadow
      // makes it for a sprite this wide.
      const species = speciesOf(pokemon.speciesId);
      const motion = companionMotion(pokemon, species);
      const bodyShape = species?.bodyShape;
      const overhang = animateParts || motion in LIFT_ROOM
        ? portraitOverhang(sprite, fieldArticulation(pokemon, bodyShape)) : { above: 0, below: 0 };
      const footprint = spriteFootprint(sprite);
      const shadow = walkerShadowWidth(sprite, footprint) * scale;
      const below = Math.ceil(Math.max(2, shadow * 0.15, (footprint.gap + overhang.below) * scale)) + 1;
      const above = (LIFT_ROOM[motion] ?? IDLE_BOB_HEIGHT) + Math.ceil(overhang.above * scale);
      // Correct asymmetric transparent margins and respect the field-facing mirror.
      const facing = sprite.facing === 'right' ? 1 : -1;
      const centring = footprint.visualCenter * scale * facing;
      const fieldWidth = width + 2 + 2 * Math.ceil(Math.abs(centring));
      const fieldHeight = above + height + below;

      // A step of zoom is one screen pixel more or less to each art pixel,
      // which at the road's half scale is two to each field pixel.
      const step = Math.max(1, 1 / scale);
      let fit = zoom;
      while (fit - step >= step && fieldHeight * fit > maxHeight) fit -= step;
      const displayedSize = Math.min(1, maxHeight / (fieldHeight * fit));
      canvas.width = Math.ceil(fieldWidth * fit);
      canvas.height = Math.ceil(fieldHeight * fit);
      canvas.style.width = `${Math.round(canvas.width * displayedSize)}px`;
      canvas.style.height = `${Math.round(canvas.height * displayedSize)}px`;

      const context = canvas.getContext('2d');
      if (!context) return;
      context.imageSmoothingEnabled = false;
      const paint = () => {
        context.setTransform(fit, 0, 0, fit, 0, 0);
        context.clearRect(0, 0, fieldWidth, fieldHeight);
        drawWalker(context, sprite, { x: fieldWidth / 2 - centring, y: above + height, distance: 0, moving: false, scale, pokemon, motion, bodyShape, animateParts, time: performance.now() });
      };
      paint();

      // The bob plays for as long as the portrait is on screen, and stops
      // once the screen showing it has been replaced.
      const timer = window.setInterval(() => {
        if (!canvas.isConnected) {
          window.clearInterval(timer);
          return;
        }
        paint();
      }, 50);
    })
    .catch(() => {
      // A missing picture leaves an empty frame rather than a broken screen.
    });
  return canvas;
}
