import { nicknameButton } from './nickname-button.mjs';
import { walkerPortrait } from './portrait.mjs';
/**
 * The Box tab: every Pokémon caught so far, in the grid the main series uses.
 *
 * Selecting one offers the same four actions the games do — take it along,
 * move it to another space, release it, or back out — and two more: marking
 * it a favourite, which keeps it in the top rows under a yellow star, and
 * looking it over, which opens its details in a panel beside the grid.
 *
 * The box has no limit: it grows a row at a time as it fills.
 *
 * A search box above it narrows it to the Pokémon of a name — the species'
 * or a nickname — gathered at the top of the grid. Moving one shows the
 * whole box again, to choose its new space in, until it is put down.
 */
import { artPath, moveOf, speciesOf } from '../core/data.mjs';
import { url } from '../core/bridge.mjs';
import { standingTypes } from '../engine/forms.mjs';
import { typeChip } from './typechip.mjs';
import { button, el, scrollable, setChildren, shinyMark } from '../core/dom.mjs';
import { name as localized, t } from '../core/i18n.mjs';
import { levelOf, matchesName, nameOf, statsOf } from '../engine/pokemon.mjs';
import { BOX_SORTS } from '../engine/session.mjs';
import { championIcon } from './badges.mjs';
import { pictureLoader } from './pictureloader.mjs';
import { chooseAction, confirm } from './dialog.mjs';

/** Spaces to a row, as the grid lays them out, and the rows always shown. */
const ROW = 10;
const MIN_ROWS = 5;

/**
 * What the box keeps between re-renders.
 *
 * @typedef {{
 *   moving?: number|null,
 *   boxQuery?: string,
 *   onPick?: (pokemon: import('../engine/pokemon.mjs').Pokemon) => void,
 *   trade?: any,
 * }} BoxState
 */
/**
 * The box is laid out once when the tab opens, and from then on put right
 * where it changed rather than built again: moving, marking, sorting or
 * swapping a Pokémon redraws the spaces, but each Pokémon keeps the space it
 * was drawn in, picture and all, wherever it moves to. Building every space
 * afresh set every picture in the box up again on each press.
 *
 * And a picture is only fetched once its space comes near the window: a box of
 * hundreds opens on its first few rows, and the rest arrive as it scrolls —
 * see {@link pictureLoader} for why a fast scroll does not fetch everything
 * it passes.
 *
 * @param {import('../core/app.mjs').App} app
 * @param {import('../engine/session.mjs').Session} session
 * @param {BoxState} state
 * @returns {HTMLElement}
 */
export function boxTab(app, session, state) {
  const grid = scrollable(el('div.box-grid'));
  const hint = el('div.box-hint');
  const detail = scrollable(el('aside.box-detail', { hidden: true }));
  let selected = null;
  const select = (pokemon) => {
    selected = pokemon;
    update();
  };
  const sort = el('div.box-sort');
  // Made once and never rebuilt, so the caret stays where it is as the grid
  // narrows under each letter.
  const search = /** @type {HTMLInputElement} */ (el('input.item-search.box-search', {
    type: 'search',
    value: state.boxQuery ?? '',
    placeholder: ' ',
    'aria-label': t('box.search'),
    onInput: () => {
      state.boxQuery = search.value;
      update();
    },
  }));
  const head = el('div.box-head', {}, [hint, search, sort]);

  const pictures = pictureLoader(grid, ROW);

  /** The space each Pokémon is drawn in. @type {Map<any, HTMLElement>} */
  let drawn = new Map();
  /** The search the grid was last narrowed by. */
  let shownQuery = (state.boxQuery ?? '').trim();

  const update = () => {
    const moving = state.moving ?? null;
    if (selected && !session.box.includes(selected)) selected = null;
    detail.hidden = !selected || moving !== null;
    setChildren(detail, detail.hidden ? [] : [pokemonDetails(app, session, selected, state, update, () => select(null))]);
    const [hintText, sortButtons] = header(app, session, state, update);
    hint.textContent = hintText;
    setChildren(sort, sortButtons);
    sort.hidden = moving !== null || !!state.onPick || !!state.trade;
    search.hidden = moving !== null;
    // Only while nothing is being moved: a Pokémon is put down in the whole box.
    const query = moving === null ? (state.boxQuery ?? '').trim() : '';

    // Every space in use and at least one free one, in whole rows; or, under
    // a search, the Pokémon it finds and no space besides.
    const spaces = query ? session.box.length : Math.max(MIN_ROWS, Math.ceil((session.box.length + 1) / ROW)) * ROW;
    /** @type {Map<any, HTMLElement>} */
    const next = new Map();
    const children = [];
    for (let index = 0; index < spaces; index++) {
      const pokemon = session.box[index] ?? null;
      if (query && !matchesName(pokemon, query)) continue;
      if (!pokemon) {
        children.push(emptySpace(app, session, index, state, update));
        continue;
      }
      const path = artPath(pokemon) ?? '';
      let node = drawn.get(pokemon);
      if (!node || node.dataset.art !== path) node = filledSpace(app, session, pokemon, path, state, update, select);
      dress(node, pokemon, moving === index);
      node.classList.toggle('box-selected', pokemon === selected);
      next.set(pokemon, node);
      children.push(node);
    }
    if (query && !children.length) children.push(el('div.empty.box-none', { text: t('box.noMatch') }));
    grid.replaceChildren(...children);
    // A new search starts at the top of what it found.
    if (query !== shownQuery) grid.scrollTop = 0;
    shownQuery = query;
    drawn = next;
    pictures.refresh();
  };
  update();

  return el('div.tab-body.box-tab', {}, [head, el('div.box-content', {}, [grid, detail])]);
}

/**
 * The count, or what to do while a Pokémon is being moved, and the sort
 * buttons.
 *
 * @param {import('../core/app.mjs').App} app
 * @param {import('../engine/session.mjs').Session} session
 * @param {BoxState} state
 * @param {() => void} update
 * @returns {[string, HTMLElement[]]}
 */
function header(app, session, state, update) {
  const moving = state.moving !== null && state.moving !== undefined;
  return [
    moving ? t('box.moveTarget') : t('box.count', { count: session.box.filter(Boolean).length }),
    moving ? [] : [
      button(t(SORT_LABELS[session.boxSort.key]), () => sortMenu(app, session, update), { className: 'small' }),
      // Which way round, beside it: one press turns the box over.
      el('button.btn.small.box-sort-way', {
        type: 'button',
        text: session.boxSort.reverse ? '↓' : '↑',
        title: t(session.boxSort.reverse ? 'box.sortReverse' : 'box.sortForward'),
        'aria-label': t(session.boxSort.reverse ? 'box.sortReverse' : 'box.sortForward'),
        onClick: () => {
          session.sortBox(session.boxSort.key, !session.boxSort.reverse);
          app.audio.blip('confirm');
          update();
        },
      }),
    ],
  ];
}

/** What each order is called, on its button and in its menu. */
const SORT_LABELS = /** @type {const} */ ({ dex: 'box.sortDex', caught: 'box.sortCaught', clear: 'box.sortClear', shiny: 'box.sortShiny' });

/**
 * Ask which order to put the box in, and put it in that order the way round
 * it already is. Favourites stay at the top whichever it is.
 *
 * @param {import('../core/app.mjs').App} app
 * @param {import('../engine/session.mjs').Session} session
 * @param {() => void} update
 */
async function sortMenu(app, session, update) {
  const key = await chooseAction(
    app,
    t('box.sort'),
    BOX_SORTS.map((value) => ({ value, label: t(SORT_LABELS[value]) })),
  );
  if (!key) return;
  session.sortBox(key, session.boxSort.reverse);
  app.audio.blip('confirm');
  update();
}

/**
 * A free space: somewhere to put the Pokémon being moved, and nothing
 * otherwise.
 *
 * @param {import('../core/app.mjs').App} app
 * @param {import('../engine/session.mjs').Session} session
 * @param {number} index
 * @param {BoxState} state
 * @param {() => void} update
 */
function emptySpace(app, session, index, state, update) {
  const moving = state.moving ?? null;
  return el(`button.box-space.empty${moving === null ? '' : '.target'}`, {
    type: 'button',
    onClick: () => {
      if (state.moving === null || state.moving === undefined) return;
      moveTo(session, state.moving, index);
      state.moving = null;
      app.audio.blip('confirm');
      update();
    },
  });
}

/**
 * A Pokémon's space. It goes wherever the Pokémon does, so a press looks up
 * where that is now rather than remembering where it was drawn.
 *
 * @param {import('../core/app.mjs').App} app
 * @param {import('../engine/session.mjs').Session} session
 * @param {any} pokemon
 * @param {string} path its picture
 * @param {BoxState} state
 * @param {() => void} update
 */
function filledSpace(app, session, pokemon, path, state, update, select) {
  // Its picture is put up by the box's `pictureLoader` once it is near the
  // window.
  const picture = /** @type {HTMLImageElement} */ (el('img', { alt: '', decoding: 'async', dataset: { path } }));

  return el('button.box-space', {
    type: 'button',
    dataset: { art: path },
    onClick: () => {
      const index = session.box.indexOf(pokemon);
      if (index < 0) return;
      if (state.onPick) return state.onPick(pokemon);
      if (state.moving !== null && state.moving !== undefined) {
        moveTo(session, state.moving, index);
        state.moving = null;
        app.audio.blip('confirm');
        update();
        return;
      }
      app.audio.blip('select');
      // Putting one up for a trade is all a trade opens the box for: its
      // details, with the button that offers it.
      if (state.trade) return select(pokemon);
      void openMenu(app, session, pokemon, update, state, select);
    },
  }, [picture]);
}

/**
 * What a Pokémon's space says about it now: its name and level, its marks,
 * and whether it is the one being moved. The picture stays as it is.
 *
 * @param {HTMLElement} node
 * @param {any} pokemon
 * @param {boolean} moving
 */
function dress(node, pokemon, moving) {
  const species = speciesOf(pokemon.speciesId);
  node.title = `${pokemon.nickname || localized(species?.name, '')} ${t('slot.level', { level: levelOf(pokemon) })}`;
  node.classList.toggle('moving', moving);
  const picture = /** @type {Node} */ (node.firstChild);
  setChildren(node, [
    picture,
    shinyMark(pokemon),
    pokemon.favorite ? el('i.favorite-mark') : null,
    // The crown of a Pokémon that has beaten the League.
    pokemon.champion ? el('i.champion-pin', {}, [championIcon()]) : null,
  ]);
}

/**
 * @param {import('../core/app.mjs').App} app
 * @param {import('../engine/session.mjs').Session} session
 * @param {import('../engine/pokemon.mjs').Pokemon} pokemon
 * @param {BoxState} state
 * @param {() => void} update
 * @param {() => void} close
 */
function pokemonDetails(app, session, pokemon, state, update, close) {
  const appearance = pokemon;
  const label = nameOf(pokemon);

  const stats = statsOf(appearance);
  const moves = (pokemon.moves ?? []).filter((slot) => slot?.move);
  // Opened from a friend trade: the one thing to do with it is put it up.
  const trade = state.trade;
  const tradeNote = trade ? trade.blocked?.(pokemon) ?? null : null;
  const tradeActions = trade
    ? el('div.box-detail-actions', {}, [
        tradeNote
          ? el('span.meta', { text: tradeNote })
          : button(trade.label, () => trade.addPokemon(pokemon), { className: 'small primary' }),
      ])
    : null;
  return el('div', {}, [
    el('div.box-detail-title', {}, [
      el('strong', { text: pokemon.nickname || label, title: label }),
      shinyMark(pokemon), nicknameButton(app, session, pokemon, update),
    ]),
    walkerPortrait(appearance, { maxHeight: 78, label, animateParts: true }),
    el('div', { text: t('slot.level', { level: levelOf(pokemon) }) }),
    el('div.pokemon-types', {}, standingTypes(appearance).map((type) => typeChip(type))),
    tradeActions,
    el('div', { text: t('pokemon.hp') + ' ' + Math.max(0, Math.round(pokemon.hp)) + '/' + stats.hp }),
    el('dl.box-detail-stats', {}, ['atk', 'def', 'spa', 'spd', 'spe'].flatMap((key) => [
      el('dt', { text: t(`stat.${key}`) }),
      el('dd', { text: String(stats[key]) }),
    ])),
    el('div.box-detail-moves', {}, [
      el('strong', { text: t('pokemon.moves') }),
      ...moves.map((slot) => {
        const move = moveOf(slot.move);
        const name = localized(move?.name, slot.move);
        const power = move?.power > 0 ? move.power : '—';
        return el('div', { text: name + ' · ' + t('move.power') + ' ' + power });
      }),
    ]),
    // What to do with it is asked from the menu its space opens.
    trade ? null : el('div.box-detail-actions', {}, [
      button(t('common.close'), close, { className: 'small' }),
    ]),
  ]);
}

/**
 * The menu a Pokémon's space opens: what to do with it, or a look at it.
 *
 * @param {import('../core/app.mjs').App} app
 * @param {import('../engine/session.mjs').Session} session
 * @param {any} pokemon
 * @param {() => void} update
 * @param {BoxState} state
 * @param {(pokemon: any) => void} select opens its details beside the grid
 */
async function openMenu(app, session, pokemon, update, state, select) {
  const choice = await chooseAction(app, nameOf(pokemon), [
    { value: 'switch', label: t('box.switch') },
    { value: 'move', label: t('box.move') },
    { value: 'favorite', label: pokemon.favorite ? t('box.unfavorite') : t('box.makeFavorite') },
    { value: 'info', label: t('box.info') },
    { value: 'release', label: t('box.release'), danger: true },
  ]);
  if (!choice) return;
  if (choice === 'info') {
    select(pokemon);
    return;
  }
  const index = session.box.indexOf(pokemon);
  if (index !== -1) await runBoxAction(app, session, index, update, state, choice);
}

async function runBoxAction(app, session, index, update, state, choice) {
  const pokemon = session.box[index];
  if (!pokemon) return;
  const label = nameOf(pokemon);

  if (choice === 'favorite') {
    app.audio.blip('confirm');
    session.toggleFavorite(index);
    update();
    return;
  }

  if (choice === 'switch') {
    session.switchActive(index);
    app.toast(t('box.switched', { name: label }));
    app.audio.playCry(session.active.speciesId);
    update();
    return;
  }

  if (choice === 'move') {
    state.moving = index;
    update();
    return;
  }

  if (choice === 'release') {
    if (!(await confirm(app, t('box.releaseConfirm'), { danger: true }))) return;
    // A fused Calyrex's steed stays behind, back in the box.
    const rider = session.release(index);
    const back = rider ? ` ${t('items.formePartnerBack', { partner: nameOf(rider) })}` : '';
    app.toast(`${t('box.released', { name: label })}${back}`);
    update();
  }
}

/**
 * Swap two spaces. Moving onto an empty space leaves the original empty, which
 * is how the games' box cursor behaves.
 *
 * @param {import('../engine/session.mjs').Session} session
 * @param {number} from
 * @param {number} to
 */
function moveTo(session, from, to) {
  if (from === to) return;
  while (session.box.length <= Math.max(from, to)) session.box.push(null);
  const moved = session.box[from];
  session.box[from] = session.box[to] ?? null;
  session.box[to] = moved;
}
