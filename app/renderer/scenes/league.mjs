/**
 * The Pokémon League.
 *
 * Opens once eight badges are in hand. Which region's Elite Four and Champion
 * you face is rolled each time you walk in — the four and their champion are
 * one line-up and travel together, so a challenge is always somebody's real
 * league rather than a pick-and-mix. Between rounds the companion is fully
 * restored and you choose whether to go straight on or to prepare: the bag,
 * with the shop where the box would be, opened over the challenge, which
 * closing brings you back from. A companion already crowned may come back for
 * the same climb, without the prize money, or the ceremony and the prize at
 * the top of it.
 */
import { VIEW_HEIGHT, VIEW_WIDTH } from '../../shared/constants.mjs';
import { loadImage } from '../core/assets.mjs';
import { url } from '../core/bridge.mjs';
import { gameData, speciesOf } from '../core/data.mjs';
import { stableHash } from '../core/rng.mjs';
import { button, el, setChildren } from '../core/dom.mjs';
import { name as localized, t } from '../core/i18n.mjs';
import { createPokemon, fullyHeal, nameOf } from '../engine/pokemon.mjs';
import { capRoster, evolveToLevel, giveMegaStone, giveTrainerItems, LEAGUE_PARTY_CAP } from '../engine/encounter.mjs';
import { backdropForLeagueRound, drawBackdrop, loadRoom } from '../render/backdrop.mjs';
import { inFieldSpace } from '../render/field.mjs';
import { alreadyOwned, earn, formatMoney, lossFor, prizeFor } from '../engine/shop.mjs';
import { restockBerry } from '../engine/items.mjs';
import { battleScene } from './battle.mjs';
import { hallOfFameScene } from './halloffame.mjs';
import { inventoryScene } from '../ui/inventory.mjs';
import { shutter } from '../ui/shutter.mjs';

/**
 * How many screen pixels each of a portrait's own is drawn as. One and a half,
 * not two: at twice its size a figure filled the room from the plate to the
 * buttons. A half step keeps every pixel even at the default window size.
 */
const PORTRAIT_SCALE = 1.5;

/**
 * The same for a Game Boy Advance portrait. Those were drawn for a 64-pixel
 * frame, and a standing adult in one is about 60 pixels tall; the DS games and
 * PokéRogue drew their people nearer 78. At one scale, Johto's Koga stood a
 * head shorter than Karen beside him. A third larger brings them level.
 */
const GBA_PORTRAIT_SCALE = 2;

/** The tallest a portrait is drawn: twice the tallest there is, near enough. */
const PORTRAIT_HEIGHT = 172;

/**
 * The level each round's team stands at: the Elite Four in order, then the
 * champion.
 *
 * Fixed rather than pitched against the challenger. A league levelled to
 * whoever walked in was the same climb at level 50 as at 90, so there was
 * nothing to train for; this one sits in the 70s, where the eighth badge
 * comes (see `BADGE_LEVELS`), and the champion at 80 at the top of it.
 */
export const LEAGUE_LEVELS = [70, 72, 74, 76, 80];

/**
 * From the third journey on, the League is a harder climb: higher levels,
 * near-perfect individual values and trained effort values, up to Lv.88 for
 * the champion.
 */
export const HARD_LEAGUE_LEVELS = [74, 77, 80, 83, 88];

/**
 * The level for one round of a league of so many, the last always the
 * champion's.
 *
 * @param {number} index
 * @param {number} count
 * @param {boolean} [hard] the third journey or later
 */
export function leagueLevel(index, count, hard = false) {
  const levels = hard ? HARD_LEAGUE_LEVELS : LEAGUE_LEVELS;
  const last = levels.length - 1;
  return index >= count - 1 ? levels[last] : levels[Math.min(index, last - 1)];
}

/**
 * @param {{
 *   session: import('../engine/session.mjs').Session,
 *   onLeave: () => void,
 *   onCrowned: () => void,
 * }} options
 * @returns {import('../core/app.mjs').Scene}
 */
export function leagueScene({ session, onLeave, onCrowned }) {
  const league = resolveLeague(session);
  const rounds = [...league.eliteFour, league.champion];

  // A challenge left part-way — the game closed in the middle of it — picks
  // up where it stood: the same league, at the round reached.
  let index = Math.min(Math.max(0, session.leagueRun?.round ?? 0), rounds.length - 1);
  let busy = false;
  /**
   * The room each round is challenged in, drawn behind the challenge screen,
   * by the round's number; nothing for one still on its way in.
   * @type {Map<number, HTMLImageElement|null>}
   */
  const rooms = new Map();

  // Asked for as `loadImage` asks, so a portrait `prepare` has already
  // brought in is there the moment it is named.
  const portrait = /** @type {HTMLImageElement} */ (el('img.league-portrait', { alt: '', crossOrigin: 'anonymous' }));
  /** The scale of the portrait being shown, set with its picture. */
  let portraitScale = PORTRAIT_SCALE;
  // Shown larger than its own size, by its scale, and no more than the frame
  // it stands in holds: at its own size it stood a third the height of the
  // room it was waiting in.
  const sizePortrait = () => {
    if (!portrait.complete || !portrait.naturalHeight) return;
    const scale = Math.min(portraitScale, PORTRAIT_HEIGHT / Math.max(1, portrait.naturalHeight));
    portrait.style.width = `${Math.round(portrait.naturalWidth * scale)}px`;
    portrait.style.height = `${Math.round(portrait.naturalHeight * scale)}px`;
  };
  portrait.addEventListener('load', sizePortrait);
  // Feet on one line, whoever is standing there, so nothing moves between rounds.
  const figure = el('div.league-figure', {}, [portrait]);
  // Who is waiting, on one plate: what they are, small, over their name.
  const title = el('span.league-title');
  const nameLine = el('span.league-name');
  const caption = el('div.league-caption', {}, [title, nameLine]);
  const actions = el('div.league-actions');

  return {
    keepBelow: true,

    mount(app) {
      app.audio.playMusic(gameData().bgm.cues.league ?? null);
      render(app);
      void prepare(index);

      return el('div.screen.league-screen', {}, [
        // Named first, over the figure, as a card names who is on it.
        caption,
        figure,
        actions,
      ]);
    },

    render(context) {
      const room = rooms.get(index);
      if (!room) {
        context.fillStyle = 'rgba(8, 10, 20, 0.88)';
        context.fillRect(0, 0, VIEW_WIDTH, VIEW_HEIGHT);
        return;
      }
      // The room itself, dimmed enough for the portrait and the buttons in
      // front of it to stay legible.
      inFieldSpace(context, (field) => drawBackdrop(field, room));
      context.fillStyle = 'rgba(8, 10, 20, 0.5)';
      context.fillRect(0, 0, VIEW_WIDTH, VIEW_HEIGHT);
    },
  };

  /** @param {import('../core/app.mjs').App} app */
  function render(app) {
    const round = rounds[index];
    const last = index === rounds.length - 1;

    title.textContent = `${localized(league.name, league.region)} ${t(last ? 'league.champion' : 'league.eliteFour')}`;
    nameLine.textContent = localized(round.name, round.id);

    const art = portraitFor(round);
    portrait.hidden = !art;
    if (art) {
      portraitScale = gameData().actors?.portraits?.[art.name]?.gba ? GBA_PORTRAIT_SCALE : PORTRAIT_SCALE;
      portrait.src = url('assets', portraitPath(art));
      sizePortrait();
    }
    // Somebody nobody drew is a shape, not another person's face.
    portrait.classList.toggle('silhouette', Boolean(art && !art.own));

    setChildren(actions, [
      button(t('league.next'), () => startRound(app), { className: 'primary', disabled: busy }),
      // Preparing is the bag, opened over the challenge: the run stays where
      // it is, and closing the bag comes back to this screen rather than
      // out onto the road. The bag has the shop in the box's place: nobody
      // is swapped in mid-challenge.
      button(t('league.prepare'), () => {
        app.audio.blip('select');
        app.push(inventoryScene({
          session,
          // No box: the companion that walked in is the one that fights.
          // The shop takes its place, for stocking up between rounds.
          tabs: ['pokemon', 'items', 'shop'],
          onClose: () => {
            app.pop();
            render(app);
          },
        }));
      }, { disabled: busy }),
    ]);
  }

  /**
   * Bring in what a round's challenge screen shows — its room and whoever is
   * waiting in it — so the screen can come up with both already there.
   *
   * @param {number} at the round's number
   */
  async function prepare(at) {
    const art = portraitFor(rounds[at]);
    const [room] = await Promise.all([
      loadRoom(backdropForLeagueRound(at, rounds.length)),
      art && loadImage(portraitPath(art)).catch(() => null),
    ]);
    rooms.set(at, room);
  }

  /** @param {import('../core/app.mjs').App} app */
  function startRound(app) {
    if (busy) return;
    busy = true;

    const round = rounds[index];
    const last = index === rounds.length - 1;
    // The next room is fetched while this one's fight is on.
    const upcoming = last ? null : prepare(index + 1);

    const hard = session.laterRun;
    const foes = buildParty(session, round, leagueLevel(index, rounds.length, hard), hard);
    app.push(
      battleScene({
        session,
        foes,
        trainer: round,
        leagueRound: true,
        // Each of the four and the champion stands in their room before
        // their first ball, as a gym leader does in the gym.
        presented: true,
        backdrop: backdropForLeagueRound(index, rounds.length),
        // Fought indoors, in their rooms: the road's rain or sandstorm
        // outside has no business on the field.
        weather: null,
        music: gameData().bgm.cues[last ? 'battleChampion' : 'battleEliteFour'],
        // The battle is taken down last, once whatever comes after it is
        // ready to be seen. Taken down first, it left the room just fought in
        // on screen for as long as the save and the next room took.
        onFinish: async (result) => {
          if (result.outcome === 'draw') {
            session.heal();
            await saveCheckpoint(app);
            backToHall(app);
            return;
          }

          if (result.outcome !== 'won') {
            // A loss ends the challenge rather than the run: the companion is
            // sent back to the field on its last hit point, and to the rest
            // stop the field will now put in its way.
            session.leagueRun = null;
            const paid = lossFor(session);
            if (paid > 0) earn(session, -paid);
            session.blackOut();
            await saveCheckpoint(app);
            app.pop();
            app.toast([t('battle.lost'), paid > 0 ? t('money.paid', { amount: formatMoney(paid) }) : null].filter(Boolean).join('\n'));
            onLeave();
            return;
          }

          // The League pays the best prizes there are — once: a companion
          // already crowned climbs it again for the fights alone.
          const prize = session.champion ? 0 : prizeFor(foes, 'league');
          if (prize > 0) {
            earn(session, prize);
            app.toast(t('money.prize', { amount: formatMoney(prize) }), 2600);
          }

          // Every round is followed by a full restore, as the games' league
          // does — and a hand the round emptied is given a berry from the
          // bag, as the bag's restock setting does after any fight.
          session.heal();
          const berry = restockBerry(session, session.active);

          if (last) {
            await crown(app);
            return;
          }

          if (session.leagueRun) session.leagueRun.round = index + 1;
          await Promise.all([saveCheckpoint(app), upcoming]);
          index++;
          backToHall(app);
          app.toast(berry
            ? `${t('league.healed')}\n${t('items.restocked', { name: localized(gameData().items[berry]?.name, berry) })}`
            : t('league.healed'));
        },
      }),
    );
  }

  /**
   * From a finished battle to the challenge screen, set for the round ahead.
   * @param {import('../core/app.mjs').App} app
   */
  function backToHall(app) {
    busy = false;
    render(app);
    app.pop();
    // Without this the round's battle theme carried on looping over it.
    app.audio.playMusic(gameData().bgm.cues.league ?? null);
  }

  /** @param {import('../core/app.mjs').App} app */
  async function saveCheckpoint(app) {
    try {
      await session.save();
    } catch (error) {
      console.error(error);
      app.toast(t('save.leagueFailed'), 4000);
    }
  }

  /**
   * The champion is beaten: from the battle to the Hall of Fame — or, for a
   * companion that already stands in it, straight home.
   * @param {import('../core/app.mjs').App} app
   */
  async function crown(app) {
    const reward = championPrize(session);
    if (!reward) {
      session.leagueRun = null;
      await saveCheckpoint(app);
      shutter({
        onShut: () => {
          app.pop();
          app.toast(t('league.wentHome'));
          onCrowned();
        },
      });
      return;
    }
    session.addItem(reward);
    session.champion = true;
    session.champions.add(session.active.speciesId);
    session.leagueRegion = league.region;
    session.leagueRun = null;
    await saveCheckpoint(app);

    // The champion is entered into the Hall of Fame before anything else is
    // said, as the games do; the prize and the way home are read out after,
    // once the shutter has closed on the ceremony and opened on the road.
    const name = nameOf(session.active);
    app.pop();
    app.push(hallOfFameScene({
      pokemon: session.active,
      league,
      onFinish: () => shutter({
        onShut: () => {
          app.pop();
          const prize = t('league.reward', { item: localized(gameData().items[reward]?.name, reward) });
          app.toast(`${t('league.crowned', { name })}\n${prize}\n${t('league.wentHome')}`, 5000);
          onCrowned();
        },
      }),
    }));
  }
}

/**
 * What a title in the League is worth: a Shiny Charm the first time, and a
 * Master Ball for every companion crowned after — one charm is all anybody
 * keeps, and the League is the only place it comes from. Nothing for one that
 * holds the title already and came back to defend it.
 *
 * @param {import('../engine/session.mjs').Session} session before it is crowned
 * @returns {string|null}
 */
export function championPrize(session) {
  if (session.champion) return null;
  const first = !alreadyOwned(session, 'shiny-charm') && Boolean(gameData().items['shiny-charm']);
  return first ? 'shiny-charm' : 'master-ball';
}

/** @param {{name: string}} art */
const portraitPath = (art) => `trainers/portraits/${art.name}.png`;

/**
 * The picture to put a name to.
 *
 * Hoenn's league was drawn by the game this art all comes from, and Kanto's
 * and Johto's people were drawn by two others the pipeline also reads. Nobody
 * from Sinnoh onwards was ever drawn on a Game Boy Advance, and there is no
 * honest way to invent a likeness — and a stand-in shown in full colour under
 * a real person's name reads as the wrong person (Iris was met as somebody
 * else's dragon tamer). So they are shown as a silhouette of a trainer of
 * their speciality: a figure, and no false face. The choice is fixed by the
 * person's own id, so the same champion is met by the same shape every time.
 *
 * @param {any} trainer
 * @returns {{name: string, own: boolean}|null}
 */
function portraitFor(trainer) {
  const portraits = gameData().actors?.portraits ?? {};
  if (trainer.portrait && portraits[trainer.portrait]) return { name: trainer.portrait, own: true };

  const classes = (gameData().trainerClasses ?? []).filter(
    (entry) => entry.portrait && portraits[entry.portrait] && (!trainer.type || entry.types?.includes(trainer.type)),
  );
  if (classes.length === 0) return null;

  return { name: classes[stableHash(trainer.id ?? '') % classes.length].portrait, own: false };
}

/**
 * The league this challenge faces, rolled from every line-up the game ships.
 *
 * A line-up is a set: the Elite Four a region sends out and the champion
 * waiting behind them are the people of one game, and splitting them would
 * make the ladder a collection of strangers. So one whole league is drawn, and
 * the region is remembered only to say afterwards which one was beaten.
 *
 * A league may also carry `alternates` — people who share one seat, where the
 * games themselves let a roster differ (Alola's fourth seat is Hala's or
 * Molayne's depending on the game). One of them is rolled at the door and
 * walks in with the four, so a challenge still faces four and a champion —
 * and the same challenger meets the same four all the way through, because
 * the roll is made once, here, and not again between rounds.
 *
 * @param {import('../engine/session.mjs').Session} session
 */
export function resolveLeague(session) {
  const leagues = gameData().leagues ?? [];
  if (leagues.length === 0) return generatedLeague(session);

  // A challenge already under way is picked up again, not rolled afresh — the
  // same league, the same four, and the fourth seat's same occupant.
  const run = session.leagueRun;
  const resumed = run ? leagues.find((entry) => entry.region === run.region) : null;
  const chosen = resumed ?? session.rng.pick(leagues);

  const league = { ...chosen, eliteFour: [...chosen.eliteFour] };
  let alternate = null;
  if (chosen.alternates?.length) {
    alternate = (resumed && chosen.alternates.find((entry) => entry.id === run?.alternate)) || session.rng.pick(chosen.alternates);
    league.eliteFour.push(alternate);
  }
  delete league.alternates;

  session.leagueRegion = chosen.region;
  session.leagueRun = { region: chosen.region, alternate: alternate?.id ?? null, round: resumed ? run?.round ?? 0 : 0 };
  return league;
}

/**
 * A stand-in league for a checkout with no authored rosters: four type
 * specialists and a champion with a mixed team, so the ending is reachable
 * even before the real line-ups are filled in.
 *
 * @param {import('../engine/session.mjs').Session} session
 */
function generatedLeague(session) {
  // Stellar is a move's type, not a trainer's.
  const chart = Object.entries(gameData().types).filter(([, entry]) => !entry.special).map(([slug]) => slug);
  const types = session.rng.shuffle(chart).slice(0, 4);
  return {
    region: 'unknown',
    name: { ko: t('league.enter'), en: t('league.enter') },
    eliteFour: types.map((type) => ({
      id: `elite-${type}`,
      name: gameData().types[type]?.name ?? { ko: type, en: type },
      type,
      portrait: null,
      party: [],
    })),
    champion: {
      id: 'champion',
      name: { ko: t('league.champion'), en: t('league.champion') },
      type: null,
      portrait: null,
      party: [],
    },
  };
}

/**
 * A league trainer's team: their named roster where one is on file, and
 * otherwise the strongest members of their speciality.
 *
 * A named roster is sent out as written, never evolved to the round's level:
 * it is that person's real team, and evolving it rewrote it — Glacia's Sealeo
 * came out as a second Walrein beside her ace. Only the stand-in teams are
 * evolved, since nobody chose their stages.
 *
 * @param {import('../engine/session.mjs').Session} session
 * @param {any} trainer
 * @param {number} level the round's, from `leagueLevel`
 * @param {boolean} [hard] the third journey or later: stronger, trained teams
 */
export function buildParty(session, trainer, level, hard = false) {
  const roster = (trainer.party ?? []).filter((id) => speciesOf(id));

  const species = roster.length
    ? capRoster(roster, LEAGUE_PARTY_CAP)
    : strongestOfType(session, trainer.type, LEAGUE_PARTY_CAP).map((id) => evolveToLevel(id, level));
  const party = species.map((id) => {
    const pokemon = createPokemon(session.rng, id, level, { ivFloor: hard ? 24 : 14 });
    if (!hard) return pokemon;
    const { atk, spa } = speciesOf(id).stats;
    const offense = atk >= spa ? 'atk' : 'spa';
    const champion = level === HARD_LEAGUE_LEVELS.at(-1);
    pokemon.evs = champion
      ? { hp: 96, atk: 0, def: 48, spa: 0, spd: 48, spe: 80, [offense]: 128 }
      : { hp: 80, atk: 0, def: 40, spa: 0, spd: 40, spe: 64, [offense]: 108 };
    fullyHeal(pokemon);
    return pokemon;
  });
  // The Elite Four and the champion save the berry for the Pokémon they lead
  // with last, as every one of them does in Emerald.
  giveTrainerItems(session.rng, party, 'champion');
  // They carry a ring as well, and Mega Evolve their ace — the last they send
  // out — or nobody: an ace with no Mega form keeps its berry, and nobody
  // ahead of it takes the stone in its place.
  giveMegaStone(session.rng, party.slice(-1));
  return party;
}

/**
 * @param {import('../engine/session.mjs').Session} session
 * @param {string|null} type
 * @param {number} count
 * @returns {number[]}
 */
function strongestOfType(session, type, count) {
  const candidates = Object.values(gameData().species)
    .filter((entry) => !entry.isMythical && (!type || entry.types.includes(type)))
    .sort((a, b) => total(b) - total(a))
    .slice(0, 20)
    .map((entry) => entry.id);

  return session.rng.shuffle(candidates).slice(0, count);
}

const total = (species) => Object.values(species.stats).reduce((sum, value) => sum + Number(value), 0);
