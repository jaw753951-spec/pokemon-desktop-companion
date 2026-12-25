/**
 * What both sides of a battle or a trade between friends go by: the room's
 * numbers, and how a turn's choice is written. The host's window, the guest's
 * and the engine all read them from here.
 */

/** Both windows must speak the same version of the room's protocol. */
export const PROTOCOL = 13;

/** A trade has ten places, Pokémon and items together. */
export const TRADE_SLOTS = 10;
/** The pockets a trade takes items from: every one but the key items'. */
export const TRADE_POCKETS = ['medicine', 'misc', 'berries', 'pokeballs', 'machines'];

export const CHAT_MAX = 120;
export const STAKE_MAX = 1000000;

/**
 * The rules two friends agree on before a battle. Every field has a short
 * list of allowed values; anything else is refused.
 */
export const RULE_CHOICES = {
  teamSize: [1, 2, 3, 4, 5, 6],
  entrySize: [1, 2, 3, 4, 5, 6],
  turnSeconds: [5, 10, 15, 20, 30, 45, 60],
  prepSeconds: [30, 60, 90, 120, 180],
  format: ['single'],
  moveChoice: ['manual', 'auto'],
  level: [0, 50, 100],
  heldItems: [true, false],
  speciesClause: [false, true],
};

/*
 * A turn's choice is one number: the place in the party of the Pokémon to
 * send out, AUTO_ATTACK, or a move slot counted from FRIENDLY_MOVE — or from
 * FRIENDLY_MEGA, to Mega Evolve first.
 */
export const AUTO_ATTACK = -1;
export const FRIENDLY_MOVE = 100;
export const FRIENDLY_MEGA = 200;
/** Mega Evolve, then attack as the auto-battle would. */
export const FRIENDLY_MEGA_AUTO = 299;

const slotFrom = (/** @type {number} */ choice, /** @type {number} */ base) =>
  Number.isInteger(choice) && choice >= base && choice < base + 4 ? choice - base : -1;

/**
 * The move slot a choice picks, or -1 when it picks none.
 * @param {number} choice
 */
export const chosenSlot = (choice) => Math.max(slotFrom(choice, FRIENDLY_MOVE), slotFrom(choice, FRIENDLY_MEGA));

/**
 * Whether a choice Mega Evolves first.
 * @param {number} choice
 */
export const choosesMega = (choice) => choice === FRIENDLY_MEGA_AUTO || slotFrom(choice, FRIENDLY_MEGA) >= 0;
