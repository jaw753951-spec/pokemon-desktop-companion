/**
 * The battle scene.
 *
 * Battles are fought by the engine in whole turns; this scene plays the log it
 * produces back one entry at a time, so the fight reads at a watchable pace
 * even though it was decided instantly.
 */
import { FIELD_HEIGHT, FIELD_WIDTH, FOE_PLATFORM_DROP, timeOfDay, VIEW_HEIGHT, VIEW_WIDTH } from '../../shared/constants.mjs';
import { environmentType, weatherForArea } from '../../shared/area-tags.mjs';
import { loadImage, loadSprite } from '../core/assets.mjs';
import { url } from '../core/bridge.mjs';
import { abilityOf, gameData, moveOf, speciesOf, spriteKey } from '../core/data.mjs';
import { button, el, setChildren, shinyMark, statusMark } from '../core/dom.mjs';
import { name as localized, t } from '../core/i18n.mjs';
import { advanceMegaEntrance, createMegaEntrance, drawMegaActor, drawMegaBackdrop, drawMegaEntrance, megaStage } from '../render/mega-entrance.mjs';
import { chooseFromList } from '../ui/dialog.mjs';
import { evolutionScene } from './evolution.mjs';
import { Battle, illusionLook } from '../engine/battle.mjs';
import { battleMedicine, healingItemFor, pickFind, restoreHeldItem, throwItem } from '../engine/items.mjs';
import {
  friendshipForLevels,
  gainFriendship,
  noteLearnedMoves,
  levelOf,
  maxHp,
  maxPp,
  nameOf,
  offeredEvolution,
  setMove,
} from '../engine/pokemon.mjs';
import { megaStoneUsed, settleForme } from '../engine/forms.mjs';
import { abilityName, afterBattle } from '../engine/abilities.mjs';
import { BATTLE_SCALE, Battler, battlerArt, EMERGE_MS, mirrorFor, SHINY_MS, SWAP_MS } from '../render/battler.mjs';
import { drawBackdrop, loadBackdrop } from '../render/backdrop.mjs';
import { BattleGround } from '../render/battleground.mjs';
import { fieldArticulation } from '../render/companion-parts.mjs';
import { alreadyOwned, earn, formatMoney } from '../engine/shop.mjs';
import { inFieldSpace } from '../render/field.mjs';
import { MoveAnimation, preloadMoveAnimations } from '../render/move-animation.mjs';
import { loadDoll } from '../render/substitute.mjs';
import { drawWeather } from '../render/weather.mjs';

/** How often a Pickup finds something after a win, as Emerald's one in ten does. */
const PICKUP_CHANCE = 0.1;

/**
 * How long each log entry holds the screen.
 *
 * A click on the battle halves the wait for the entry currently on screen —
 * the cadence is a watchable default, not a rule — so these are the full-pace
 * numbers and `advance` does the halving.
 */
const BEAT_MS = { default: 620, intro: 1000, move: 520, damage: 680, stat: 700, status: 820, faint: 900, end: 1100, go: 1050 };

/** The beat of each strike after a multi-hit move's first, quicker as the games' are. */
const NEXT_HIT_MS = 420;

/** Which of a Weather Ball's looks goes with the weather it was thrown in. */
const BALL_LOOKS = { sun: 'sun', rain: 'rain', sandstorm: 'sandstorm', hail: 'hail', snow: 'hail' };

/**
 * A Pokémon sent out of its ball: how long the ball is in the air, how high it
 * arcs, how big it is drawn, and how long the light it opens in lasts. All in
 * field pixels and milliseconds.
 */
const TOSS_MS = 520;
const TOSS_ARC = 34;
const TOSS_BALL_SIZE = 12;
const BURST_MS = 260;

/** How much of a beat a click skips, as a share of the full wait. */
const CLICK_SPEEDUP = 0.5;

/**
 * The way into a battle, in milliseconds.
 *
 * The games never cut from the road to the fight: the screen flashes, goes
 * dark, and opens on the battle. A cut is the one thing that reads as a
 * mistake rather than as a transition, and this is a game whose battles
 * arrive on their own while the player is looking at something else — so the
 * moment it happens has to announce itself.
 *
 * Three phases: the road flashing white, the dark closing over it, and the
 * dark opening on the battle.
 */
const ENTRY_MS = 780;
const ENTRY_FLASHES = 3;
/** Where the flashing ends and the dark begins, as a share of the whole. */
const ENTRY_SHUT = 0.42;
/** Where the dark is complete and starts opening again. */
const ENTRY_OPEN = 0.62;

/**
 * The lines a condition reads, for the conditions that have one of their own.
 *
 * Only a burn and a poison bite at the end of a turn, and only sleep, freeze
 * and paralysis keep a Pokémon from moving — so those are the ones with
 * wording in the games. Anything else falls back to a plain line rather than
 * inventing a sentence the cartridge never says.
 */
const STATUS_HURT = { brn: 'status.brn.hurt', psn: 'status.psn.hurt' };
const STATUS_BLOCKED = { slp: 'status.slp.blocked', frz: 'status.frz.blocked', par: 'status.par.blocked' };

/**
 * How fast a health bar moves: the time a *whole* bar takes to drain, and the
 * least time any change takes.
 *
 * The games drain at a constant rate, so a scratch is over in a moment and a
 * heavy hit takes a visible while — which is how a player reads how much it
 * cost without looking at the number. A fixed duration for every change, which
 * is what a CSS transition gives, makes the two look the same and the bar look
 * as though it is guessing.
 *
 * The floor is there so a small change is still seen to move: at a tenth of a
 * second, a critical hit on something sturdy, one strike of a Bullet Seed or
 * an Oran Berry's ten points went by in six frames and read as the bar
 * jumping to its new place.
 */
const DRAIN_FULL_MS = 1100;
const DRAIN_MIN_MS = 280;

/**
 * The message box's top edge, in field pixels: it is 34 tall and sits 8 from
 * the bottom of the window, which is half that in the field's own space.
 */
const MESSAGE_TOP = FIELD_HEIGHT - 21;

/**
 * Where the two combatants stand: on the two platforms the backdrop draws, the
 * foe on the far one and the companion on the near one.
 *
 * Field coordinates, because the battlers are drawn in the same doubled space
 * as the backdrop behind them, and the backdrop is composed at exactly that
 * size — so these are the platforms' own pixels rather than a guess. The far
 * platform stands {@link FOE_PLATFORM_DROP} lower than the cartridge draws it,
 * for the height a Black and White sprite needs.
 *
 * Nothing is shrunk to fit: every battler is its sprite at its own size, and
 * the few tall enough to reach the top of the window, or the foe's name
 * plate, are cut off there.
 */
const FOE_SPOT = { x: Math.round(FIELD_WIDTH * 0.73), y: Math.round(FIELD_HEIGHT * 0.55) + FOE_PLATFORM_DROP };

/**
 * A gym leader — and each of the League's people — stands on their side of
 * the field while their challenge is read out, as the cartridges show the
 * trainer before the first Pokémon: this much longer than the line would
 * otherwise stay up, and then they step off to the right, the way they came,
 * as their first ball is thrown.
 */
const LEADER_HOLD_MS = 700;
const LEADER_EXIT_MS = 360;
const PLAYER_SPOT = { x: Math.round(FIELD_WIDTH * 0.26), y: MESSAGE_TOP - 3 };

/**
 * @param {{
 *   session: import('../engine/session.mjs').Session,
 *   foes: import('../engine/pokemon.mjs').Pokemon[],
 *   trainer?: {name: {ko: string, en: string}, portrait?: string|null, kind?: string}|null,
 *   leader?: boolean,
 *   presented?: boolean,
 *   backdrop?: string|null,
 *   music?: string|null,
 *   fanfare?: {name: string|null, options?: {seconds?: number, intro?: boolean, notes?: number}}|null,
 *   weather?: string|null,
 *   leagueRound?: boolean,
 *   friendly?: boolean,
 *   friendlySide?: number,
 *   friendlyTeams?: import('../engine/pokemon.mjs').Pokemon[][]|null,
 *   chooseFriendlyTurn?: ((turn: number, roster: import('../engine/pokemon.mjs').Pokemon[], options: any) => Promise<number[]>)|null,
 *   onFinish: (result: {outcome: 'won'|'lost'|'fled'|'draw', defeated: import('../engine/pokemon.mjs').Pokemon[]}) => void,
 * }} options `presented` stands the trainer on the field before their first
 *   ball, as a gym leader is — a gym leader always, and the League's rounds,
 *   whose people are met the same way; `fanfare` is the cue a win is met with,
 *   played as the companion's win pose starts rather than once the fight has
 *   handed back, so the two are one moment
 * @returns {import('../core/app.mjs').Scene}
 */
export function battleScene({ session, foes, trainer = null, leader = false, leagueRound = false, presented = leader, backdrop = null, music = null, fanfare = null, weather = undefined, friendly = false, friendlySide = 0, friendlyTeams = null, chooseFriendlyTurn = null, onFinish }) {
  // A friend battle is played from the host's side in both windows, so the two
  // engines roll the same dice and come to the same end. The guest's window
  // reads it through a mirror: its own Pokémon in front, the host's opposite.
  const engine = new Battle({
    rng: session.rng,
    player: friendly ? friendlyTeams[0][0] : session.active,
    friendlyBench: friendly ? friendlyTeams[0].slice(1) : null,
    // In a battle between friends each Pokémon carries its trainer's ring.
    megaRing: !friendly && (session.countOf?.('mega-ring') ?? 0) > 0,
    // Gym leaders and the League carry a ring of their own (see `giveMegaStone`).
    foeMega: !friendly && (leader || leagueRound),
    foes: friendly ? friendlyTeams[1] : foes,
    policy: session.autoBattle,
    // The bag, reduced to the three things a battle asks of it.
    items: {
      choose: (pokemon) => autoHeal(session, pokemon),
      throw: (slug, pokemon, choice) => throwItem(session, slug, pokemon, choice),
    },
    trainerBattle: friendly || Boolean(trainer),
    leagueRound,
    firstRun: session.firstRun,
    experienceBonus: session.comebackExperience,
    // The sky the place is under, unless the caller names one of its own.
    weather: weather === undefined ? weatherForArea(session.area) : weather,
    // And the ground, for a Camouflage.
    environment: environmentType(session.area?.tags ?? []),
  });
  const battle = friendly ? friendlyView(engine, friendlySide === 1) : engine;
  /** Which of the engine's sides this window plays, in a battle between friends. */
  const own = friendlySide === 0 ? 'player' : 'foe';
  /**
   * Who each Pokémon wearing an Illusion is being shown as, as far as the
   * playback has got: put on by an `illusion` line, taken off by the hit that
   * breaks it. The ones out from the start are wearing theirs already.
   * @type {Map<any, any>}
   */
  const disguises = new Map();
  /** The ones whose `illusion` line came just now, for the send-out it is ahead of. */
  const putOn = new Set();
  for (const combatant of [engine.player, engine.foe]) {
    if (combatant?.marks?.illusion) disguises.set(combatant.pokemon, combatant.marks.illusion);
  }
  /** A Pokémon as the screen shows it: its disguise, while it wears one. */
  const look = (pokemon) => (pokemon && disguises.has(pokemon) ? illusionLook(pokemon, disguises.get(pokemon)) : pokemon);
  let waitingForChoice = false;
  let turnChoices = null;
  let friendlyTurn = 0;

  /** @type {import('../engine/battle.mjs').LogEntry[]} */
  let queue = [];
  let beat = 0;
  let finished = false;
  let friendlyKnockout = false;
  /** How far into the way in, in milliseconds; past `ENTRY_MS` it is over. */
  let entering = 0;
  /** The battle's own controls, hidden until the screen has opened on them. */
  let screenRoot = /** @type {HTMLElement|null} */ (null);
  /** @type {import('../engine/pokemon.mjs').Pokemon[]} */
  const defeated = [];
  /** The level the companion came in at, for the friendship levelling earns. */
  const startLevel = levelOf(session.active);
  /**
   * What the companion went in holding, which a battle may use up — as the
   * battle saw it before it began: by now walking in may have spent it.
   */
  const startItem = battle.startItem;

  /** @type {HTMLImageElement|null} */
  let backdropImage = null;
  /** The terrain and the rooms over that backdrop, once it is in. @type {BattleGround|null} */
  let ground = null;
  /** @type {Battler|null} */
  let playerBattler = null;
  /** @type {Battler|null} */
  let foeBattler = null;
  let loadedFoeId = '';
  const renderedBattlerKeys = { player: '', foe: '' };
  /**
   * A sparkle asked for before the battler it is for had loaded its art,
   * started as soon as it has.
   */
  const shinyPending = { player: /** @type {(() => void)|null} */ (null), foe: /** @type {(() => void)|null} */ (null) };
  /** The sprite key the player's battler was drawn from, so a changed shape reloads it. */
  let loadedPlayerId = '';
  /** The doll a Substitute stands up, once its picture is in. @type {import('../core/assets.mjs').Sprite|null} */
  let dollSprite = null;
  /** Which side has one standing in for it, as far as the playback has got. */
  const dolls = { player: false, foe: false };
  /** The line being held while a Pokémon comes out from behind its doll for it. */
  let held = /** @type {import('../engine/battle.mjs').LogEntry|null} */ (null);
  /**
   * What the companion looks like: itself, or what a Transform or an
   * Imposter made it, which a trainer's next Pokémon coming out must not undo.
   * @type {import('../engine/pokemon.mjs').Pokemon|null}
   */
  let playerLook = null;

  /**
   * Whether each side's Pokémon has come out of its ball yet. A battler that
   * finishes loading before its ball lands stays hidden until it does. A wild
   * Pokémon was never in one: it is standing there from the start.
   */
  const sentOut = { player: false, foe: !trainer };

  /**
   * The gym leader's own picture, standing where their Pokémon will (see
   * `LEADER_HOLD_MS`): how long ago they started to leave, or -1 while they
   * are still there, and whether the line has yet to send them off.
   */
  const leaderFigure = { image: /** @type {HTMLImageElement|null} */ (null), leaving: -1, pending: false };
  const leaderArt = presented && trainer?.portrait && gameData().actors?.portraits?.[trainer.portrait] ? trainer.portrait : null;
  /** @type {HTMLElement|null} */
  let foeBarNode = null;
  /**
   * The foe's nameplate is hidden for as long as the leader — or the League's
   * challenger — is standing on the field, and shown once they have stepped
   * off it for their Pokémon.
   */
  const showFoeBar = () => {
    if (!foeBarNode) return;
    foeBarNode.style.visibility = leaderArt && leaderFigure.leaving < LEADER_EXIT_MS ? 'hidden' : '';
  };
  if (leaderArt) loadImage(`trainers/portraits/${leaderArt}.png`).then((image) => { leaderFigure.image = image; }).catch(() => {});
  /**
   * Balls in the air, and the light each opens in once it lands.
   * @type {Array<{side: 'player'|'foe', pokemon: any, image: HTMLImageElement|null,
   *   from: {x: number, y: number}, to: {x: number, y: number}, elapsed: number, landed: boolean}>}
   */
  let tosses = [];

  /**
   * Throw a side's Pokémon out in the ball it lives in — the one it was caught
   * in, for anything the player caught, and a Poké Ball for everything else.
   *
   * @param {'player'|'foe'} side
   * @param {import('../engine/pokemon.mjs').Pokemon|null} pokemon
   */
  const toss = (side, pokemon) => {
    const ball = pokemon?.ball && gameData().items[pokemon.ball] ? pokemon.ball : 'poke-ball';
    const spot = side === 'player' ? PLAYER_SPOT : FOE_SPOT;
    const entry = {
      side,
      pokemon,
      image: /** @type {HTMLImageElement|null} */ (null),
      // The companion's trainer stands off the bottom left; a foe's off the top right.
      from: side === 'player' ? { x: -8, y: spot.y - 44 } : { x: FIELD_WIDTH + 8, y: spot.y - 52 },
      to: { x: spot.x, y: spot.y - 8 },
      elapsed: 0,
      landed: false,
    };
    loadImage(`items/${ball}.png`).then((image) => { entry.image = image; }).catch(() => {});
    sentOut[side] = false;
    // The ball leaves the belt as it is thrown, not when the engine says so.
    if (side === 'foe') {
      foeOut = pokemon;
      updateFoeBalls();
    }
    const battler = side === 'player' ? playerBattler : foeBattler;
    if (battler) battler.visible = false;
    tosses.push(entry);
  };

  /**
   * Start a shiny's sparkle on one side, now or as soon as its art is in, with
   * the chime on the first star.
   *
   * @param {'player'|'foe'} side
   * @param {import('../core/app.mjs').App} app
   */
  const sparkle = (side, app) => {
    const chime = () => app.audio.blip('shiny');
    const battler = side === 'player' ? playerBattler : foeBattler;
    if (battler) battler.showShiny(chime);
    else shinyPending[side] = chime;
  };

  /**
   * How much longer than its usual beat a line has to hold for a shiny coming
   * out of a ball, the way the cartridge holds the battle until its sparkle is
   * over. Nothing for anything else.
   *
   * @param {{shiny?: boolean}|null|undefined} pokemon
   * @param {number} beat the line's usual length
   */
  const holdForShiny = (pokemon, beat) => (pokemon?.shiny ? Math.max(beat, TOSS_MS + EMERGE_MS + SHINY_MS) : beat);

  /**
   * @param {number} deltaMs
   * @param {import('../core/app.mjs').App} app
   */
  const updateTosses = (deltaMs, app) => {
    for (const entry of tosses) {
      entry.elapsed += deltaMs;
      if (entry.landed || entry.elapsed < TOSS_MS) continue;
      // The ball opens: the Pokémon comes out in a flash of light, and calls.
      entry.landed = true;
      sentOut[entry.side] = true;
      const battler = entry.side === 'player' ? playerBattler : foeBattler;
      if (battler) {
        battler.visible = true;
        battler.setPose('emerge');
      }
      // A shiny sparkles once it is out of its ball, as it does in the games.
      if (entry.pokemon?.shiny) sparkle(entry.side, app);
      app.audio.blip('confirm');
      // Each side calls as it comes out: a trainer's Pokémon too, which used
      // to call at the start of the battle while the gym leader was still
      // standing where it would be.
      if (entry.pokemon) app.audio.playCry(entry.pokemon.speciesId);
    }
    tosses = tosses.filter((entry) => entry.elapsed < TOSS_MS + BURST_MS);
  };

  /**
   * The gym leader on the far platform, feet where their Pokémon's will be,
   * until they have stepped off the right of the screen.
   *
   * @param {CanvasRenderingContext2D} context field space
   */
  const drawLeader = (context) => {
    const image = leaderFigure.image;
    if (!image || leaderFigure.leaving >= LEADER_EXIT_MS) return;
    const progress = leaderFigure.leaving < 0 ? 0 : leaderFigure.leaving / LEADER_EXIT_MS;
    const left = Math.round(FOE_SPOT.x - image.width / 2 + progress * progress * (FIELD_WIDTH - FOE_SPOT.x + image.width));
    context.drawImage(image, left, Math.round(FOE_SPOT.y - image.height));
  };

  /** @param {CanvasRenderingContext2D} context field space */
  const drawTosses = (context) => {
    for (const entry of tosses) {
      if (!entry.landed) {
        const progress = Math.min(1, entry.elapsed / TOSS_MS);
        const x = entry.from.x + (entry.to.x - entry.from.x) * progress;
        const y = entry.from.y + (entry.to.y - entry.from.y) * progress - Math.sin(progress * Math.PI) * TOSS_ARC;
        if (!entry.image) continue;
        context.save();
        context.translate(Math.round(x), Math.round(y));
        // Spinning as it flies, the way a thrown ball does.
        context.rotate(progress * Math.PI * 3 * (entry.side === 'player' ? 1 : -1));
        const scale = TOSS_BALL_SIZE / Math.max(entry.image.naturalWidth, entry.image.naturalHeight);
        const width = entry.image.naturalWidth * scale;
        const height = entry.image.naturalHeight * scale;
        context.drawImage(entry.image, -width / 2, -height / 2, width, height);
        context.restore();
        continue;
      }
      // The burst it opens in: a ring of light, widening and fading.
      const burst = Math.min(1, (entry.elapsed - TOSS_MS) / BURST_MS);
      context.save();
      context.globalAlpha = (1 - burst) * 0.85;
      context.fillStyle = '#ffffff';
      context.beginPath();
      context.arc(entry.to.x, entry.to.y, 4 + burst * 18, 0, Math.PI * 2);
      context.fill();
      context.restore();
    }
  };
  /**
   * The foe whose name and bar are on screen.
   *
   * Not `battle.foe`: the engine has finished the turn before any of it is
   * played back, so by then the next Pokémon is already out — or the fight is
   * over and there is none. This is the one the player is looking at.
   * @type {import('../engine/pokemon.mjs').Pokemon|null}
   */
  let shownFoe = battle.foe?.pokemon ?? null;
  /** The entry being played, so the bars can read what it stood at. */
  let playing = /** @type {import('../engine/battle.mjs').LogEntry|null} */ (null);

  const message = el('div.battle-message');
  const conditions = el('div.battle-field');
  /** The weather the field is drawn under, as far as the playback has got. */
  let shownWeather = /** @type {string|null} */ (null);
  const playerPlate = nameplate(look(session.active));
  const foePlate = nameplate(look(shownFoe));
  const playerBar = healthBar();
  const foeBar = healthBar();
  /** The trainer's remaining party, drawn as the balls still on their belt. */
  const foeBalls = el('div.battle-balls');
  /** The trainer's whole party, in the order they were handed to the battle. */
  const foeParty = [...foes];
  /** Which of it is out on the field, as played — not as the engine has it. */
  let foeOut = /** @type {import('../engine/pokemon.mjs').Pokemon|null} */ (null);
  /** And which of it has fainted, as played. */
  const foeFallen = new Set();
  /** Every Pokémon is seen the moment it appears. */
  for (const foe of foes) session.markSeen(foe.speciesId);

  /**
   * Put a battle sprite on a side, from the picture both sides fight in.
   *
   * Both sides go through the same path — keyed on the sprite key, so a
   * Pokémon whose shape changes mid-fight is reloaded like a new picture
   * rather than left wearing the old one.
   *
   * @param {'player'|'foe'} side
   * @param {import('../engine/pokemon.mjs').Pokemon|null} pokemon
   */
  const loadBattler = (side, pokemon) => {
    const key = spriteKey(pokemon);
    if (!pokemon || !key) return;
    const loaded = side === 'player' ? loadedPlayerId : loadedFoeId;
    if (key === loaded) return;
    if (side === 'player') loadedPlayerId = key;
    else loadedFoeId = key;

    const art = battlerArt(pokemon);
    if (!art) return;
    loadSprite(art.path, art.meta).then((sprite) => {
      const latest = side === 'player' ? loadedPlayerId : loadedFoeId;
      if (latest !== key) return; // a newer shape already took the spot
      const battler = new Battler({
        sprite,
        articulation: fieldArticulation(pokemon),
        alignGround: true,
        ...(side === 'foe'
          ? {
              x: FOE_SPOT.x,
              y: FOE_SPOT.y,
              facing: -1,
              scale: BATTLE_SCALE,
              flip: mirrorFor(sprite, 'left'),
            }
          : {
              x: PLAYER_SPOT.x,
              y: PLAYER_SPOT.y,
              facing: 1,
              scale: BATTLE_SCALE,
              // The companion stands on the left, looking up the field at its
              // opponent.
              flip: mirrorFor(sprite, 'right'),
            }),
      });
      // Hidden until its ball has landed, if it is still in the air.
      battler.visible = sentOut[side];
      // A sparkle under way carries on on the new picture, and one asked for
      // before there was a picture starts now.
      const before = battlerFor(side);
      battler.takeSparkleFrom(before);
      if (dolls[side]) battler.takeDoll(dollSprite, before?.standsIn ?? true);
      const chime = shinyPending[side];
      if (chime) {
        shinyPending[side] = null;
        battler.showShiny(chime);
      }
      if (side === 'player') playerBattler = battler;
      else foeBattler = battler;
      renderedBattlerKeys[side] = key;
    }).catch(() => {
      if (side === 'player' && loadedPlayerId === key) loadedPlayerId = '';
      if (side === 'foe' && loadedFoeId === key) loadedFoeId = '';
    });
  };

  const loadFoeSprite = () => loadBattler('foe', look(battle.foe?.pokemon ?? null));

  /**
   * The balls still on the opponent's belt: one for every Pokémon neither out
   * on the field nor fainted, so a ball goes the moment it is thrown, and one
   * called back by a Roar goes back on.
   *
   * Counted from what has been played rather than from the engine, which has
   * the whole turn worked out before any of it is shown: read from there, the
   * count moved a turn out of step with the Pokémon coming out. A wild Pokémon
   * has no trainer, and the row stays empty.
   */
  function updateFoeBalls() {
    // A wild Pokémon has no belt: the row said "one" over every wild battle.
    const standing = trainer ? foeParty.filter((pokemon) => pokemon !== foeOut && !foeFallen.has(pokemon)).length : 0;
    setChildren(
      foeBalls,
      Array.from({ length: standing }, () =>
        el('img.battle-ball', { src: url('assets', 'items/poke-ball.png'), alt: '' })),
    );
  }

  /**
   * A click on the battle brings the next entry on at half the remaining wait
   * — enough to hurry the fight along without skipping what is being said —
   * and answers with a ring where the pointer landed.
   * @param {import('../core/app.mjs').App} app
   * @param {MouseEvent} event
   */
  function hurryBeat(app, event) {
    if (finished || entering < ENTRY_MS || megaEntrance) return;
    if (tosses.some(entry => !entry.landed)) return;
    // Half of the beat that is still to run, floored so a late click does not
    // revive a beat that had already finished.
    beat = Math.min(beat, Math.max(beat * (1 - CLICK_SPEEDUP), 16));
    app.clickRipple(event);
  }

  /** The move being played out on the field, if it has an animation. */
  let moveAnimation = null;
  /** A Mega Evolution being shown, which holds the fight until it is over. */
  let megaEntrance=null;
  const megaShown = new Set();
  /** What was playing before the fight, for an evolution after it to go back to. */
  let musicBefore = /** @type {string|null} */ (null);

  return {
    keepBelow: true,
    get hasDecisiveResult() { return friendlyKnockout; },

    mount(app) {
      loadBattler('player', look(session.active));
      loadFoeSprite();
      loadDoll().then((sprite) => { dollSprite = sprite; }).catch(() => {});
      // Every move either side can use, so its art and sound are there when it is.
      preloadMoveAnimations(friendly ? friendlyTeams.flat() : [session.active, ...foes], app.audio);
      if (backdrop) loadBackdrop(backdrop).then((image) => {
        backdropImage = image;
        ground = image && new BattleGround(image);
        ground?.show(playing?.field ?? battle.startingField);
      });

      musicBefore = app.audio.wanted ?? null;
      app.audio.playMusic(music ?? gameData().bgm.cues[trainer ? 'battleTrainer' : 'battleWild']);
      // A wild Pokémon is standing there from the start and calls now; a
      // trainer's calls when its ball opens (see `updateTosses`).
      if (!trainer && battle.foe) app.audio.playCry(battle.foe.pokemon.speciesId);

      const openingMega = battle.opening.filter(entry => entry.data?.megaEntrance);
      engine.opening = engine.opening.filter(entry => !entry.data?.megaEntrance);
      queue = [
        { kind: 'intro', data: {} },
        { kind: 'go', data: {} },
        ...openingMega,
      ];
      updateBars();
      updateField();
      updateFoeBalls();

      // The whole screen is the click target: hurrying a fight along is what
      // anyone mashing through a message box expects, and the scene already
      // ignores pointer events except where the bag button asks for them.
      const screenNode = el('div.battle-clickcatch');
      screenNode.addEventListener('pointerdown', (event) => hurryBeat(app, event));

      foeBarNode = el('div.battle-bar.foe', {}, [foePlate.root, foeBar.root]);
      // Not while a leader is standing where their Pokémon will be: the
      // nameplate is the Pokémon's, and it is not out yet.
      showFoeBar();
      screenRoot = el('div.screen.battle-screen', {}, [
        screenNode,
        foeBarNode,
        el('div.battle-bar.player', {}, [playerPlate.root, playerBar.root]),
        el('div.battle-actions', {}, [
          foeBalls,
          friendly ? null : button(t('battle.bag'), () => openBag(app), { className: 'small' }),
          friendly ? null : button(t('battle.run'), () => run(app), { className: 'small' }),
        ]),
        conditions,
        message,
      ]);
      // Nothing of the battle shows until the dark opens on it.
      screenRoot.style.visibility = 'hidden';
      return screenRoot;
    },

    unmount() {
      moveAnimation?.stop();
      megaStage.hidingCompanion = false;
    },

    update(deltaMs, app) {
      // The way in runs before anything is said, so the first line of the
      // fight is not read out over a road the player is still looking at.
      if (entering < ENTRY_MS) {
        entering += deltaMs;
        if (screenRoot) {
          screenRoot.style.visibility = entering / ENTRY_MS >= ENTRY_OPEN ? 'visible' : 'hidden';
        }
        return;
      }

      moveAnimation?.update(deltaMs);
      if (megaEntrance) {
        const shown = megaEntrance;
        const ready = sentOut[shown.side] && renderedBattlerKeys[shown.side] === shown.spriteKey;
        // The new shape comes out of the light with its cry, as in the games.
        if (advanceMegaEntrance(shown, deltaMs, ready) && shown.speciesId) app.audio.playCry(shown.speciesId);
        if (shown.elapsed >= shown.duration) {
          megaEntrance = null;
          shown.onDone?.();
        }
      }
      ground?.update(deltaMs);
      playerBattler?.update(deltaMs);
      foeBattler?.update(deltaMs);
      updateTosses(deltaMs, app);
      playerBar.update(deltaMs);
      foeBar.update(deltaMs);
      if (leaderFigure.leaving >= 0) leaderFigure.leaving += deltaMs;
      showFoeBar();

      if (finished) return;
      if (megaEntrance) return;
      beat -= deltaMs;
      // The leader has been looked at long enough — or the player clicked on —
      // and steps off as the first ball goes up.
      if (leaderFigure.pending && beat <= holdForShiny(shownFoe ?? battle.foe?.pokemon, BEAT_MS.intro)) {
        leaderFigure.pending = false;
        leaderFigure.leaving = 0;
        toss('foe', shownFoe ?? battle.foe?.pokemon ?? null);
      }
      if (beat > 0) return;
      moveAnimation?.stop();
      moveAnimation = null;
      goBehindDolls();

      if (queue.length === 0) {
        if (!battle.running) {
          finishUp(app);
          return;
        }
        if (chooseFriendlyTurn && !turnChoices) {
          if (!waitingForChoice) {
            waitingForChoice = true;
            const roster = engine.parties[own];
            // Its own Pokémon out now, and the moves it may pick from.
            const out = engine[own];
            const moves = engine.movesOf(out).map((slot) => ({ move: slot.move, pp: slot.pp, ppUp: slot.ppUp ?? 0 }));
            const locked = Boolean(out.charging || out.volatile?.locked);
            const megaForme = engine.megaFormeOf(out);
            const mega = megaForme ? { forme: megaForme, stone: megaStoneUsed(out.pokemon, megaForme) ?? 'mega-ring' } : null;
            chooseFriendlyTurn(friendlyTurn, roster.map(c=>c.pokemon), { pokemon: out.pokemon, moves, locked, mega, trapped: !engine.canSwitch(out), status: friendlyStatus(engine, own) }).then(choices=>{
              turnChoices=choices;
              waitingForChoice=false;
            }).catch(error=>{
              console.error(error);
              engine.outcome='escaped';
              waitingForChoice=false;
            });
          }
          return;
        }
        if (friendly && turnChoices?.includes(-2)) {
          const both=turnChoices.every(x=>x===-2);
          engine.outcome=both?'escaped':turnChoices[0]===-2?'lost':'won';
          turnChoices=null;
          queue=[{kind:'end'}];
        } else {
          queue = battle.takeTurn(turnChoices);
          if (friendly && (engine.outcome === 'won' || engine.outcome === 'lost')) {
            // The log speaks from the host's side whatever the mirror shows.
            friendlyKnockout = queue.some(entry => entry.kind === 'end' && entry.data?.outcome === engine.outcome);
          }
        }
        if (turnChoices) {
          turnChoices=null;
          friendlyTurn++;
        }
        if (queue.length === 0) {
          finishUp(app);
          return;
        }
      }

      const entry = queue.shift();
      if (entry) {
        beat = play(entry, app);
        // The party count follows the faints and the send-outs, wherever in
        // the turn they happened to fall.
        updateFoeBalls();
      }
    },

    render(context) {
      const step = entering / ENTRY_MS;

      // The road is still on the canvas underneath; it flashes rather than
      // being covered, which is the first half of the way in.
      if (step < ENTRY_SHUT) {
        drawEntryFlash(context, step / ENTRY_SHUT);
        return;
      }

      // Until the backdrop has decoded, dim whatever the field left on the
      // canvas rather than flashing the map at full brightness for a frame.
      if (!backdropImage) {
        context.fillStyle = 'rgba(12, 16, 26, 0.55)';
        context.fillRect(0, 0, VIEW_WIDTH, VIEW_HEIGHT);
      }

      inFieldSpace(context, (field) => {
        if (backdropImage) drawBackdrop(field, backdropImage);
        ground?.draw(field);
        if (megaEntrance) drawMegaBackdrop(field, megaEntrance);
        moveAnimation?.drawLayer(field, 0);
        // What a move puts behind everything, then each battler with what
        // hugs it — just behind, just in front — then the rest over the top.
        moveAnimation?.drawCells(field, 'back');
        drawLeader(field);
        if (moveAnimation) {
          moveAnimation.drawBattler(field, foeBattler);
          moveAnimation.drawBattler(field, playerBattler);
          moveAnimation.drawCells(field, 'front');
          moveAnimation.drawLayer(field, 1);
        } else {
          drawMegaActor(field, foeBattler, megaEntrance, 'foe');
          drawMegaActor(field, playerBattler, megaEntrance, 'player');
        }
        drawTosses(field);
        if (megaEntrance) drawMegaEntrance(field, megaEntrance);
        // The sky over the fight: rain streaking across it, sand blowing, hail
        // and snow falling, a warm wash of sun — over the Pokémon, as on the road.
        drawWeather(field, shownWeather, performance.now());
      });

      if (step < 1) drawEntryShutters(context, step);
    },
  };

  /**
   * The road going white, three times, on the way into a fight.
   * @param {CanvasRenderingContext2D} context
   * @param {number} step 0 to 1 across the flashing phase
   */
  function drawEntryFlash(context, step) {
    const pulse = Math.abs(Math.sin(step * Math.PI * ENTRY_FLASHES));
    context.save();
    context.globalAlpha = Math.min(1, pulse * (0.4 + step * 0.8));
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, VIEW_WIDTH, VIEW_HEIGHT);
    context.restore();
  }

  /**
   * The dark closing over the road and opening on the battle.
   * @param {CanvasRenderingContext2D} context
   * @param {number} step 0 to 1 across the whole way in
   */
  function drawEntryShutters(context, step) {
    const shut = step < ENTRY_OPEN
      ? (step - ENTRY_SHUT) / (ENTRY_OPEN - ENTRY_SHUT)
      : 1 - (step - ENTRY_OPEN) / (1 - ENTRY_OPEN);
    const reach = Math.ceil((VIEW_HEIGHT / 2) * Math.max(0, Math.min(1, shut * 1.1)));
    if (reach <= 0) return;

    context.save();
    context.fillStyle = '#05070c';
    context.fillRect(0, 0, VIEW_WIDTH, reach);
    context.fillRect(0, VIEW_HEIGHT - reach, VIEW_WIDTH, reach);
    context.restore();
  }

  /**
   * Open the bag mid-battle.
   *
   * Whatever is chosen is thrown on the companion's next action rather than
   * immediately: a turn spent on an item is a turn not spent attacking, which
   * is the cost the games charge for it.
   *
   * @param {import('../core/app.mjs').App} app
   */
  async function openBag(app) {
    if (finished) return;
    app.audio.blip('select');

    // Every medicine a fight can use, the ones that would do nothing now
    // greyed out: an Antidote is in the bag whether or not anything is
    // poisoned, as the games' bag shows it.
    const medicine = battleMedicine(session, session.active);
    const detailOf = (entry) => {
      const use = entry.item.use;
      if (entry.kind === 'hp') return t('battle.restores', { amount: entry.usable && entry.restores ? entry.restores : entry.power });
      if (entry.kind === 'status') return use.status === 'any' ? t('battle.curesAll') : t('battle.cures', { status: t(`status.${use.status}.short`) });
      return t(entry.scope === 'one' ? 'battle.ppOne' : 'battle.ppAll');
    };
    const chosen = await chooseFromList(
      app,
      t('battle.bag'),
      medicine.map((entry) => ({
        value: entry.slug,
        label: localized(entry.item.name, entry.slug),
        detail: `${t('items.count', { count: entry.count })}  ·  ${detailOf(entry)}`,
        disabled: !entry.usable,
      })),
      { empty: t('battle.noItems') },
    );

    if (!chosen || finished) return;
    // An Ether is for one move, and the player says which: one that is down
    // on its PP, as the games list them.
    /** @type {{move?: number}} */
    let choice = {};
    if (medicine.some((entry) => entry.slug === chosen && entry.scope === 'one')) {
      const moves = session.active.moves;
      const picked = await chooseFromList(
        app,
        t('items.chooseMove'),
        moves.map((entry, index) => ({
          value: index,
          label: localized(moveOf(entry.move)?.name, entry.move),
          detail: `PP ${entry.pp}/${maxPp(entry)}`,
          disabled: entry.pp >= maxPp(entry),
        })),
      );
      if (picked === null || finished) return;
      choice = { move: picked };
    }
    battle.queueItem(chosen, choice);
    say(t('battle.itemReady', { item: localized(gameData().items[chosen]?.name, chosen) }));
  }

  /**
   * Run, on the next turn — which the games try before anybody moves. A
   * trainer will not let the companion go, and says so without the turn
   * being spent.
   *
   * @param {import('../core/app.mjs').App} app
   */
  function run(app) {
    if (finished || entering < ENTRY_MS) return;
    if (!battle.queueEscape()) {
      app.audio.blip('error');
      say(t('battle.noRunning'));
      return;
    }
    app.audio.blip('select');
    say(t('battle.runReady'));
  }

  /**
   * Start a move's animation, if it has one.
   *
   * @param {string} move
   * @param {'player'|'foe'} side whose move it is
   * @param {import('../core/app.mjs').App} app
   * @param {string} [variant] the look of it to show, where it has several
   * @param {boolean} [charging]
   */
  function showMove(move, side, app, variant = '', charging = false) {
    moveAnimation = MoveAnimation.start(move, side, charging, playerBattler, foeBattler,
      PLAYER_SPOT, FOE_SPOT, app.audio, moveOf(move)?.target === 'user', variant);
  }

  /**
   * Show one log entry and return how long to hold on it.
   * @param {import('../engine/battle.mjs').LogEntry} entry
   * @param {import('../core/app.mjs').App} app
   * @returns {number}
   */
  function play(entry, app) {
    playing = entry;
    if (entry.field) updateField();
    followDolls(entry);
    if (waitsForItself(entry)) {
      queue.unshift(entry);
      return SWAP_MS;
    }
    const player = look(session.active);
    const foe = look(shownFoe ?? battle.foe?.pokemon);
    // Whoever the line is about.
    const actor = entry.side === 'player' ? player : foe;
    const actorName = nameOf(actor);
    const team = t(entry.side === 'foe' ? 'battle.team.foe' : 'battle.team.player');
    // A line with everything an entry can name to fill it in.
    const fill = (/** @type {string} */ key) => {
      const data = entry.data ?? {};
      return t(key, {
        name: actorName,
        target: nameOf(entry.side === 'player' ? foe : player),
        team,
        foes: t(entry.side === 'foe' ? 'battle.team.player' : 'battle.team.foe'),
        move: data.move ? localized(moveOf(data.move)?.name, data.move) : '',
        item: data.item ? localized(gameData().items[data.item]?.name, data.item) : '',
        ability: data.ability ? localized(abilityOf(data.ability)?.name, data.ability) : '',
        type: data.type ? localized(gameData().types[data.type]?.name, data.type) : '',
        terrain: data.terrain ? t(`terrain.${data.terrain}.name`) : '',
        count: data.count ?? '',
        stat: data.stat ? t(`stat.${data.stat}`) : '',
      });
    };

    switch (entry.kind) {
      case 'intro':
        // The field used to toast this line and the battle repeat it a beat
        // later; the announcement lives here now, where the fight is.
        say(friendly ? `${nameOf(player)} vs ${nameOf(foe)}` : trainer
          ? t(leader ? 'event.leader' : 'event.trainer', { trainer: localized(trainer.name, '') })
          : t('event.wild', { name: nameOf(foe) }));
        // A trainer's Pokémon comes out of a ball; a wild one is already there.
        // A gym leader is seen first, and throws once the line has been read.
        if (leaderArt) {
          leaderFigure.pending = true;
          return LEADER_HOLD_MS + holdForShiny(foe, BEAT_MS.intro);
        }
        if (trainer || friendly) {
          toss('foe', foe);
          return holdForShiny(foe, BEAT_MS.intro);
        }
        // A wild one is there from the start, and sparkles while it is
        // announced; the line waits for the stars, as the cartridge's does. No
        // line of its own says so — the games never had one.
        if (foe?.shiny) {
          sparkle('foe', app);
          return Math.max(BEAT_MS.intro, SHINY_MS);
        }
        return BEAT_MS.intro;

      // The companion is sent out after whatever it is being sent out against
      // has been named, which is the order the games read in.
      case 'go':
        say(t('battle.go', { name: nameOf(player) }));
        toss('player', player);
        return holdForShiny(player, BEAT_MS.go);

      case 'move': {
        const attacker = actor;
        const move = moveOf(entry.data?.move);
        say(t('battle.usedMove', {
          name: nameOf(attacker),
          move: move ? localized(move.name, entry.data?.move) : t('battle.struggle'),
        }));
        // Aimed at whoever is standing there, not at one half way in.
        playerBattler?.finishSwap();
        foeBattler?.finishSwap();
        const doll = entry.data?.move === 'substitute';
        // A Substitute that comes to nothing has nothing to show.
        if (doll && !raisesDoll(entry.side)) break;
        if (move) showMove(entry.data.move, entry.side, app, BALL_LOOKS[entry.data.weather], Boolean(entry.data.charging));
        if (doll && moveAnimation) {
          const user = battlerFor(entry.side);
          moveAnimation.onStop = () => user?.raiseDoll(dollSprite, { drop: true });
        }
        if (entry.data?.reveal) battlerFor(entry.side)?.comeBack(Boolean(moveAnimation?.bringsBack));
        if (moveAnimation) return Math.max(BEAT_MS.default, moveAnimation.duration);
        // A move with no animation keeps the attack pose; named on the turn
        // it charges too, but nothing is thrown yet.
        if (!entry.data?.charging) battlerFor(entry.side)?.setPose('attack');
        break;
      }

      case 'damage': {
        // What a Substitute costs its user is paid, not struck.
        if (entry.data?.cost) {
          updateBars();
          break;
        }
        // One that is not a blow says what it was: a recoil, a Life Orb, a
        // Rocky Helmet.
        if (entry.data?.note) say(fill(entry.data.note));
        else if (entry.data?.item) say(fill('battle.itemHurt'));
        battlerFor(entry.side)?.setPose('hit');
        app.audio.blip('hit');
        updateBars();
        return (entry.data?.hit ?? 1) > 1 ? NEXT_HIT_MS : BEAT_MS.damage;
      }

      case 'critical':
        say(t('battle.critical'));
        break;

      case 'effectiveness': {
        const value = entry.data?.effectiveness ?? 1;
        const name = actorName;
        if (value === 0) say(t('battle.noEffect', { name }));
        else if (value > 1) say(t('battle.superEffective'));
        else say(t('battle.notVeryEffective'));
        break;
      }

      case 'miss':
        say(t('battle.missed', { name: actorName }));
        break;

      case 'status': {
        const name = actorName;
        const status = entry.data?.status;
        // A null status is one that has just lifted: woken, thawed, or cured
        // by an ability. Each says so in its own words rather than leaving
        // whatever was on the screen before it standing.
        if (status) say(t(entry.data?.toxic ? 'status.psn.toxic' : `status.${status}.gained`, { name }));
        else if (entry.data?.woke) say(t('status.slp.ended', { name }));
        else if (entry.data?.thawed) say(t('status.frz.ended', { name }));
        else say(t('status.cured', { name }));
        // The condition's own effect plays over the Pokémon as it takes hold.
        if (status) battlerFor(entry.side)?.showStatus(status);
        updateBars();
        return status ? BEAT_MS.status : BEAT_MS.default;
      }

      case 'statusBlocked':
        say(t(STATUS_BLOCKED[entry.data?.status] ?? 'battle.cannotMove', {
          name: actorName,
        }));
        // And again whenever it stops the Pokémon moving, as the games play it.
        if (entry.data?.status) battlerFor(entry.side)?.showStatus(entry.data.status);
        return BEAT_MS.status;

      case 'statusDamage':
        say(t(STATUS_HURT[entry.data?.status] ?? 'battle.statusHurt', {
          name: actorName,
        }));
        if (entry.data?.status) battlerFor(entry.side)?.showStatus(entry.data.status);
        battlerFor(entry.side)?.setPose('hit');
        updateBars();
        return Math.max(BEAT_MS.damage, BEAT_MS.status);

      case 'stat': {
        // How far it moved decides the wording, as in the games: one stage
        // rises, two rise sharply, three or more drastically.
        const change = entry.data?.change ?? 0;
        const steps = Math.min(3, Math.max(1, Math.abs(change)));
        say(t(`battle.stat.${change < 0 ? 'fell' : 'rose'}${steps}`, {
          name: actorName,
          stat: t(`stat.${entry.data?.stat}`),
        }));
        battlerFor(entry.side)?.showStatChange(change > 0 ? 1 : -1);
        app.audio.blip(change > 0 ? 'confirm' : 'cancel');
        return BEAT_MS.stat;
      }

      case 'statFailed': {
        // Already as high or as low as the stage goes.
        const change = entry.data?.change ?? 0;
        say(t(`battle.stat.${change < 0 ? 'bottomed' : 'maxed'}`, {
          name: actorName,
          stat: t(`stat.${entry.data?.stat}`),
        }));
        break;
      }

      case 'heal':
        // A heal a move line has already announced moves the bar and nothing
        // else.
        if (!entry.data?.quiet) say(fill(entry.data?.note ?? (entry.data?.item ? 'battle.itemHealed' : 'battle.healed')));
        updateBars();
        break;

      // One of the move lines: who it is about is the entry's side, and the
      // rest is what the line names.
      case 'message': {
        const data = entry.data ?? {};
        // In Korean a Mold Breaker says no more than its name, just shown.
        if (data.key === 'ability.moldBreaker' && fill(data.key) === message.textContent) return 0;
        say(fill(data.key));
        // "flew up high", "dug a hole": the Pokémon goes where the line says,
        // and is not seen again until its move comes down.
        if (data.hide) battlerFor(entry.side)?.goAway(data.hide);
        // And back with nothing to show for it, when a Gravity pulls it down.
        if (data.show) battlerFor(entry.side)?.comeBack();
        // What was foreseen comes down, from the one that foresaw it.
        if (data.key === 'move.futureSight.hit' && data.move) {
          showMove(data.move, entry.side === 'player' ? 'foe' : 'player', app, 'landing');
          if (moveAnimation) return Math.max(BEAT_MS.default, moveAnimation.duration);
        }
        // The doll takes the blow where its Pokémon would have.
        if (data.key === 'move.substitute.hit') {
          battlerFor(entry.side)?.setPose('hit');
          app.audio.blip('hit');
        }
        updateBars();
        break;
      }

      case 'volatile':
        say(t(entry.data?.fatigue ? 'move.fatigue' : `volatile.${entry.data?.state}.start`, {
          name: actorName,
          move: localized(moveOf(entry.data?.move)?.name, entry.data?.move ?? ''),
        }));
        // Confusion and infatuation play their own effect as they take hold,
        // like a condition.
        if (entry.data?.state === 'confusion' || entry.data?.state === 'infatuation') {
          battlerFor(entry.side)?.showStatus('confusion');
          updateBars();
          return BEAT_MS.status;
        }
        updateBars();
        break;

      case 'volatileActive':
        say(t(`volatile.${entry.data?.state}.active`, {
          name: actorName,
          // Infatuation names the one it is for.
          target: nameOf(entry.side === 'player' ? foe : player),
        }));
        // And again each turn it is checked, as the games play it.
        if (entry.data?.state === 'confusion' || entry.data?.state === 'infatuation') {
          battlerFor(entry.side)?.showStatus(entry.data.state);
          return BEAT_MS.status;
        }
        break;

      case 'volatileBlocked':
        say(t(`volatile.${entry.data?.state}.blocked`, {
          name: actorName,
          // A Taunt names the move it stopped.
          move: entry.data?.move ? localized(moveOf(entry.data.move)?.name, entry.data.move) : '',
        }));
        break;

      case 'volatileEnded':
        say(t(`volatile.${entry.data?.state}.end`, {
          name: actorName,
        }));
        updateBars();
        break;

      case 'confusionDamage':
        say(t('battle.confusionDamage', { name: actorName }));
        battlerFor(entry.side)?.setPose('hit');
        app.audio.blip('hit');
        updateBars();
        return BEAT_MS.damage;

      case 'perished':
        say(t('battle.perished', { name: actorName }));
        updateBars();
        break;

      case 'protect':
        say(t('battle.protecting', { name: actorName }));
        break;

      case 'protected':
        // One put up over the whole side is named.
        say(fill(entry.data?.move ? 'battle.guarded' : 'battle.protected'));
        break;

      case 'bounced':
        say(t('battle.bounced', { name: actorName }));
        break;

      case 'loafing':
        say(t('battle.loafing', { name: actorName }));
        break;

      case 'stole':
      case 'regrew': {
        const slug = entry.data?.item ?? '';
        say(t(entry.kind === 'stole' ? 'battle.stole' : 'battle.regrew', {
          name: actorName,
          item: localized(gameData().items[slug]?.name, slug),
        }));
        break;
      }

      case 'formChanged': {
        // The shape a Pokémon now wears: the sprite is reloaded by the key
        // change, the way a sent-out one is. A forme of null means back to
        // the ordinary shape, which is the usual thing a message names.
        const shifter = entry.data?.pokemon ?? actor;
        const forme = entry.data?.forme;
        // The shape it had, drawn until a Mega Evolution's light swallows it.
        const before = battlerFor(entry.side);
        loadBattler(entry.side, shifter ? { ...shifter, forme } : null);
        if (entry.data?.megaEntrance && shifter && forme && !megaShown.has(shifter)) {
          megaShown.add(shifter);
          const mega = entry.data.mega ?? {};
          const stone = localized(gameData().items[mega.stone]?.name, mega.stone ?? '');
          const ring = localized(gameData().items['mega-ring']?.name, 'mega-ring');
          say(!mega.stone
            ? t('mega.wish', { name: nameOf(shifter) })
            : mega.ring
            ? t('mega.reacting', { name: nameOf(shifter), stone, ring })
            : t('mega.reactingStone', { name: nameOf(shifter), stone }));
          const formName = speciesOf(shifter.speciesId)?.forms?.find((form) => form.slug === forme);
          const spot = entry.side === 'player' ? PLAYER_SPOT : FOE_SPOT;
          const reduceMotion = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches ?? false;
          const animation = createMegaEntrance({
            forme, side: entry.side, old: before, spriteKey: spriteKey({ ...shifter, forme }), speciesId: shifter.speciesId,
          }, spot, reduceMotion);
          animation.onDone = () => {
            say(t('mega.evolved', { name: nameOf(shifter), form: localized(formName?.name, forme) }));
            updateBars();
            beat = BEAT_MS.status;
          };
          app.audio.blip(animation.profile.sound);
          megaEntrance = animation;
          if (entry.side === 'player') megaStage.hidingCompanion = true;
          return 0;
        }
        if (entry.data?.forme) {
          const formName = speciesOf(shifter?.speciesId)?.forms?.find((form) => form.slug === entry.data.forme);
          say(t('battle.formChanged', {
            name: nameOf(shifter),
            form: localized(formName?.name, entry.data.forme),
          }));
        } else {
          say(t('battle.formReverted', { name: nameOf(shifter) }));
        }
        updateBars();
        app.audio.blip('confirm');
        break;
      }

      // An Illusion put on as its holder comes out: nothing to show yet — the
      // send-out after it throws the disguise.
      case 'illusion':
        if (entry.data?.pokemon && entry.data?.as) {
          disguises.set(entry.data.pokemon, entry.data.as);
          putOn.add(entry.data.pokemon);
        }
        return 0;

      // And taken off by the hit that reaches it: the Zoroark under it, by name.
      case 'illusionBroken': {
        const real = entry.data?.pokemon ?? null;
        if (real) disguises.delete(real);
        loadBattler(entry.side, real);
        say(t('battle.illusionBroken', { name: nameOf(real) }));
        updateBars();
        app.audio.blip('confirm');
        return BEAT_MS.status;
      }

      case 'formBroken':
        // The disguise shattering is its own moment: the ability line already
        // played, and the shape swap rides the same key change as above.
        loadBattler(entry.side, actor);
        say(t('battle.formBroken', {
          name: actorName,
          ability: localized(abilityOf(entry.data?.ability)?.name, entry.data?.ability ?? ''),
        }));
        battlerFor(entry.side)?.setPose('hit');
        app.audio.blip('hit');
        updateBars();
        return BEAT_MS.damage;

      case 'typeChanged':
        say(t('battle.typeChanged', {
          name: actorName,
          types: (entry.data?.types ?? [])
            .map((type) => localized(gameData().types[type]?.name, type))
            .join('·'),
        }));
        break;

      case 'hazard':
        say(t(`hazard.${entry.data?.hazard}`, { team }));
        break;

      case 'hazardCleared':
        say(t('hazard.cleared'));
        break;

      case 'hazardDamage':
        say(t(`hazard.${entry.data?.hazard}.hurt`, { name: actorName }));
        battlerFor(entry.side)?.setPose('hit');
        updateBars();
        return BEAT_MS.damage;

      case 'noEffect':
        say(fill(entry.data?.terrain ? 'battle.terrainGuards' : 'battle.noEffect'));
        break;

      // A move that went off and achieved nothing — not one the target was
      // immune to, which is the line above.
      case 'failed':
        say(t('battle.failed'));
        break;

      case 'flinch':
        say(t('battle.flinched', { name: actorName }));
        break;

      case 'ability':
        say(t('battle.ability', {
          name: actorName,
          ability: localized(abilityOf(entry.data?.ability)?.name, entry.data?.ability ?? ''),
        }));
        break;

      case 'transformed': {
        // It looks like what it copied from here on; the nameplate keeps its
        // own name, as the games' does.
        const self = actor;
        if (self) {
          const look = /** @type {any} */ ({ ...self, speciesId: entry.data?.speciesId, forme: entry.data?.forme ?? undefined });
          if (entry.side === 'player') playerLook = look;
          loadBattler(entry.side, look);
        }
        say(t('battle.transformed', {
          name: nameOf(self),
          target: localized(speciesOf(entry.data?.speciesId)?.name, ''),
        }));
        break;
      }

      case 'frisked': {
        const self = actor;
        const other = entry.side === 'player' ? foe : player;
        const slug = entry.data?.item ?? '';
        say(t('battle.frisked', {
          name: nameOf(self),
          target: nameOf(other),
          item: localized(gameData().items[slug]?.name, slug),
        }));
        break;
      }

      case 'abilityChanged':
        say(t('battle.abilityChanged', {
          name: actorName,
          ability: localized(abilityOf(entry.data?.ability)?.name, entry.data?.ability ?? ''),
        }));
        break;

      case 'abilityTraced':
        say(t('battle.abilityTraced', {
          name: actorName,
          ability: localized(abilityOf(entry.data?.ability)?.name, entry.data?.ability ?? ''),
        }));
        break;

      case 'abilityDamage':
        say(fill(entry.data?.note ?? 'battle.hurt'));
        battlerFor(entry.side)?.setPose('hit');
        app.audio.blip('hit');
        updateBars();
        return BEAT_MS.damage;

      case 'weather':
        say(fill(entry.data?.line ?? `weather.${entry.data?.weather}.${entry.data?.primal ? 'primalStart' : 'start'}`));
        break;

      case 'weatherEnded':
        say(t(`weather.${entry.data?.value}.${entry.data?.primal ? 'primalEnd' : 'end'}`));
        break;

      case 'weatherDamage':
        say(t(`weather.${entry.data?.weather}.hurt`, { name: actorName }));
        battlerFor(entry.side)?.setPose('hit');
        updateBars();
        break;

      case 'terrain':
        say(fill(entry.data?.line ?? `terrain.${entry.data?.terrain}.start`));
        break;

      case 'terrainEnded':
        say(t(`terrain.${entry.data?.value}.end`));
        break;

      case 'screen':
        say(t(`screen.${entry.data?.screen}`, { team }));
        break;

      case 'screenEnded':
        say(t(`screen.${entry.data?.value}.end`, { team }));
        break;

      case 'trickRoom':
        say(t(entry.data?.state === 'ended' ? 'field.trickRoomEnded' : 'field.trickRoom', {
          name: actorName,
        }));
        break;

      case 'trickRoomEnded':
        say(t('field.trickRoomEnded'));
        break;

      case 'tailwind':
        say(t(entry.side === 'player' ? 'field.tailwind' : 'field.tailwindFoe'));
        break;

      case 'tailwindEnded':
        say(t(entry.side === 'player' ? 'field.tailwindEnded' : 'field.tailwindFoeEnded'));
        break;

      case 'charging':
        say(t('battle.charging', {
          name: actorName,
          move: localized(moveOf(entry.data?.move)?.name, entry.data?.move ?? ''),
        }));
        break;

      case 'recharge':
        say(t('battle.recharge', { name: actorName }));
        break;

      case 'restored':
        say(t('battle.restored', {
          name: actorName,
          item: localized(gameData().items[entry.data?.item]?.name, entry.data?.item ?? ''),
        }));
        break;

      case 'item': {
        const name = localized(gameData().items[entry.data?.item]?.name, entry.data?.item ?? '');
        say(entry.data?.used
          ? t('battle.itemUsed', { name: nameOf(player), item: name })
          : t('items.cannotUse'));
        app.audio.blip(entry.data?.used ? 'confirm' : 'error');
        updateBars();
        break;
      }

      case 'berry':
      case 'heldFired': {
        // A berry is eaten; a policy, a seed or an orb simply goes off. The
        // item's own pocket is what tells them apart, so the engine does not
        // have to carry two log entries for one moment.
        const slug = entry.data?.item ?? '';
        const item = gameData().items[slug];
        const holder = entry.side === 'foe' ? foe : player;
        say(t(item?.pocket === 'berries' ? 'battle.berryEaten' : 'battle.heldFired', {
          name: nameOf(holder),
          item: localized(item?.name, slug),
        }));
        app.audio.blip('confirm');
        updateBars();
        break;
      }

      case 'endure': {
        const holder = actor;
        // A Sturdy holds on where a Focus Sash would have been spent, so the
        // line names whichever of the two did it.
        const name = entry.data?.ability
          ? localized(abilityOf(entry.data.ability)?.name, entry.data.ability)
          : localized(gameData().items[entry.data?.item]?.name, entry.data?.item ?? '');
        say(t('battle.endured', { name: nameOf(holder), item: name }));
        app.audio.blip('hit');
        updateBars();
        break;
      }

      case 'faint': {
        // From the entry rather than from `battle.foe`: by the time the log is
        // played back the engine has already moved on, and the last foe to
        // fall leaves `battle.foe` empty — which is why the line read
        // "은(는) 쓰러졌다!" with no name, and why nothing reached the tray.
        const fainter = entry.data?.pokemon ?? actor;
        if (entry.side === 'foe' && fainter) foeFallen.add(fainter);
        say(t('battle.fainted', { name: nameOf(fainter) }));
        battlerFor(entry.side)?.setPose('lose');
        app.audio.blip('faint');
        if (entry.side === 'foe' && fainter) defeated.push(fainter);
        return BEAT_MS.faint;
      }

      case 'sendOut': {
        // A disguise left over from an earlier time out is not worn again
        // unless an `illusion` line just put it back on.
        if (entry.data?.pokemon) {
          if (!putOn.has(entry.data.pokemon)) disguises.delete(entry.data.pokemon);
          putOn.delete(entry.data.pokemon);
        }
        if (friendly && entry.side==='player') {
          playerLook = null;
          session.active=entry.data.pokemon;
          toss('player',look(session.active));
          loadBattler('player',look(session.active));
          playerPlate.set(look(session.active));
          updateBars();
          return holdForShiny(session.active,BEAT_MS.go);
        }
        loadedFoeId = '';
        if (!friendly) loadedPlayerId = '';
        const incoming = entry.data?.pokemon ?? battle.foe?.pokemon ?? null;
        if (trainer || friendly) toss('foe', look(incoming));
        loadBattler('foe', look(incoming));
        if (!friendly) loadBattler('player', playerLook ?? player);
        updateBars();
        // A trainer sends the next one out; only a wild Pokémon appears of its
        // own accord, so only a wild battle reads the encounter line here.
        const sent = entry.data?.pokemon ?? battle.foe?.pokemon ?? null;
        shownFoe = sent;
        foePlate.set(look(sent));
        updateBars();
        say(friendly ? t('friends.sent',{name:nameOf(look(sent))}) : trainer
          ? t('battle.foeSentOut', { trainer: localized(trainer.name, ''), name: nameOf(look(sent)) })
          : t('event.wild', { name: nameOf(look(sent)) }));
        // A trainer's shiny sparkles out of its ball; a wild one in place.
        if (!trainer && !friendly && sent?.shiny) sparkle('foe', app);
        return trainer || friendly ? holdForShiny(sent, BEAT_MS.faint) : sent?.shiny ? Math.max(BEAT_MS.faint, SHINY_MS) : BEAT_MS.faint;
      }

      case 'experience':
        say(t('battle.expGained', { name: nameOf(player), amount: entry.data?.amount ?? 0 }));
        break;

      case 'levelUp':
        say(t('battle.levelUp', { name: nameOf(player), level: entry.data?.level ?? levelOf(player) }));
        app.audio.playJingle(gameData().bgm.cues.levelUp ?? null);
        updateBars();
        break;

      case 'canLearn': {
        // A free slot means the move is simply learned, as in the games; with
        // four moves already the player swaps it in from the Pokémon screen.
        const move = entry.data?.move;
        if (!move) break;
        const moveName = localized(moveOf(move)?.name, move);
        if (player.moves.length < 4) {
          setMove(player, player.moves.length, move);
          say(t('battle.learned', { name: nameOf(player), move: moveName }));
          break;
        }
        // Four already. The games say so rather than dropping the move
        // silently, which left no sign anywhere that there was something new
        // waiting in the Pokémon screen's move list.
        say(t('battle.cannotLearnMore', { name: nameOf(player), move: moveName }));
        app.toast(t('battle.cannotLearnMore', { name: nameOf(player), move: moveName }), 3200);
        break;
      }

      case 'end':
        // A battle that ends while one side is up in the sky or under the
        // ground brings it back to see the end.
        playerBattler?.comeBack();
        foeBattler?.comeBack();
        if (battle.outcome === 'draw') {
          say(t('battle.turnLimitDraw'));
        }
        if (friendly && battle.outcome === 'escaped') say(t('friends.retreatBoth'));
        if (friendly && (engine.outcome === 'won' || engine.outcome === 'lost')) {
          const winner = engine.outcome === 'won' ? 0 : 1;
          say(friendlySide === winner ? t('friends.victory') : t('battle.lost'));
          // The winner as this window shows it: its own side in front.
          const mine = friendlySide === winner;
          if ((mine ? player : foe)?.hp > 0) (mine ? playerBattler : foeBattler)?.setPose('win');
        }
        if (battle.outcome === 'won') {
          // The games say nothing more after a wild Pokémon's faint and the
          // experience — the fight is simply over — and name the trainer beaten.
          if (trainer) say(t(leader ? 'battle.wonLeader' : 'battle.wonTrainer', { trainer: localized(trainer.name, '') }));
          // A companion that went down last has won lying down.
          if (!friendly && player.hp > 0) playerBattler?.setPose('win');
          // The win's cue with the hop it is for. It used to wait for the
          // fight to hand back, and was heard over the road a beat after the
          // hop had finished. The battle's theme goes quiet under it, and
          // whatever the caller puts on next starts once it is over.
          if (fanfare?.name) app.audio.playJingle(fanfare.name, fanfare.options);
        } else if (battle.outcome === 'fled' || battle.outcome === 'escaped') {
          // Nobody was beaten: the line that sent it away has already been
          // said, and the battle simply ends — the wild one gone from its
          // spot, or the companion away from it, which leaves the wild one
          // standing.
          if (battle.outcome === 'fled') {
            if (entry.data?.reason === 'stalemate') say(t('battle.lostWild', { name: nameOf(foe) }));
            foeBattler?.setPose('lose');
          }
        } else if (!friendly && battle.outcome === 'lost') {
          say(t('battle.lost'));
        }
        return BEAT_MS.end;

      default:
        return 120;
    }
    return BEAT_MS[entry.kind] ?? BEAT_MS.default;
  }

  /** @param {import('../core/app.mjs').App} app */
  async function finishUp(app) {
    if (finished) return;
    finished = true;
    if (friendly) {
      // The host's view of it, which both windows agree on.
      onFinish({ outcome: /** @type {'won'|'lost'|'fled'|'draw'} */ (engine.outcome), defeated });
      return;
    }

    // Anything but a berry that the battle used up is the companion's again.
    restoreHeldItem(session.active, startItem);


    // Whatever shape the battle put anyone in — a Primal Kyogre, a Crowned
    // Zacian, a Zen Mode — is let go of; a held mask or a chosen Sky Forme
    // stays on.
    for (const pokemon of [session.active, ...defeated]) settleForme(pokemon);

    // A Natural Cure and a Regenerator do on the way out what they do on
    // being switched out; a Pickup now and then finds something after a win.
    afterBattle(session.active, maxHp(session.active));
    // A bad poison is an ordinary one once the battle is over, as it is since
    // Black and White: the counter that made it worse is a battle's.
    session.active.toxic = false;
    if (battle.outcome === 'won' && abilityName(session.active) === 'pickup' && session.rng.chance(PICKUP_CHANCE)) {
      const pool = (gameData().itemTiers?.['poke-ball'] ?? []).filter((slug) => !alreadyOwned(session, slug));
      const found = pickFind(session, pool);
      if (found) {
        session.addItem(found);
        app.toast(t('battle.pickup', { name: nameOf(session.active), item: localized(gameData().items[found]?.name, found) }), 3200);
      }
    }
    // And whatever its Pay Days scattered is picked up.
    if (battle.outcome === 'won' && battle.coins > 0) {
      earn(session, battle.coins);
      app.toast(t('money.picked', { amount: formatMoney(battle.coins) }), 2600);
    }
    // A Honey Gather comes back with Honey now and then, likelier the higher
    // its level: five percent for every ten levels begun.
    const honeyChance = Math.ceil(levelOf(session.active) / 10) * 0.05;
    if (abilityName(session.active) === 'honey-gather' && gameData().items.honey && !alreadyOwned(session, 'honey') && session.rng.chance(honeyChance)) {
      session.addItem('honey');
      app.toast(t('battle.pickup', { name: nameOf(session.active), item: localized(gameData().items.honey?.name, 'honey') }), 3200);
    }

    // Friendship: levelling up earns it, fainting costs a little.
    const levels = levelOf(session.active) - startLevel;
    if (levels > 0) friendshipForLevels(session.active, levels);
    if (battle.outcome === 'lost') gainFriendship(session.active, -1);

    // An evolution the win allows plays out on its own screen, over this one,
    // before the battle hands back to whoever started it — unless the player
    // stopped it at this level already.
    const evolution = battle.outcome === 'won'
      ? offeredEvolution(session.active, {
          // A levelling evolution waits for a level, as in the games.
          levelled: levels > 0,
          timeOfDay: timeOfDay(),
          crits: battle.player.marks.crits ?? 0,
          box: session.box,
          raining: weatherForArea(session.area) === 'rain',
          areaTags: session.area?.tags ?? [],
        })
      : null;
    if (evolution) {
      app.push(evolutionScene({
        session,
        pokemon: session.active,
        to: evolution.to,
        stoppable: true,
        // The games evolve once the battle is over, so the music after it is
        // the road's (or whatever played before the fight), not the battle's.
        after: musicBefore,
        onFinish: () => {
          app.pop();
          handBack();
        },
      }));
      return;
    }
    handBack();
  }

  /** Whatever this battle's levels and evolution taught noted down, and the battle over. */
  function handBack() {
    noteLearnedMoves(session.active, session.machines);

    battle.release();
    onFinish({
      outcome: /** @type {'won'|'lost'|'fled'|'draw'} */ (battle.outcome === 'escaped' ? 'fled' : battle.outcome),
      defeated,
    });
  }

  /** @param {'player'|'foe'|undefined} side */
  function battlerFor(side) {
    return side === 'player' ? playerBattler : foeBattler;
  }

  /**
   * Stand each side's substitute up, or take it away, on the line that has it so.
   * @param {import('../engine/battle.mjs').LogEntry} entry
   */
  function followDolls(entry) {
    if (!entry.dolls) return;
    for (const side of /** @type {const} */ (['player', 'foe'])) {
      const up = entry.dolls[side];
      if (up === dolls[side]) continue;
      dolls[side] = up;
      // The one it stood in for has left the field, and its picture with it.
      if (entry.kind === 'sendOut' && entry.side === side) continue;
      if (up) battlerFor(side)?.raiseDoll(dollSprite);
      else battlerFor(side)?.loseDoll((entry.hp?.[side] ?? 1) > 0);
    }
  }

  /**
   * Whether a line is one its Pokémon is seen in itself, not its substitute:
   * using a move, Mega Evolving, falling.
   * @param {import('../engine/battle.mjs').LogEntry} entry
   */
  function showsItself(entry) {
    return entry.kind === 'move' || entry.kind === 'faint' || (entry.kind === 'formChanged' && Boolean(entry.data?.megaEntrance));
  }

  /**
   * Whether a line — one of those, or the end, which both sides see — has to
   * wait for its Pokémon to come out from behind its substitute, which this
   * has it do.
   * @param {import('../engine/battle.mjs').LogEntry} entry
   */
  function waitsForItself(entry) {
    if (held === entry) {
      held = null;
      return false;
    }
    const waited = entry.kind === 'end' ? [playerBattler, foeBattler] : showsItself(entry) ? [battlerFor(entry.side)] : [];
    const waits = waited.map((battler) => battler?.stepOut()).some(Boolean);
    if (waits) held = entry;
    return waits;
  }

  /** Back behind their substitutes, whoever has one and nothing more to do itself. */
  function goBehindDolls() {
    const next = queue[0];
    if (next ? next.kind === 'end' : !battle.running) return;
    for (const side of /** @type {const} */ (['player', 'foe'])) {
      const busy = next?.side === side && (showsItself(next) || next.data?.hide);
      if (!busy) battlerFor(side)?.stepBehind();
    }
  }

  /**
   * Whether the Substitute just announced puts a doll up, as the lines still
   * to come have it.
   * @param {'player'|'foe'|undefined} side
   */
  function raisesDoll(side) {
    if (!side || dolls[side]) return false;
    const over = queue.findIndex((entry) => entry.kind === 'move');
    return queue.slice(0, over < 0 ? undefined : over).some((entry) => entry.dolls?.[side]);
  }

  /** @param {string} text */
  function say(text) {
    message.textContent = text;
  }

  /**
   * Point both bars at what the line being played says they stood at.
   *
   * Falling back to the Pokémon's own hit points covers the first paint, and
   * any entry written before the stamp existed.
   */
  function updateBars() {
    playerBar.set(session.active, playing?.hp?.player);
    foeBar.set(shownFoe, playing?.hp?.foe);
    playerPlate.set(look(session.active), playing?.statuses ? playing.statuses.player : undefined);
    foePlate.set(look(shownFoe), playing?.statuses ? playing.statuses.foe : undefined);
  }

  /**
   * What is over and under the field, as a line of chips above the message
   * box: a battle where the rain decides the damage should say that it is
   * raining for as long as it is, not only on the turn it started.
   *
   * Read off the line being played, as the bars are, so the sky changes on
   * the line that changes it — not where the turn ended up. Before the first
   * line, it is the sky the battle opened under.
   */
  function updateField() {
    const field = playing?.field ?? battle.startingField;
    shownWeather = field.weather ?? null;
    ground?.show(field);
    setChildren(conditions, [
      field.weather
        ? el('span.field-chip', { text: t(`weather.${field.weather}.${field.primal ? 'primalName' : 'name'}`) })
        : null,
      field.terrain
        ? el('span.field-chip', { text: t(`terrain.${field.terrain}.name`) })
        : null,
    ]);
  }
}

/**
 * A name and level caption over a health bar, with the status condition
 * beside the name as the games' nameplates carry it.
 *
 * It can be pointed at somebody else: a trainer sends out a second Pokémon and
 * the plate over the bar was still naming the one that fainted.
 */
function nameplate(pokemon) {
  const node = el('span.battle-name');

  /**
   * @param {import('../engine/pokemon.mjs').Pokemon|null|undefined} next
   * @param {string|null} [status] the condition to show, where the caller
   *   knows it better than the Pokémon does — during the playback of a turn
   *   the engine has already finished
   */
  const set = (next, status) => {
    if (!next) {
      node.textContent = '';
      return;
    }
    const name = nameOf(next);
    // The ♂ and ♀ in their own colours, as the games' nameplates draw them.
    const condition = status === undefined ? next.status : status;
    setChildren(node, [
      name,
      next.gender ? el(`span.gender-mark.${next.gender}`, { text: t(`pokemon.gender.${next.gender}`) }) : null,
      shinyMark(next),
      statusMark(condition, t(`status.${condition}.short`)),
      `  ${t('slot.level', { level: levelOf(next) })}`,
    ]);
  };

  set(pokemon);
  return { root: node, set };
}

/**
 * One bar, moving at one speed — which is what the games have.
 *
 * The bar is animated here rather than by a CSS transition: a transition runs
 * for the time it is given whatever distance it has to cover, so a two-point
 * scratch and a bar-emptying hit took exactly as long as each other. The
 * number counts along with it, as it does on the cartridge, so the two never
 * disagree about how much is left.
 */
export function healthBar() {
  const fill = el('i');
  const text = el('span.battle-hp');
  const track = el('div.battle-track', {}, [fill, text]);

  /** What the bar is showing, what it is heading for, and how fast. */
  let shown = /** @type {{hp: number, max: number}|null} */ (null);
  let goal = 0;
  /** Hit points a millisecond, signed. */
  let rate = 0;

  function paint() {
    if (!shown) {
      fill.style.width = '0%';
      text.textContent = '';
      return;
    }
    const ratio = shown.max > 0 ? Math.max(0, Math.min(1, shown.hp / shown.max)) : 0;
    fill.style.width = `${ratio * 100}%`;
    // The thresholds the games change colour at: half, and a fifth.
    fill.style.background = ratio > 0.5 ? '#63bb5b' : ratio > 0.2 ? '#f3d23b' : '#d8443c';
    text.textContent = `${Math.round(shown.hp)}/${shown.max}`;
  }

  return {
    root: track,

    /**
     * @param {import('../engine/pokemon.mjs').Pokemon|null} pokemon
     * @param {number} [at] the hit points to show, where the caller knows them
     *   better than the Pokémon does — which is any moment during the playback
     *   of a turn the engine has already finished
     */
    set(pokemon, at) {
      if (!pokemon) {
        shown = null;
        rate = 0;
        paint();
        return;
      }

      const max = maxHp(pokemon);
      const hp = Math.max(0, Math.min(max, typeof at === 'number' ? at : pokemon.hp));

      // A bar arriving for the first time, or one whose Pokémon has just
      // changed shape under it, is simply drawn where it stands.
      if (!shown || shown.max !== max) {
        shown = { hp, max };
        goal = hp;
        rate = 0;
        paint();
        return;
      }

      goal = hp;
      const distance = Math.abs(goal - shown.hp) / max;
      const duration = Math.max(DRAIN_MIN_MS, distance * DRAIN_FULL_MS);
      rate = (goal - shown.hp) / duration;
      paint();
    },

    /** @param {number} deltaMs */
    update(deltaMs) {
      if (!shown || rate === 0 || shown.hp === goal) return;
      const next = shown.hp + rate * deltaMs;
      shown.hp = rate > 0 ? Math.min(goal, next) : Math.max(goal, next);
      if (shown.hp === goal) rate = 0;
      paint();
    },
  };
}

/**
 * The item the policy would throw this turn, if any.
 *
 * A condition is the whole of it — the same vocabulary the auto-battle screen
 * uses — and `never` means the bag only opens when the player opens it.
 *
 * @param {import('../engine/session.mjs').Session} session
 * @param {import('../engine/pokemon.mjs').Pokemon} pokemon
 * @returns {string|null}
 */
export function autoHeal(session, pokemon) {
  const policy = session.itemPolicy?.healing;
  if (!policy || policy.condition === 'never') return null;

  const health = pokemon.hp / Math.max(1, maxHp(pokemon));
  const thresholds = { hpTwoThirds: 2 / 3, hpHalf: 1 / 2, hpThird: 1 / 3, hpQuarter: 1 / 4 };
  const threshold = thresholds[policy.condition];
  if (threshold === undefined || health > threshold) return null;

  return healingItemFor(session, pokemon, policy.item);
}

const MIRRORED_OUTCOME = { won: 'lost', lost: 'won', escaped: 'fled', fled: 'escaped' };

/**
 * What the field and the two sides stand at, for a friend battle's status
 * check: the weather and the terrain, what covers the whole field, and for
 * each side the stat stages of the one out and what that side has put up.
 * Read from this window's side, so "mine" is always its own.
 *
 * @param {any} engine
 * @param {'player'|'foe'} own the engine's side this window plays
 */
function friendlyStatus(engine, own) {
  const field = engine.field;
  const sideOf = (key) => {
    const out = engine[key];
    // The other side is read as it is shown: in its Illusion, while it holds.
    return {
      pokemon: out ? (key !== own && out.marks?.illusion ? illusionLook(out.pokemon, out.marks.illusion) : out.pokemon) : null,
      stages: { ...(out?.stages ?? {}) },
      screens: { ...field.screens[key] },
      tailwind: field.tailwind[key],
      hazards: { ...field.hazards[key] },
      guards: { ...field.sides[key] },
    };
  };
  return {
    weather: field.weather, primal: field.primal, weatherTurns: field.weatherTurns,
    terrain: field.terrain, terrainTurns: field.terrainTurns,
    trickRoom: field.trickRoom, gravity: field.gravity, magicRoom: field.magicRoom, wonderRoom: field.wonderRoom,
    mine: sideOf(own), theirs: sideOf(own === 'player' ? 'foe' : 'player'),
  };
}

/** A log entry as the guest's window reads it: whatever it says of one side, said of the other. */
function mirrored(entry) {
  const turned = { ...entry };
  if (entry.side) turned.side = entry.side === 'player' ? 'foe' : 'player';
  // What the bars and the plates stood at.
  for (const pair of ['hp', 'statuses', 'dolls']) {
    if (entry[pair]) turned[pair] = { player: entry[pair].foe, foe: entry[pair].player };
  }
  // The few lines whose key itself says whose side it was.
  const key = entry.data?.key;
  if (typeof key === 'string' && key.startsWith('move.hazardGone.')) {
    turned.data = { ...entry.data, key: key.endsWith('Foe') ? key.slice(0, -3) : key + 'Foe' };
  }
  return turned;
}

/**
 * The engine as one window of a friend battle sees it. The host's window gets
 * it as it is; the guest's gets it turned round — `player` and `foe` swapped,
 * every log entry with them, and the outcome read from the guest's side —
 * while the engine underneath still plays the host's side, so both windows
 * stay on the same battle.
 *
 * @param {Battle} engine
 * @param {boolean} guest
 * @returns {any}
 */
export function friendlyView(engine, guest) {
  if (!guest) return engine;
  return new Proxy(engine, {
    get(target, prop) {
      if (prop === 'takeTurn') return (...args) => target.takeTurn(...args).map(mirrored);
      if (prop === 'opening') return target.opening.map(mirrored);
      if (prop === 'player') return target.foe;
      if (prop === 'foe') return target.player;
      if (prop === 'outcome') return MIRRORED_OUTCOME[target.outcome] ?? target.outcome;
      const value = Reflect.get(target, prop, target);
      return typeof value === 'function' ? value.bind(target) : value;
    },
    set(target, prop, value) {
      target[prop] = prop === 'outcome' ? (MIRRORED_OUTCOME[value] ?? value) : value;
      return true;
    },
  });
}
