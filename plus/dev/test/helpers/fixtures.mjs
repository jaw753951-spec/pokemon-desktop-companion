/**
 * The Pokémon and the bag most of the engine tests are written around.
 */
import { Rng } from '../../../app/renderer/core/rng.mjs';
import { speciesIdBySlug } from '../../../app/renderer/core/data.mjs';
import { settleForme } from '../../../app/renderer/engine/forms.mjs';
import { createPokemon, maxHp, setMove } from '../../../app/renderer/engine/pokemon.mjs';

/**
 * A Pokémon with settled genes, so a number in a test means something: every
 * individual value at its highest, a neutral nature, empty hands, full health.
 *
 * @param {string|number} species its slug or its number
 * @param {number} level
 * @param {string[]} [moves] its own level's when none are given
 * @param {{ability?: string|null, item?: string|null, roll?: Record<string, any>}} [more]
 *   `roll` goes to `createPokemon`
 */
export function settled(species, level, moves = [], { ability = null, item = null, roll = {} } = {}) {
  const id = typeof species === 'number' ? species : speciesIdBySlug(species);
  if (!id) throw new Error(`no species ${species}`);
  const pokemon = createPokemon(new Rng(1), id, level, { ivFloor: 31, shiny: false, ...roll });
  pokemon.nature = 'hardy';
  pokemon.heldItem = item;
  settleForme(pokemon);
  if (moves.length) {
    pokemon.moves = [];
    moves.forEach((move, index) => setMove(pokemon, index, move));
  }
  if (ability) pokemon.ability = ability;
  pokemon.hp = maxHp(pokemon);
  return pokemon;
}

/**
 * A session with just a bag and a companion, which is all an item needs.
 *
 * @param {Record<string, number>} contents
 * @param {any} active
 * @param {Record<string, any>} [more] anything else the test asks of it
 */
export function bagOf(contents, active, more = {}) {
  return /** @type {any} */ ({
    bag: { ...contents },
    active,
    machines: [],
    countOf(/** @type {string} */ slug) {
      return this.bag[slug] ?? 0;
    },
    addItem(/** @type {string} */ slug, count = 1) {
      this.bag[slug] = this.countOf(slug) + count;
    },
    removeItem(/** @type {string} */ slug, count = 1) {
      const left = this.countOf(slug) - count;
      if (left < 0) return false;
      if (left) this.bag[slug] = left;
      else delete this.bag[slug];
      return true;
    },
    ...more,
  });
}
