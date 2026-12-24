/**
 * How the Pokémon whose body shape tells it wrong get along the road.
 *
 * The games' data files a species by its outline — a Mew is "upright", a
 * Metagross "heads", a Pichu four-legged — and most outlines do say how
 * something moves. These are the ones that do not, looked over one by one.
 */

/** @typedef {import('./companion-motion.mjs').Motion} Motion */

/** @type {Partial<Record<Motion, number[]>>} */
const BY_SPECIES = {
  // Diglett, Dugtrio, Wiglett and Wugtrio, in the ground they stand in.
  burrow: [50, 51, 960, 961, 10105, 10106],
  swim: [130],
  hover: [384],
  walk: [
    25, 52, 83, 157, 161, 172, 212, 225, 402, 417, 418, 419, 504, 549, 552, 566, 572, 573, 587, 614, 617, 689, 709,
    724, 735, 758, 794, 816, 865, 900, 924, 925, 949, 967,
    10107, 10126, 10161, 10166, 10170, 10233, 10237, 10244, 10272,
  ],
  quadruped: [376, 487, 525, 526, 545, 932],
  // On the ground and without a step: what crawls, creeps, rolls or shuffles.
  slither: [
    86, 87, 88, 89, 90, 91, 100, 101, 102, 132, 138, 139, 191, 204, 205, 224, 266, 268, 316, 317, 363, 364, 365, 366,
    420, 541, 544, 590, 591, 597, 598, 616, 618, 688, 728, 729, 730, 748, 767, 808, 837, 850, 851, 852, 853, 870, 871,
    883, 965, 966, 978, 1000, 1011, 1019,
    10112, 10113, 10180, 10231, 10232,
  ],
  // Off the ground: what flies, floats or swims.
  glide: [
    63, 116, 117, 151, 176, 187, 188, 189, 230, 251, 292, 313, 314, 367, 368, 374, 385, 480, 481, 482, 488, 490, 491,
    517, 518, 582, 583, 635, 679, 681, 690, 691, 738, 742, 780, 781, 797, 798, 803, 885, 887, 954, 993,
    10100,
  ],
};

/** The formes that move otherwise than their species. @type {Partial<Record<Motion, string[]>>} */
const BY_FORME = {
  walk: ['starmie-mega', 'falinks-mega', 'darmanitan-galar-zen'],
  quadruped: [
    'palkia-origin', 'landorus-therian', 'zygarde-10', 'necrozma-dusk', 'calyrex-ice', 'calyrex-shadow',
    'enamorus-therian',
  ],
  slither: ['slowbro-mega', 'gengar-mega', 'darmanitan-zen'],
  glide: [
    'raichu-mega-x', 'raichu-mega-y', 'clefable-mega', 'alakazam-mega', 'pinsir-mega', 'mewtwo-mega-y', 'banette-mega',
    'metagross-mega', 'garchomp-mega-z', 'giratina-origin', 'delphox-mega', 'greninja-mega', 'meowstic-mega',
    'meowstic-female-mega', 'malamar-mega', 'tatsugiri-mega',
  ],
};

/**
 * @template T
 * @param {Partial<Record<Motion, T[]>>} lists
 * @returns {Map<T, Motion>}
 */
const index = (lists) => new Map(Object.entries(lists).flatMap(([motion, all]) => all.map((one) => /** @type {[T, Motion]} */ ([one, motion]))));

export const SPECIES_GAITS = index(BY_SPECIES);
export const FORME_GAITS = index(BY_FORME);
