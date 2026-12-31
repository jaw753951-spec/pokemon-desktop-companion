/*
 * The trailer's director, run inside the game's own page by `record.mjs`.
 *
 * It takes the page's clock over — animation frames, timers, `performance.now`
 * and `Date` all run on a virtual clock that only moves when a frame is asked
 * for — so every shot plays out the same way however long a frame takes to
 * photograph. Each shot is a few lines that set the game up, and optionally
 * something to do before every frame. What the game asks the speakers for is
 * written down rather than played, and mixed into the soundtrack afterwards.
 *
 * Not part of the shipped app.
 */
(() => {
  const FPS = 60;
  const STEP_MS = 1000 / FPS;
  /** One bar of the soundtrack (Emerald's champion battle, which loops at ten bars). */
  const BAR = 1.1321;
  const BEAT = BAR / 4;

  const app = () => window.__pdcApp;
  const session = () => app().session;
  const lang = () => document.documentElement.lang || 'ko';

  // ------------------------------------------------------------------ clock

  const clock = {
    now: performance.now(),
    rafs: /** @type {Array<{id: number, cb: FrameRequestCallback}>} */ ([]),
    timers: /** @type {Array<{id: number, at: number, cb: () => void, every?: number}>} */ ([]),
    nextId: 1,
    /** How fast the game runs against the film: 1 is real time. */
    speed: 1,
    hour: 12,
  };
  const realRAF = window.requestAnimationFrame.bind(window);
  const RealDate = Date;
  const dateBase = RealDate.now();
  const clockBase = clock.now;

  function install() {
    performance.now = () => clock.now;
    // The road is lit for the hour, so the hour is the director's too.
    window.Date = class extends RealDate {
      constructor(...args) {
        if (args.length === 0) {
          super(dateBase + (clock.now - clockBase));
          this.setHours(clock.hour, 0, 0, 0);
        } else {
          super(...args);
        }
      }
      static now() {
        return dateBase + (clock.now - clockBase);
      }
    };
    window.requestAnimationFrame = (cb) => {
      const id = clock.nextId++;
      clock.rafs.push({ id, cb });
      return id;
    };
    window.cancelAnimationFrame = (id) => {
      clock.rafs = clock.rafs.filter((entry) => entry.id !== id);
    };
    window.setTimeout = (cb, ms = 0, ...rest) => {
      const id = clock.nextId++;
      clock.timers.push({ id, at: clock.now + Math.max(0, Number(ms) || 0), cb: () => cb(...rest) });
      return id;
    };
    window.clearTimeout = (id) => {
      clock.timers = clock.timers.filter((entry) => entry.id !== id);
    };
  }

  /** Move the clock on one frame's worth of film, and run the game's frame. */
  function step(ms = STEP_MS) {
    clock.now += ms * clock.speed;
    for (let guard = 0; guard < 100; guard++) {
      const due = clock.timers.filter((entry) => entry.at <= clock.now).sort((a, b) => a.at - b.at);
      if (!due.length) break;
      for (const entry of due) {
        clock.timers = clock.timers.filter((other) => other !== entry);
        try { entry.cb(); } catch (error) { console.error(error); }
      }
    }
    const rafs = clock.rafs;
    clock.rafs = [];
    for (const entry of rafs) {
      try { entry.cb(clock.now); } catch (error) { console.error(error); }
    }
  }

  /** Let real time pass — for images to decode — without moving the game. */
  const settle = (ms = 50) => new Promise((resolve) => window.__realSetTimeout(resolve, ms));
  window.__realSetTimeout = window.setTimeout.bind(window);

  // ------------------------------------------------------------------ sound

  const audioLog = [];
  let recording = false;
  /** Whether the shot rolling keeps its Pokémon's cries out of the film (`quiet`). */
  let hushed = false;
  let filmTime = 0;

  /** Told whatever the game asks the speakers for, as it asks: a short's cue for what is happening. */
  let onSound = /** @type {((method: string, args: any[]) => void) | null} */ (null);

  function muteAndLog() {
    const audio = app().audio;
    for (const method of ['playCry', 'blip', 'playJingle', 'playMusic', 'playSample', 'stopMusic', 'playEffect']) {
      audio[method] = (...args) => {
        if (method === 'playMusic') audio.wanted = args[0] ?? null;
        try { onSound?.(method, args); } catch (error) { console.error(error); }
        // Buttons pressed in the one frame (a bag opened straight on a pocket)
        // click once: their blips laid together were louder than any other
        // sound (user, 2026-12-01).
        const doubled = method === 'blip' && audioLog.some((entry) => entry.t === filmTime && entry.method === 'blip');
        if (recording && !doubled && !(hushed && method === 'playCry')) audioLog.push({ t: filmTime, method, args: method === 'playEffect' ? [args[0], { volume: args[1]?.volume ?? 1, rate: args[1]?.rate ?? 1, seconds: Math.min(60, args[1]?.seconds ?? 60) }] : args });
        return Promise.resolve();
      };
    }
  }

  // ------------------------------------------------------------------ helpers

  const wait = (ms) => settle(ms);
  const clickText = (selector, texts) => {
    const nodes = [...document.querySelectorAll(selector)];
    const match = nodes.find((node) => texts.some((text) => (node.textContent || '').includes(text)));
    if (match) { match.click(); return true; }
    console.log('no match for ' + JSON.stringify(texts));
    return false;
  };
  const clickImageAlt = (alts) => {
    const image = [...document.querySelectorAll('img')].find((node) => alts.includes(node.alt));
    if (image) { (image.closest('button') || image).click(); return true; }
    return false;
  };
  const closeAll = () => {
    for (const modal of document.querySelectorAll('.modal')) modal.remove();
    while (app().stack.length > 1) app().pop();
    app().scene.setPaused?.(false);
  };
  const imports = {};
  const load = async (path) => (imports[path] ??= await import(path));

  async function preload(paths) {
    const { loadImage } = await load('./core/assets.mjs');
    await Promise.all(paths.map((path) => loadImage(path).catch(() => null)));
  }

  async function pokemonArt(ids, battle = false) {
    const { artOf } = await load('./core/data.mjs');
    const { battlerArt } = await load('./render/battler.mjs');
    const paths = ids.map((id) => (battle ? battlerArt({ speciesId: id }) : artOf({ speciesId: id }))?.path).filter(Boolean);
    await preload(paths);
  }

  /** A Pokémon of a species at a level, put on as the travelling one. */
  async function travelWith(speciesId, level) {
    const { createPokemon } = await load('./engine/pokemon.mjs');
    const pokemon = createPokemon(session().rng, speciesId, level, { ivFloor: 20 });
    pokemon.shiny = false;
    session().active = pokemon;
    return pokemon;
  }

  async function foe(speciesId, level, hpShare = 1) {
    const { createPokemon, maxHp } = await load('./engine/pokemon.mjs');
    const pokemon = createPokemon(session().rng, speciesId, level, { ivFloor: 20 });
    pokemon.shiny = false;
    pokemon.hp = Math.max(1, Math.round(maxHp(pokemon) * hpShare));
    return pokemon;
  }

  /**
   * The battle engine's next turn, written out instead of fought: the shots
   * are about what a move looks like, not about how a fight goes.
   */
  let scripted = null;
  let turnTaken = false;
  /** Whether the turns the engine fights for itself are written to the console, for choosing a take. */
  let turnLog = false;
  /** Told each turn the engine fights for itself, as it is taken and before it is played. */
  let onTurn = /** @type {((entries: any[]) => void) | null} */ (null);
  /** Frames of white still to come after a cut inside a shot. */
  let flashLeft = 0;
  const FLASH_FRAMES = 12;
  /** How far a shot has closed the shutter itself, 0 open to 1 shut, over whatever the cuts ask for. */
  let manualShut = 0;
  /** Puts another species, at the same level, in a waiting foe's place (`--foe`); its own dice, so the road's are not moved. */
  let foeSwapper = /** @type {((combatant: any, species: number) => void) | null} */ (null);
  async function scriptTurns() {
    const { Battle } = await load('./engine/battle.mjs');
    const { createPokemon, levelOf, setMove } = await load('./engine/pokemon.mjs');
    const { Rng } = await load('./core/rng.mjs');
    foeSwapper = (combatant, species) => {
      const old = combatant.pokemon;
      const pokemon = createPokemon(new Rng(species * 7919 + levelOf(old)), species, levelOf(old));
      pokemon.shiny = false;
      pokemon.heldItem = journey.noFoeBerries && old.heldItem?.endsWith('-berry') ? null : old.heldItem;
      combatant.pokemon = pokemon;
      combatant.turn.startHp = pokemon.hp;
    };
    if (Battle.prototype.__trailer) return;
    const take = Battle.prototype.takeTurn;
    Battle.prototype.__trailer = true;
    // On film only: on the capture screen a big Pokémon is drawn smaller, standing where it stood,
    // so its wings and head stay inside the phone's picture (user, 2026-12-03: Salamence was cut).
    const { Battler } = await load('./render/battler.mjs');
    const drawBattler = Battler.prototype.draw;
    Battler.prototype.draw = function draw(context) {
      if (!this.sprite || !document.querySelector('.capture-screen')) return drawBattler.call(this, context);
      const scale = this.scale;
      const fit = Math.min(1, CAPTURE_FIT.width / (this.sprite.width * scale), (this.y - CAPTURE_FIT.top) / (this.sprite.height * scale));
      this.scale = scale * fit;
      try {
        return drawBattler.call(this, context);
      } finally {
        this.scale = scale;
      }
    };
    // On film only (`--foe 1:58`): the lead is swapped as the battle is built, before the screen shows it;
    // the ones after it wait for the first turn below (user, 2026-12-02: "테오키스 빼고 다른 포켓몬으로").
    Object.defineProperty(Battle.prototype, 'foe', {
      configurable: true,
      get() { return this.__foe; },
      set(combatant) {
        // On film only (`--wild-moves dragon-claw,flamethrower`): a wild foe's moves, in order.
        if (combatant && this.foe === undefined && !this.trainerBattle && journey.wildMoves?.length) {
          journey.wildMoves.forEach((move, index) => setMove(combatant.pokemon, index, move));
          if (turnLog) console.log('wild moves: ' + combatant.pokemon.moves.map((entry) => entry.move).join(','));
        }
        if (combatant && this.foe === undefined && this.trainerBattle && this.foeCount > 1) {
          if (turnLog) console.log('foes: ' + [combatant, ...(this.foeQueue ?? [])].map((foe) => `${foe.pokemon.speciesId}@${levelOf(foe.pokemon)}`).join(' '));
          const lead = journey.foeSwap.find(({ at }) => at === 1);
          if (lead && !journey.foeSwapped && foeSwapper) foeSwapper(combatant, lead.species);
        }
        this.__foe = combatant;
      },
    });
    Battle.prototype.takeTurn = function takeTurn() {
      // A fight that has played its script is over as far as the film goes:
      // the turn after it would open with whatever the engine has queued up,
      // an Intimidate or the like, before the cut.
      if (this.__scripted) return [];
      // On film only (`--no-foe-berries`): the other side's berries are taken off before they can be eaten.
      if (journey.noFoeBerries) {
        for (const foe of [this.foe, ...(this.foeQueue ?? [])]) {
          if (foe?.pokemon.heldItem?.endsWith('-berry')) foe.pokemon.heldItem = null;
        }
      }
      // On film only (`--foe 2:37`): a trainer's Pokémon at a place in their party swapped for another species
      // at the same level, before the first turn of the day's first trainer fight with that many (user, 2026-11-29).
      if (journey.foeSwap.length && !journey.foeSwapped && this.turn === 0 && this.foeCount > 1 && foeSwapper) {
        const line = [this.foe, ...(this.foeQueue ?? [])];
        for (const { at, species } of journey.foeSwap) {
          const combatant = line[at - 1];
          if (combatant && at > 1) foeSwapper(combatant, species);
        }
        journey.foeSwapped = true;
      }
      if (!scripted) {
        const entries = take.call(this);
        if (turnLog) console.log('turn: ' + entries.map((entry) => entry.kind + (entry.side ? ':' + entry.side : '') + (entry.data?.move ? '(' + entry.data.move + ')' : '')).join(' '));
        onTurn?.(entries);
        return entries;
      }
      const script = scripted;
      scripted = null;
      this.__scripted = true;
      turnTaken = true;
      if (script.outcome) this.outcome = script.outcome;
      return script.entries(this);
    };
  }

  /**
   * One move landing: used, hit, and how well it worked.
   *
   * @param {{move: string, foeHp: number, effectiveness?: number|null, faint?: boolean, won?: boolean}} options
   *   an `effectiveness` of null says nothing about how well it worked
   */
  function moveTurn({ move, foeHp, effectiveness = 2, faint = false, won = false }) {
    return {
      outcome: won ? 'won' : null,
      entries: (battle) => {
        const playerHp = battle.player.pokemon.hp;
        const startHp = battle.foe?.pokemon.hp ?? 1;
        const hp = (foe) => ({ player: playerHp, foe });
        const entries = [
          { kind: 'move', side: 'player', data: { move }, hp: hp(startHp) },
          { kind: 'damage', side: 'foe', data: { amount: startHp - foeHp }, hp: hp(foeHp) },
        ];
        if (effectiveness !== null) entries.push({ kind: 'effectiveness', side: 'foe', data: { effectiveness }, hp: hp(foeHp) });
        if (faint) entries.push({ kind: 'faint', side: 'foe', data: { pokemon: battle.foe?.pokemon }, hp: hp(0) });
        if (won) entries.push({ kind: 'end', data: { outcome: 'won' }, hp: hp(0) });
        return entries;
      },
    };
  }

  /** Run the game on without filming until something holds, or for so long. */
  async function preroll(until, limitMs = 20000) {
    for (let at = 0; at < limitMs; at += STEP_MS) {
      step();
      if (typeof until === 'function' && until()) return;
      if (typeof until === 'number' && at + STEP_MS >= until) return;
      // Give the art a moment to come in now and then.
      if (Math.round(at / STEP_MS) % 20 === 0) await settle(5);
    }
  }

  // ------------------------------------------------------------- the desktop

  const stage = () => /** @type {HTMLElement} */ (document.getElementById('stage'));
  /** The landscape frame every shot is placed in, in the page's own pixels. */
  const frameWidth = () => (upright ? FRAME.width : innerWidth);
  const frameHeight = () => (upright ? FRAME.height : innerHeight);
  /** A length on a 1920-wide desktop, in the page's own pixels. */
  const px = (value) => (value * frameWidth()) / 1920;
  /** The companion's window on the desktop: a quarter of the screen, bottom right. */
  const WINDOW = { width: 480, height: 270, right: 18, bottom: 48 + 18 };

  function placeStage(x, y, scale) {
    const node = stage();
    node.style.left = `${x}px`;
    node.style.top = `${y}px`;
    node.style.transform = `scale(${scale})`;
  }

  function desktop(wallpaper) {
    const root = document.createElement('div');
    root.id = 'trailer-desktop';
    Object.assign(root.style, {
      position: 'fixed', inset: '0', zIndex: '0', backgroundImage: `url("${wallpaper}")`,
      backgroundSize: 'cover', backgroundPosition: 'center',
    });
    const bar = document.createElement('div');
    Object.assign(bar.style, {
      position: 'absolute', left: '0', right: '0', bottom: '0', height: `${px(48)}px`,
      background: 'rgba(28, 32, 44, 0.82)', borderTop: '1px solid rgba(255,255,255,0.08)',
      display: 'flex', alignItems: 'center', justifyContent: 'center', gap: `${px(10)}px`,
    });
    const colours = ['#3a8ee6', '#f2c14e', '#e8603c', '#52b788', '#8e6fd8', '#4cc9f0'];
    for (const colour of colours) {
      const icon = document.createElement('i');
      Object.assign(icon.style, { width: `${px(26)}px`, height: `${px(26)}px`, borderRadius: `${px(7)}px`, background: colour, opacity: '0.92', display: 'block', margin: `0 ${px(4)}px` });
      bar.append(icon);
    }
    const tray = document.createElement('div');
    Object.assign(tray.style, {
      position: 'absolute', right: `${px(14)}px`, top: '0', bottom: '0', display: 'flex', flexDirection: 'column',
      justifyContent: 'center', alignItems: 'flex-end', color: '#eef', fontSize: `${px(12)}px`, lineHeight: '1.35',
      fontFamily: "'Segoe UI', 'Malgun Gothic', sans-serif",
    });
    tray.append(Object.assign(document.createElement('span'), { textContent: lang() === 'ko' ? '오후 3:12' : '3:12 PM' }));
    tray.append(Object.assign(document.createElement('span'), { textContent: '2026-10-27' }));
    bar.append(tray);
    root.append(bar);
    (film ?? document.body).prepend(root);
    // The page is see-through where the game is not, which is the desktop.
    document.getElementById('dragframe').style.display = 'none';
    stage().style.boxShadow = `0 ${px(6)}px ${px(24)}px rgba(0,0,0,0.35)`;
  }

  function cornerRect() {
    return {
      x: frameWidth() - px(WINDOW.right + WINDOW.width),
      y: frameHeight() - px(WINDOW.bottom + WINDOW.height),
      scale: px(WINDOW.width) / 480,
    };
  }

  const ease = (x) => (x < 0.5 ? 4 * x * x * x : 1 - (-2 * x + 2) ** 3 / 2);

  /**
   * Bring the camera in on a point of the game's picture: `amount` of the way
   * to `zoom` times the full-screen size, with the point drifting towards the
   * middle of the frame as it closes in, and never past the picture's edge.
   *
   * @param {number} amount 0 to 1
   * @param {number} zoom
   * @param {{x: number, y: number}} focus as shares of the picture
   */
  function closeUp(amount, zoom, focus) {
    const across = frameWidth();
    const down = frameHeight();
    const scale = (across / 480) * (1 + (zoom - 1) * amount);
    const width = 480 * scale;
    const height = 270 * scale;
    const x = focus.x * across + (across / 2 - focus.x * across) * amount;
    const y = focus.y * down + (down / 2 - focus.y * down) * amount;
    placeStage(
      Math.min(0, Math.max(across - width, x - focus.x * width)),
      Math.min(0, Math.max(down - height, y - focus.y * height)),
      scale,
    );
  }

  /**
   * A slow push in on a point of the picture across a whole shot, the point
   * held where it is on screen: the camera never quite stops, as it does not
   * in the trailers this one learns from, so a cut reads as the film moving on
   * rather than as one still picture swapped for another.
   *
   * @param {number} frame
   * @param {number} frames
   * @param {{x: number, y: number}} focus as shares of the picture
   * @param {number} [by] how much closer by the end
   */
  function push(frame, frames, focus, by = 0.035) {
    const scale = (frameWidth() / 480) * (1 + by * (frame / frames));
    placeStage(focus.x * frameWidth() - focus.x * 480 * scale, focus.y * frameHeight() - focus.y * 270 * scale, scale);
  }

  /**
   * Whether the game's picture is scaled smoothly. Hard pixels scaled by a
   * fraction that changes every frame crawl — a column of them doubling here
   * and there as the camera moves — which is the stutter a push in had; while
   * the camera moves the picture is sampled smoothly instead.
   *
   * @param {boolean} on
   */
  function smooth(on) {
    // The road's own layers under the canvas as well (`render/fieldlayers.mjs`).
    for (const node of document.querySelectorAll('#stage canvas, #stage .field-sky-marks')) {
      /** @type {HTMLElement} */ (node).style.imageRendering = on ? 'auto' : '';
    }
  }

  /**
   * The road's panels the berry picking clears away: the name panel, the
   * buttons along the bottom left, and the shop's beside the road's name —
   * which stays, since it is the road that is changing.
   */
  function roadChrome() {
    const hud = document.querySelector('.hud');
    if (!hud) return [];
    return [hud.children[0], hud.children[2], hud.children[3]?.querySelector('button')].filter(Boolean);
  }

  /** @param {number} amount 0 shown, 1 gone */
  function fadeChrome(amount) {
    for (const node of roadChrome()) {
      node.style.transition = 'none';
      node.style.opacity = String(1 - amount);
    }
  }

  /**
   * How far the camera has come in on the berry picking: from a moment before
   * the companion reaches the tree, so the walk eases into the close-up
   * rather than stopping dead under a camera that then starts to move.
   */
  function pickingCamera() {
    const from = montageFrame() - Math.round(PICKING_LEAD_S * FPS);
    return ease(Math.min(1, Math.max(0, (frameNumber - from) / (PICKING_IN_S * FPS))));
  }

  /**
   * The last blow: how long the move takes before it hits, in the game's
   * time, and how long the film gives that — the rest of the bar and a half
   * to the faint goes to the hit, which takes as long as it takes.
   */
  const FINAL_MOVE_MS = 520;
  const FINAL_HIT_MS = 680;
  const FINAL_WINDUP_S = 1.5 * BAR - FINAL_HIT_MS / 1000;

  /** The road the champion walks on at the end. */
  const ENDING_ROAD = 'route103';

  /** Where on screen the berry picking is, as the camera comes in on it. */
  const pickingPan = () => PICKING_FOCUS.x + (0.5 - PICKING_FOCUS.x) * pickingCamera();

  // ---------------------------------------------------------------- upright

  /*
   * The phone-shaped cut is filmed, not cropped out of the landscape one. Its
   * frame is 1080x1920, drawn on its side in the landscape window (no display
   * has room for a window that tall) and stood up by record.mjs.
   *
   * It is laid out the way a short is, not as a letterboxed trailer: the
   * picture fills the whole frame, with a big word or two over it on the beat.
   * Most shots are the game itself, eight screen pixels to a game pixel, slid
   * under the frame to wherever the shot says to look (`pan`, `tilt`). Two
   * kinds are panels drawn from the game's canvas instead: a battle cut in two,
   * the wild one on top and the companion below, so both are seen at once and
   * large; and the berry picking cut in three, a different Pokémon on a
   * different road in each, changing on beats of their own. The battle's own
   * panels and message box are left out — the words say what they would.
   */
  let upright = false;
  /** Whether the upright cut's lines are drawn over the picture. */
  let captions = true;
  const FRAME = { width: 960, height: 540 };
  const PHONE = { width: 540, height: 960 };
  /** The landscape frame to the phone's, for a picture that fills its height: eight screen pixels a game pixel. */
  const LOOK = 2;
  /** The capture screen a little further out, so a big Pokémon's wings and head stay in the picture (user, 2026-12-03); 1.78 is as far as the frame's height allows. */
  const CAPTURE_LOOK = 1.8;
  /** The most a Pokémon on the capture screen may take up, in field pixels (240x135): as wide as the phone's picture there, less a margin, and its top clear of the name. */
  const CAPTURE_FIT = { width: 64, top: 14 };
  /** Where the two sides of a battle stand, as shares of the frame's width. */
  const FOE_SIDE = 0.72;
  const PLAYER_SIDE = 0.28;
  /** Between two panels, in the page's pixels (two screen pixels each). */
  const SEAM = 2;
  /** @type {HTMLElement | null} */
  let film = null;
  /** @type {HTMLElement | null} */
  let phone = null;
  /** @type {HTMLElement | null} */
  let view = null;
  const panels = { node: /** @type {HTMLElement | null} */ (null), canvases: /** @type {HTMLCanvasElement[]} */ ([]), kind: null, since: 0 };
  const caption = { node: null, small: null, big: null, key: null, since: 0 };
  /** Where the battle's words go: over the seam, a little high, off the companion's face. */
  const BATTLE_AT = 0.43;
  /** Where the words go for whoever the companion is up against: under their feet. */
  const RIVAL_AT = 0.8;
  /** The logo's colours. */
  const LOGO = { yellow: '#ffcb05', blue: '#2a5ab0', navy: '#0e2350' };

  /**
   * The battle cut in two: where on the game's canvas each half looks, six
   * screen pixels a game pixel — the wild one above its platform, the
   * companion from its feet up.
   */
  const SPLIT = { scale: 6, crops: [{ x: 260, y: 30 }, { x: 34, y: 92 }] };
  /** The berry picking cut in three, six screen pixels a game pixel: the companion and the tree. */
  const GRID = { scale: 6, crop: { x: 83, y: 82 } };

  /**
   * The Pokémon the three panels of the berry picking go through, each its
   * own run of them — none twice — across every generation.
   */
  const gridPickers = () => [
    ...PICKERS,
    1, 7, 39, 52, 54, 79, 92, 104, 129, 143, 155, 158, 179, 183, 216, 252, 255, 280, 300, 328, 387, 390, 427, 447,
    501, 570, 607, 650, 653, 661, 700, 725, 728, 810, 816, 835, 848, 877, 909, 912, 921, 926, 957, 446, 113,
  ];

  /** The game's toast, larger: in the window, and over the phone's picture (narrower, so it wraps sooner). */
  const TOAST_RULES = [
    `#toast { font-size: 14px; padding: 6px 14px; border-radius: 12px; max-width: 380px; }`,
    // Its width is its words', up to the cap: left at half the width, it would otherwise shrink to the half left over.
    `.short-hud #toast { width: max-content; max-width: 232px; bottom: 14px; }`,
  ];

  // Added to the game's own sheet: its policy turns away a style element.
  const UPRIGHT_RULES = [
    `body.trailer-upright :is(.battle-bar, .battle-actions, .battle-message, .battle-balls, .battle-field, .league-actions) { visibility: hidden; }`,
    // The ceremony's plate is wider than a phone's share of the picture, and
    // its banner says what the words over it do.
    `body.trailer-upright .fame-plate { zoom: 0.48; }`,
    `body.trailer-upright .fame-welcome { visibility: hidden; }`,
    // The champion's room names him under his portrait; the words over the picture do, larger.
    `body.trailer-upright .league-caption { visibility: hidden; }`,
  ];

  function uprightSetup() {
    document.body.classList.add('trailer-upright');
    document.body.style.background = '#11151f';
    const sheet = [...document.styleSheets].find((entry) => entry.href?.endsWith('styles.css')) ?? document.styleSheets[0];
    for (const rule of UPRIGHT_RULES) sheet.insertRule(rule, sheet.cssRules.length);
    // The phone's frame, turned a quarter clockwise to lie across the window:
    // its top edge along the window's right.
    phone = document.createElement('div');
    Object.assign(phone.style, {
      position: 'fixed', left: '0', top: '0', width: `${PHONE.width}px`, height: `${PHONE.height}px`,
      transform: `translateX(${FRAME.width}px) rotate(90deg)`, transformOrigin: '0 0', overflow: 'hidden',
      background: '#11151f',
    });
    document.body.append(phone);
    view = document.createElement('div');
    Object.assign(view.style, { position: 'absolute', inset: '0', overflow: 'hidden', zIndex: '1' });
    // Transformed, so that what is fixed inside it — the desktop — is fixed
    // to the landscape frame rather than the window.
    film = document.createElement('div');
    Object.assign(film.style, {
      position: 'absolute', left: '0', top: '0', width: `${FRAME.width}px`, height: `${FRAME.height}px`,
      transform: `scale(${LOOK})`, transformOrigin: '0 0', overflow: 'hidden',
    });
    film.append(stage());
    view.append(film);
    phone.append(view);
    panels.node = document.createElement('div');
    Object.assign(panels.node.style, { position: 'absolute', inset: '0', zIndex: '2', background: '#f4f4f0', display: 'none', overflow: 'hidden' });
    phone.append(panels.node);
    caption.node = document.createElement('div');
    Object.assign(caption.node.style, {
      // Over the transitions too: the words stay up through a cut.
      position: 'absolute', left: '0', right: '0', zIndex: '150', display: 'flex', flexDirection: 'column', alignItems: 'center',
      color: '#fff', fontFamily: "'Segoe UI Black', 'Malgun Gothic', sans-serif", fontWeight: '900', whiteSpace: 'nowrap',
      lineHeight: '1', pointerEvents: 'none',
    });
    const outline = (width, colour) => [...Array(16)].map((_, i) => {
      const angle = (i / 16) * Math.PI * 2;
      return `${(Math.cos(angle) * width).toFixed(1)}px ${(Math.sin(angle) * width).toFixed(1)}px 0 ${colour}`;
    }).join(', ');
    // In the logo's colours: the big line in its yellow, edged in its blue;
    // the small line white on the same blue.
    caption.small = document.createElement('div');
    Object.assign(caption.small.style, { fontSize: '30px', letterSpacing: '0.02em', textShadow: outline(3.5, LOGO.blue) });
    caption.big = document.createElement('div');
    Object.assign(caption.big.style, {
      fontSize: '96px', letterSpacing: '0.01em', color: LOGO.yellow, textShadow: `${outline(7, LOGO.blue)}, 0 10px 0 ${LOGO.navy}`,
    });
    caption.node.append(caption.small, caption.big);
    phone.append(caption.node);
  }

  /**
   * Slide the frame under the phone so it looks at a point: shares of the
   * frame's width and height, kept from running past its edges.
   */
  function aim(across, down = 0.5, look = LOOK) {
    const width = PHONE.width / look;
    const height = PHONE.height / look;
    const left = Math.min(FRAME.width - width, Math.max(0, across * FRAME.width - width / 2));
    const top = Math.min(FRAME.height - height, Math.max(0, down * FRAME.height - height / 2));
    // To the screen pixel, of which there are two to the page's.
    film.style.left = `${-Math.round(left * look * 2) / 2}px`;
    film.style.top = `${-Math.round(top * look * 2) / 2}px`;
    film.style.transform = `scale(${look})`;
  }

  /**
   * A value eased from one to the next between moments of a shot, and held
   * before the first and after the last.
   *
   * @param {number} t seconds into the shot
   * @param {Array<[number, number]>} keys [seconds, value] in order
   */
  function glide(t, keys) {
    if (t <= keys[0][0]) return keys[0][1];
    for (let i = 1; i < keys.length; i++) {
      const [from, start] = keys[i - 1];
      const [to, end] = keys[i];
      if (t < to) return start + (end - start) * ease((t - from) / (to - from));
    }
    return keys[keys.length - 1][1];
  }

  /** Past the mark and back, for a word that lands. */
  const overshoot = (x) => 1 + 2.2 * (x - 1) ** 3 + 1.2 * (x - 1) ** 2;

  /**
   * Show the panels of a kind — 'split' or 'grid' — or the picture itself
   * (null). Panels coming in slide into place, a little apart.
   */
  function showPanels(kind) {
    if (panels.kind === kind) return;
    panels.kind = kind;
    panels.since = frameNumber;
    panels.node.style.display = kind ? 'block' : 'none';
    view.style.visibility = kind ? 'hidden' : 'visible';
    panels.node.replaceChildren();
    panels.canvases = [];
    if (!kind) return;
    const rows = kind === 'split' ? 2 : 3;
    const height = (PHONE.height - SEAM * (rows - 1)) / rows;
    for (let row = 0; row < rows; row++) {
      const canvas = document.createElement('canvas');
      canvas.width = PHONE.width * 2;
      canvas.height = Math.round(height * 2);
      Object.assign(canvas.style, {
        position: 'absolute', left: '0', top: `${row * (height + SEAM)}px`, width: `${PHONE.width}px`, height: `${height}px`,
        imageRendering: 'pixelated',
      });
      const context = canvas.getContext('2d');
      context.imageSmoothingEnabled = false;
      panels.node.append(canvas);
      panels.canvases.push(canvas);
    }
  }

  /** Slide each panel the rest of the way in. */
  function settlePanels() {
    const t = (frameNumber - panels.since) / FPS;
    panels.canvases.forEach((canvas, row) => {
      const local = Math.min(1, Math.max(0, (t - row * 0.07) / 0.28));
      const away = 1 - ease(local);
      // A battle's halves meet from above and below; the picking's rows from either side.
      canvas.style.transform = panels.kind === 'split'
        ? `translateY(${(row === 0 ? -1 : 1) * away * 100}%)`
        : `translateX(${(row % 2 ? 1 : -1) * away * 100}%)`;
    });
  }

  /**
   * Draw part of the game's canvas into a panel, a whole number of screen
   * pixels to a game pixel.
   */
  function fill(canvas, scale, x, y) {
    const context = canvas.getContext('2d');
    const width = canvas.width / scale;
    const height = Math.ceil(canvas.height / scale);
    context.fillStyle = '#000';
    context.fillRect(0, 0, canvas.width, canvas.height);
    // The whole picture, the road's layers under the canvas included.
    const picture = app().snapshot();
    context.drawImage(picture, x, y, width, height, 0, 0, width * scale, height * scale);
    // A panel that looks past the picture's bottom edge has its last row
    // carried on down, rather than black under it.
    const rows = picture.height - y;
    if (rows < height) context.drawImage(picture, x, picture.height - 1, width, 1, 0, rows * scale, width * scale, canvas.height - rows * scale);
  }

  /**
   * Paint the game's canvas again as it stands, without moving the game on:
   * a frame of no time, so the road takes up whoever and wherever it was just
   * given. It picks up a new sprite and sky when they have loaded — from the
   * cache, but a promise later — so it is given a moment and painted again.
   */
  async function redraw() {
    app().tick(0);
    await settle(1);
    app().tick(0);
  }

  /**
   * The phone's picture for this frame, once the game has drawn it: the
   * panels the shot asks for, drawn from the game's canvas.
   */
  async function compose(shot, frame) {
    const kind = shot.panels?.call(shot, frame) ?? null;
    showPanels(kind);
    if (!kind) return;
    settlePanels();
    if (kind === 'split') {
      const crops = shot.crops ?? SPLIT.crops;
      panels.canvases.forEach((canvas, row) => fill(canvas, SPLIT.scale, crops[row].x, crops[row].y));
      return;
    }
    // The picking: the game drawn again for each row, with that row's
    // Pokémon on that row's road, the game itself not moved on.
    const keep = { speciesId: session().active.speciesId, area: session().area, hour: clock.hour };
    for (const [row, canvas] of panels.canvases.entries()) {
      const { picker, road } = gridCell(shot, frame, row);
      session().active.speciesId = picker;
      session().active.forme = null;
      if (road.area) session().area = road.area;
      clock.hour = road.hour;
      await redraw();
      fill(canvas, GRID.scale, GRID.crop.x, GRID.crop.y);
    }
    session().active.speciesId = keep.speciesId;
    session().area = keep.area;
    clock.hour = keep.hour;
  }

  /**
   * Who is on which road in a row of the picking: each row changes every
   * three eighth notes, as the bob goes, the next row an eighth after it, so
   * the change runs down the rows.
   */
  function gridCell(shot, frame, row) {
    const eighth = Math.floor(frame / FPS / (BEAT / 2) + 1e-6);
    const turn = Math.max(0, Math.floor((eighth - row) / 3));
    const index = turn * 3 + row;
    const pickers = gridPickers();
    return { picker: pickers[index % pickers.length], road: shot.areas[(index * 5) % shot.areas.length] };
  }

  /**
   * The words over the picture: a small line and a big one, which comes in
   * large and lands. Where on the phone they sit follows the layout — over
   * the top of the picture, or across the seam between two panels.
   *
   * @param {{key: string, small?: string, big: string, at?: number, under?: boolean}|null} line
   *   `under` puts the small line below the big one
   */
  function drawCaption(line) {
    if (!caption.node) return;
    if (!line) {
      caption.node.style.opacity = '0';
      caption.key = null;
      return;
    }
    if (line.key !== caption.key) {
      caption.key = line.key;
      caption.since = frameNumber;
    }
    caption.small.textContent = line.small ?? '';
    caption.small.style.display = line.small ? 'block' : 'none';
    caption.node.style.flexDirection = line.under ? 'column-reverse' : 'column';
    caption.small.style.margin = line.under ? '10px 0 0' : '0 0 8px';
    caption.big.textContent = line.big;
    // As large as fits across, with a margin either side.
    let size = 96;
    caption.big.style.fontSize = `${size}px`;
    while (caption.big.offsetWidth > PHONE.width - 36 && size > 30) caption.big.style.fontSize = `${(size -= 4)}px`;
    const middle = (line.at ?? 0.2) * PHONE.height;
    caption.node.style.top = `${middle - caption.node.offsetHeight / 2}px`;
    const t = (frameNumber - caption.since) / FPS;
    const land = Math.min(1, t / 0.22);
    caption.node.style.opacity = String(Math.min(1, t / 0.06));
    caption.big.style.transform = `scale(${1.5 - 0.5 * overshoot(land)}) rotate(${-3 * (1 - land) - 1}deg)`;
    caption.small.style.transform = `translateY(${(1 - ease(Math.min(1, t / 0.18))) * 14}px)`;
  }

  /** The lines, by language. */
  const SAY = {
    en: {
      desktop: ['A POKÉMON ADVENTURE', 'ON YOUR DESKTOP'],
      walk: ['IT WALKS ON ITS OWN', 'WITH YOU'],
      pokemon: ['POKÉMON TO MEET', ''],
      battle: ['WITH YOUR POKÉMON', 'BATTLE!'],
      rival: ['BATTLE AGAINST', ''],
      fame: ['YOU BECOME THE', 'CHAMPION!'],
      onward: ['AND THE JOURNEY', 'GOES ON'],
    },
    ko: {
      desktop: ['바탕화면에서 펼쳐지는', '포켓몬 모험'],
      walk: ['알아서 걷고 탐험하는', '나의 파트너'],
      pokemon: ['만날 수 있는 포켓몬', ''],
      battle: ['내 포켓몬과 함께', '배틀!'],
      rival: ['대결 상대', ''],
      fame: ['드디어', '챔피언!'],
      onward: ['모험은', '계속된다'],
    },
  };

  /** A line of {@link SAY}, as {@link drawCaption} takes it. */
  function say(key, options = {}) {
    const [small, big] = (SAY[lang()] ?? SAY.en)[key];
    return { key, small, big, ...options };
  }

  /** The number of Pokémon, counting up to 1,025 across the picking's first bar and a half. */
  function pokedexCount(frame) {
    const share = Math.min(1, frame / FPS / (1.5 * BAR));
    const count = Math.round(1 + 1024 * (1 - (1 - share) ** 3));
    return lang() === 'ko' ? `${count.toLocaleString('en-US')}종` : count.toLocaleString('en-US');
  }

  // ------------------------------------------------------------ transitions

  /*
   * How one shot gives way to the next, named by the shot coming in (into).
   * Every cut falls on a bar line and the transition is centred on it: out
   * frames at the end of the shot going out, in frames at the start of the next.
   *
   * - shutter: the game's own way into a battle — the dark closing from top
   *   and bottom and opening again — for the way from the gyms to the League.
   * - white: through a flash of white.
   * - fade: the last frame of the shot going out, laid over the next and
   *   faded off it; record.mjs hands that frame back (freeze).
   */
  const curtain = { top: null, bottom: null, white: null, frozen: null };

  function curtains() {
    if (curtain.top) return curtain;
    const layer = (style) => {
      const node = document.createElement('div');
      Object.assign(node.style, { position: 'fixed', left: '0', right: '0', zIndex: '100', pointerEvents: 'none', ...style });
      // Over the whole phone, panels and all.
      (phone ?? document.body).append(node);
      return node;
    };
    curtain.top = layer({ top: '0', height: '0', background: '#05070c' });
    curtain.bottom = layer({ bottom: '0', height: '0', background: '#05070c' });
    curtain.white = layer({ top: '0', bottom: '0', background: '#ffffff', opacity: '0' });
    // The whole window, as record.mjs photographed it.
    curtain.frozen = document.createElement('img');
    Object.assign(curtain.frozen.style, { position: 'fixed', inset: '0', width: '100%', height: '100%', zIndex: '99', opacity: '0', pointerEvents: 'none' });
    document.body.append(curtain.frozen);
    return curtain;
  }

  /**
   * Draw this frame's share of the transition either side of a cut.
   *
   * @param {number} index the shot being filmed
   * @param {number} frame its frame
   */
  function drawTransition(index, frame) {
    const layers = curtains();
    const mine = SHOTS[index].into;
    const next = SHOTS[index + 1]?.into;
    let kind = null;
    let amount = 0;
    if (mine && mine.kind !== 'fade' && frame < (mine.in ?? 0)) {
      kind = mine.kind;
      amount = 1 - (frame + 1) / (mine.in + 1);
    }
    const left = counts[index] - frame;
    if (next && next.kind !== 'fade' && left <= (next.out ?? 0)) {
      kind = next.kind;
      amount = (next.out - left + 1) / next.out;
    }
    const shut = Math.max(kind === 'shutter' ? ease(amount) : 0, manualShut);
    layers.top.style.height = (shut * 50.5) + '%';
    layers.bottom.style.height = (shut * 50.5) + '%';
    // A cut inside a shot — a fight picked up again at its last turn — is
    // through a short flash of white as well.
    const flash = flashLeft > 0 ? flashLeft-- / FLASH_FRAMES : 0;
    layers.white.style.opacity = String(Math.max(kind === 'white' ? amount : 0, flash));
    layers.frozen.style.opacity = mine?.kind === 'fade' && frame < mine.frames ? String(1 - (frame + 1) / mine.frames) : '0';
  }


  // ------------------------------------------------------------------ shots

  /** The Pokémon that pick the berries, swapped in on the bob — one every three eighth notes. */
  const PICKERS = [4, 25, 10103, 152, 175, 258, 10174, 393, 448, 10238, 495, 658, 10162, 722, 778, 10253, 813, 887, 906, 10100, 133, 1000];
  /** And the roads behind them, changing with them: one road for each. */
  const ROADS = [
    ['route101', 12], ['petalburg-woods', 15], ['route119', 11], ['fiery-path', 13], ['route111', 15], ['meteor-falls', 12],
    ['route113', 16], ['kanto-route-24', 19], ['safari-zone', 11], ['viridian-forest', 14], ['shoal-cave', 12], ['route120', 22],
    ['mt-moon', 12], ['kanto-route-1', 7], ['route104', 18], ['seafoam-islands', 12], ['route123', 13], ['route110', 16],
    ['granite-cave', 12], ['kanto-route-25', 19], ['rock-tunnel', 12], ['route117', 8],
  ];

  /**
   * The fights: who is sent out against what, and where — and for the last,
   * the move it lands.
   */
  const FIGHTS = [
    { player: 448, foe: 10102, backdrop: 'cave' },
    { player: 658, foe: 10230, backdrop: 'water' },
    { player: 778, foe: 887, backdrop: 'long-grass' },
    { player: 908, foe: 195, backdrop: 'pond' },
    { player: 94, foe: 10163, backdrop: 'building' },
    { player: 248, foe: 823, backdrop: 'rock' },
    { player: 25, foe: 130, move: 'thunderbolt', backdrop: 'sky', effectiveness: 4, foeHp: 0.08 },
  ];

  /**
   * How long into a wild fight, after the way in, a send-out shot opens: just
   * before the companion's ball goes up, so that it lands — and the Pokémon
   * comes out — on the second beat of the shot's bar.
   */
  const SEND_OUT_AT = 1000 + 16 - (2 * BEAT * 1000 - 520);

  const LEADERS = [
    { id: 'normal-whitney', foe: 241 },
    { id: 'water-nessa', foe: 834 },
    { id: 'electric-iono', foe: 939 },
  ];

  /** The camera on the berry picking: the companion and the tree, a little closer. */
  const PICKING_ZOOM = 1.5;
  /** The close-up starts this long before the tree is reached, and takes this long. */
  const PICKING_LEAD_S = 0.35;
  const PICKING_IN_S = 1.2;
  const PICKING_FOCUS = { x: (Math.round(240 * 0.32) + 10) / 240, y: 0.58 };

  /** Where the camera pushes in on a send-out, and on a leader. */
  const SENT_OUT = { x: 0.32, y: 0.62 };
  const LEADER = { x: 0.72, y: 0.48 };

  let wallpaperUrl = '';
  let berryStarted = false;
  /**
   * How long the companion walks to an event that has just been spawned: it
   * spawns beyond the right edge and is met short of it (see `fieldevents`).
   */
  const BERRY_WALK_S = (240 - Math.round(240 * 0.32) + 24 - 20) / 34;
  const montageFrame = () => counts.slice(0, SHOTS.findIndex((shot) => shot.name === 'montage')).reduce((a, b) => a + b, 0);

  /**
   * One of the fights. Most are a send-out — the wild one standing there, the
   * companion's ball thrown and the companion out — and nobody moves after
   * it; `attack` opens on a move landing instead. `entry` keeps the game's
   * own way into the fight at the start of the shot.
   */
  async function fight(index, { attack = false, entry = false } = {}) {
    const spec = FIGHTS[index];
    const { battleScene } = await load('./scenes/battle.mjs');
    closeAll();
    await travelWith(spec.player, 60);
    await pokemonArt([spec.player, spec.foe], true);
    await preload([`battle/${spec.backdrop}.png`, 'items/poke-ball.png']);
    const enemy = await foe(spec.foe, 55);
    turnTaken = false;
    scripted = attack
      ? moveTurn({ move: spec.move, foeHp: Math.round(enemy.hp * spec.foeHp), effectiveness: spec.effectiveness })
      : { entries: () => [] };
    // Under a clear sky, whatever the road the montage ended on was having.
    app().push(battleScene({ session: session(), foes: [enemy], backdrop: spec.backdrop, weather: null, onFinish: () => {} }));
    if (attack) await preroll(() => turnTaken);
    else if (!entry) await preroll(780 + SEND_OUT_AT);
  }

  async function leader(index) {
    const spec = LEADERS[index];
    const { gameData } = await load('./core/data.mjs');
    const { battleScene } = await load('./scenes/battle.mjs');
    const record = gameData().leaders.find((entry) => entry.id === spec.id);
    closeAll();
    await travelWith(6, 50);
    await pokemonArt([6, spec.foe], true);
    await preload([`trainers/portraits/${record.portrait}.png`, 'battle/leader.png']);
    const enemy = await foe(spec.foe, 48);
    // The shot is the leader's entrance: nobody moves after the send-outs.
    scripted = { entries: () => [] };
    app().push(battleScene({ session: session(), foes: [enemy], trainer: record, leader: true, backdrop: 'leader', weather: null, onFinish: () => {} }));
    // From the moment the way in has opened on the leader, to just before the
    // line that sends the companion out.
    await preroll(780);
    return (record.name[lang()] ?? record.name.en).toUpperCase();
  }

  async function hoennLeague() {
    const { gameData } = await load('./core/data.mjs');
    return gameData().leagues.find((entry) => entry.region === 'hoenn');
  }

  const TRAILER = [
    {
      name: 'desktop',
      bars: 2,
      says: () => say('desktop'),
      async begin() {
        desktop(wallpaperUrl);
        const corner = cornerRect();
        placeStage(corner.x, corner.y, corner.scale);
      },
      // The corner the companion's window is in, and the taskbar under it.
      // Upright, it looks where the zoom's first frame does (the companion in
      // its window), so the camera does not jump as the zoom begins.
      pan: () => (upright ? (cornerRect().x + PICKING_FOCUS.x * 480 * cornerRect().scale) / frameWidth() : 1),
      tilt: () => (upright ? (cornerRect().y + PICKING_FOCUS.y * 270 * cornerRect().scale) / frameHeight() : 1),
    },
    {
      name: 'zoom',
      bars: 1,
      says: () => say('desktop'),
      before(frame, frames) {
        const corner = cornerRect();
        const progress = ease(Math.min(1, frame / (frames - 1)));
        const scale = corner.scale + (frameWidth() / 480 - corner.scale) * progress;
        placeStage(corner.x * (1 - progress), corner.y * (1 - progress), scale);
        stage().style.borderRadius = `${px(6) * (1 - progress)}px`;
        // Upright, the window is too narrow for the panels: they go as the
        // camera comes in, as they do on the berry picking.
        if (upright) fadeChrome(progress);
        this.companion = (corner.x * (1 - progress) + PICKING_FOCUS.x * 480 * scale) / frameWidth();
        this.companionY = (corner.y * (1 - progress) + PICKING_FOCUS.y * 270 * scale) / frameHeight();
      },
      // On the companion all the way in.
      pan() {
        return this.companion;
      },
      tilt() {
        return this.companionY;
      },
      end() {
        document.getElementById('trailer-desktop')?.remove();
        stage().style.boxShadow = 'none';
      },
    },
    {
      name: 'walk',
      bars: 3,
      says: () => say('walk'),
      before() {
        if (upright) fadeChrome(1);
        const closing = pickingCamera();
        if (closing <= 0) return;
        smooth(true);
        closeUp(closing, PICKING_ZOOM, PICKING_FOCUS);
        if (!upright) fadeChrome(closing);
      },
      pan: pickingPan,
      tilt: () => PICKING_FOCUS.y + (0.5 - PICKING_FOCUS.y) * pickingCamera(),
    },
    {
      name: 'montage',
      bars: 8,
      // Upright, three panels with a Pokémon on a road each, and the count of them over the first seam.
      panels: () => 'grid',
      says: (frame) => ({ ...say('pokemon'), big: pokedexCount(frame), at: 1 / 3, under: true }),
      async begin() {
        const { gameData } = await load('./core/data.mjs');
        await pokemonArt(upright ? gridPickers() : PICKERS);
        const areas = gameData().areas;
        await preload(ROADS.flatMap(([id, hour]) => [`areas/${id}/${timeKey(hour)}.png`]));
        this.areas = ROADS.map(([id, hour]) => ({ area: areas.find((entry) => entry.id === id), hour }));
        // The bob is 460 ms a hop; three eighth notes are 424.5 ms, so the
        // whole road runs that much faster while the picking goes on.
        clock.speed = 460 / ((BEAT / 2) * 3 * 1000);
      },
      async before(frame) {
        const t = frame / FPS;
        const eighth = Math.floor(t / (BEAT / 2) + 1e-6);
        const picker = PICKERS[Math.floor(eighth / 3) % PICKERS.length];
        const road = this.areas[Math.floor(eighth / 3) % this.areas.length];
        if (session().active.speciesId !== picker) {
          session().active.speciesId = picker;
          session().active.forme = null;
        }
        if (road.area && session().area !== road.area) session().area = road.area;
        clock.hour = road.hour;
        // In on the picking and held there, the panels going as the camera
        // comes in: the name changes faster than it could be read.
        const closing = pickingCamera();
        closeUp(closing, PICKING_ZOOM, PICKING_FOCUS);
        fadeChrome(upright ? 1 : closing);
      },
      end() {
        clock.speed = 1;
        clock.hour = 12;
        // The berry tree put the road's own timer back; nothing else is to turn up.
        session().eventTimer = 1e9;
        for (const node of roadChrome()) {
          node.style.opacity = '';
          node.style.transition = '';
        }
      },
    },
    // Opened on the game's own way into a fight from the berry tree, with the
    // wild one's cry as it starts; the camera comes back out while the screen
    // is shut.
    {
      name: 'fight-1',
      bars: 3,
      listen: true,
      begin: () => fight(0, { entry: true }),
      // The berry tree while the screen flashes, then the fight cut in two.
      panels: (frame) => (frame / FPS < 0.45 ? null : 'split'),
      tilt: () => PICKING_FOCUS.y,
      says: (frame) => (frame / FPS < 0.45 ? null : say('battle', { at: BATTLE_AT, under: true })),
      before(frame, frames) {
        // Still in close on the berry tree while the screen flashes, and back
        // out to the whole picture while it is shut.
        const shut = Math.round(0.39 * FPS);
        if (frame < shut) closeUp(1, PICKING_ZOOM, PICKING_FOCUS);
        else push(frame - shut, frames - shut, SENT_OUT, 0.03);
      },
      pan: () => 0.5,
    },
    // A bar each: the ball thrown, the Pokémon out on the second beat, and on
    // into the next fight on the bar line — a send-out a bar, as the music
    // goes — and a move only in the last.
    ...[1, 2, 3, 4, 5].map((index) => ({
      name: 'fight-' + (index + 1),
      bars: 1,
      into: { kind: 'fade', frames: 6 },
      begin: () => fight(index),
      panels: () => 'split',
      says: () => say('battle', { at: BATTLE_AT, under: true }),
      before: (frame, frames) => push(frame, frames, SENT_OUT, 0.03),
    })),
    {
      name: 'fight-7',
      bars: 2,
      into: { kind: 'fade', frames: 8 },
      begin: () => fight(6, { attack: true }),
      panels: () => 'split',
      says: () => say('battle', { at: BATTLE_AT, under: true }),
      before: (frame, frames) => push(frame, frames, { x: 0.55, y: 0.45 }, 0.035),
    },
    // The leader standing there, stepping off and throwing out their first
    // Pokémon — and cut before the companion's ball goes up. Out of the fights
    // through white, and each leader dissolving into the next. Without the
    // cry the Pokémon gives as its ball opens: it comes a moment before each
    // cut and rings on into the next leader.
    {
      name: 'leader-1',
      bars: 1.5,
      quiet: true,
      into: { kind: 'white', out: 6, in: 10 },
      async begin() {
        this.leader = await leader(0);
      },
      says() {
        return { ...say('rival', { at: RIVAL_AT }), key: this.name, big: this.leader };
      },
      tilt: () => 0.42,
      before: (frame, frames) => push(frame, frames, LEADER, 0.04),
      pan: () => FOE_SIDE,
    },
    ...[1, 2].map((index) => ({
      name: `leader-${index + 1}`,
      bars: 1.5,
      quiet: true,
      into: { kind: 'fade', frames: 12 },
      async begin() {
        this.leader = await leader(index);
      },
      before: (frame, frames) => push(frame, frames, LEADER, 0.04),
      pan: () => FOE_SIDE,
      tilt: () => 0.42,
      says() {
        return { ...say('rival', { at: RIVAL_AT }), key: this.name, big: this.leader };
      },
    })),
    // The League's door and the champion's room in one take: the challenge
    // is taken, the game's own way into the fight plays, and Steven is
    // standing there when it opens.
    {
      name: 'league',
      bars: 3,
      into: { kind: 'shutter', out: 12, in: 14 },
      says() {
        return { ...say('rival', { at: RIVAL_AT }), key: 'champion', big: this.champion };
      },
      // Steven in his room, and over to his side once the fight has begun.
      pan: () => (document.querySelector('.battle-screen') ? FOE_SIDE : 0.5),
      async begin() {
        const { leagueScene } = await load('./scenes/league.mjs');
        const league = await hoennLeague();
        closeAll();
        await travelWith(6, 80);
        session().badges = ['rock', 'fighting', 'electric', 'fire', 'normal', 'flying', 'psychic', 'water'];
        session().leagueRun = { region: 'hoenn', alternate: null, round: 4 };
        // The League's fight takes its sky from the road, as in the game.
        session().area = (await load('./core/data.mjs')).gameData().areas.find((entry) => entry.id === 'route101');
        // Steven opens with the Metagross the last blow lands on, so the two
        // shots are one fight rather than two Pokémon.
        league.champion.party = [376];
        this.champion = (league.champion.name[lang()] ?? league.champion.name.en).toUpperCase();
        await pokemonArt([6, 376], true);
        await preload(['trainers/portraits/steven.png', 'rooms/champion.png', 'battle/champion.png']);
        app().push(leagueScene({ session: session(), onLeave: () => {}, onCrowned: () => {} }));
        await preroll(400);
      },
      before(frame, frames) {
        // So that the champion's Metagross is all the way out of its ball by
        // the cut, and the companion's has not yet been thrown — the cut the
        // leaders' shots make too.
        if (frame === Math.round((0.38 + 2 * BEAT) * FPS)) document.querySelector('.league-actions button.primary')?.click();
        push(frame, frames, { x: 0.6, y: 0.45 }, 0.04);
      },
    },
    {
      name: 'final-blow',
      bars: 3,
      into: { kind: 'fade', frames: 8 },
      before(frame, frames) {
        push(frame, frames, { x: 0.5, y: 0.5 }, 0.04);
        // The move wound up slowly, and the blow and the faint straight after:
        // the faint on the downbeat a bar and a half in, as the music has it.
        clock.speed = frame / FPS < FINAL_WINDUP_S ? FINAL_MOVE_MS / (FINAL_WINDUP_S * 1000) : 1;
      },
      end() {
        clock.speed = 1;
      },
      // The Metagross above and the companion's Charizard below.
      panels: () => 'split',

      async begin() {
        const { battleScene } = await load('./scenes/battle.mjs');
        const league = await hoennLeague();
        closeAll();
        await travelWith(6, 80);
        await pokemonArt([6, 376], true);
        const metagross = await foe(376, 80, 0.22);
        turnTaken = false;
        // Straight from the hit to the faint, without a word on how well it worked.
        scripted = moveTurn({ move: 'flare-blitz', foeHp: 0, effectiveness: null, faint: true, won: true });
        app().push(battleScene({ session: session(), foes: [metagross], trainer: league.champion, backdrop: 'champion', weather: null, onFinish: () => {} }));
        await preroll(() => turnTaken);
      },
    },
    {
      name: 'hall-of-fame',
      seconds: 5.4,
      says: () => say('fame', { at: 0.1 }),
      // Down far enough for the plate the champion is entered on.
      tilt: () => 0.85,
      // Out of the fight into white, which the ceremony opens out of itself.
      into: { kind: 'white', out: 14, in: 0 },
      async begin() {
        const { hallOfFameScene } = await load('./scenes/halloffame.mjs');
        const league = await hoennLeague();
        closeAll();
        session().champion = true;
        smooth(false);
        placeStage(0, 0, frameWidth() / 480);
        await pokemonArt([6], true);
        app().push(hallOfFameScene({ pokemon: session().active, league, onFinish: () => {} }));
      },
    },
    // The champion back on the road it started out on, in the afternoon,
    // closer and closing in: framed between the panels along the top and the
    // buttons along the bottom, so the road and the Pokémon are all there is.
    {
      name: 'champion-walk',
      seconds: 3,
      says: () => say('onward'),
      into: { kind: 'shutter', out: 12, in: 14 },
      // On the champion: the frame below is centred a little to its right.
      pan: () => 0.5 + ((PICKING_FOCUS.x * 480 - 190) * 1.55) / 480,
      async begin() {
        const { gameData } = await load('./core/data.mjs');
        closeAll();
        await travelWith(6, 80);
        session().champion = true;
        session().badges = ['rock', 'fighting', 'electric', 'fire', 'normal', 'flying', 'psychic', 'water'];
        // On an open road: Route 101's tall grass hides the champion's feet.
        session().area = gameData().areas.find((entry) => entry.id === ENDING_ROAD);
        // And nothing turning up on it: the road's events came back on their
        // own timer once the berry tree had been picked.
        session().eventTimer = 1e9;
        clock.hour = 16;
        smooth(true);
        await pokemonArt([6]);
        await preload([`areas/${ENDING_ROAD}/${timeKey(16)}.png`]);
        // Long enough for the berry tree the montage stopped at to be picked
        // and left behind.
        await preroll(3600);
        app().dismissToast();
      },
      before(frame, frames) {
        app().dismissToast();
        if (upright) fadeChrome(1);
        // Held on a point of the picture rather than eased towards one: the
        // frame is chosen to leave the panels out from the first frame.
        const zoom = 1.55 + 0.05 * (frame / frames);
        const centre = { x: 190, y: upright ? 122 : 158 };
        const scale = (frameWidth() / 480) * zoom;
        placeStage(-(centre.x - 240 / zoom) * scale, -(centre.y - 135 / zoom) * scale, scale);
      },
    },
    {
      name: 'logo',
      // In over a second and a half, and then held for three.
      seconds: 4.5,
      into: { kind: 'fade', frames: 20 },
      async begin() {
        closeAll();
        clock.hour = 12;
        smooth(false);
        placeStage(0, 0, frameWidth() / 480);
        // Upright, the card covers the phone's whole frame, the line above
        // the picture with it, and the title takes two lines; its sizes are
        // for a 1080-wide frame, as the landscape card's are for a 1920-wide one.
        const size = upright ? (value) => (value * PHONE.width) / 1080 : px;
        const card = document.createElement('div');
        card.id = 'trailer-logo';
        Object.assign(card.style, {
          position: upright ? 'absolute' : 'fixed', inset: '0', zIndex: upright ? '60' : '10', background: '#11151f', display: 'flex', flexDirection: 'column',
          alignItems: 'center', justifyContent: 'center', gap: `${size(28)}px`, color: '#fff',
          fontFamily: "'Malgun Gothic', 'Apple SD Gothic Neo', sans-serif", textAlign: 'center',
        });
        const icon = document.createElement('img');
        icon.src = window.__trailerIcon;
        Object.assign(icon.style, { width: `${size(upright ? 300 : 220)}px`, height: `${size(upright ? 300 : 220)}px`, imageRendering: 'pixelated' });
        const title = document.createElement('div');
        title.textContent = upright ? 'POKÉMON\nDESKTOP COMPANION' : 'POKÉMON DESKTOP COMPANION';
        Object.assign(title.style, {
          fontSize: `${size(upright ? 72 : 76)}px`, fontWeight: '800', letterSpacing: '0.04em', whiteSpace: 'pre-line', lineHeight: '1.15',
          textShadow: `0 ${size(8)}px 0 #384a63, 0 0 ${size(40)}px rgba(0,0,0,0.6)`,
        });
        const line = document.createElement('div');
        line.textContent = lang() === 'ko' ? '비영리 팬 게임 · Windows / macOS / Linux' : 'A non-commercial fan game · Windows / macOS / Linux';
        Object.assign(line.style, { fontSize: `${size(upright ? 30 : 28)}px`, color: '#a9b3c7' });
        card.append(icon, title, line);
        (phone ?? document.body).append(card);
        this.card = card;
        this.parts = [icon, title, line];
      },
      before(frame) {
        const t = frame / FPS;
        this.parts.forEach((part, index) => {
          const local = Math.min(1, Math.max(0, (t - index * 0.3) / 0.85));
          part.style.opacity = String(local);
          part.style.transform = `translateY(${px((1 - ease(local)) * 24)}px)`;
        });
      },
    },
  ];

  // ---------------------------------------------------------------- shorts

  /*
   * A short for the feed: the companion walking, a wild Pokémon met, the fight
   * won, and the walk again. One take of the game playing itself — the road's
   * own event, the engine's own turns — framed as the upright trailer frames
   * them: the road close on the companion, the fight cut in two, a line over
   * each. Unlike the trailer's fights this one is followed, so the game's own
   * nameplates, health bars and message box are kept, lifted out of the
   * battle screen and laid over the two halves. How it goes follows from the
   * seed, so a take can be looked for ('--seed', with '--dry' to read the
   * turns without filming).
   */
  /** How long the walk goes on after the fight. */
  const ENCOUNTER_AFTER_S = 4;
  /** How long into the game's way into a fight the screen is wholly dark (see `ENTRY_OPEN` in the battle scene). */
  const ENCOUNTER_SHUT_S = 0.48;
  /**
   * Where each half of this fight looks: the foe raised in its half so its
   * feet stand clear above its nameplate (user, 2026-11-21: the plate hid a
   * foe's lower body), with room above still for a tall one or a leader; the
   * companion higher in its own half, its nameplate over the message box.
   */
  const ENCOUNTER_CROPS = [{ x: 260, y: 32 }, { x: 34, y: 100 }];
  /** How much larger than in the game's window its battle panels are drawn on the phone. */
  const HUD_ZOOM = 2.2;
  /**
   * Where the companion's nameplate goes on the phone when there is a line
   * across the seam: under it. Without one it sits above the message box
   * (see `seatPlayerPlate`).
   */
  const playerPlateTop = () => (captions ? 505 : 364);
  const encounter = { seed: 1, met: false, from: -1, to: -1, hud: /** @type {HTMLElement | null} */ (null), lifted: false };

  /**
   * The battle's own panels over the two halves: the wild one's nameplate at
   * the top of its half, the companion's under the seam, the message box
   * along the bottom. They are the battle scene's nodes, moved rather than
   * copied, so the scene goes on writing to them.
   */
  function liftBattleHud() {
    // Landscape, the battle screen is seen as the game draws it.
    if (!upright) return;
    if (!encounter.hud) {
      const hud = document.createElement('div');
      hud.className = 'short-hud';
      const look = getComputedStyle(stage());
      Object.assign(hud.style, {
        position: 'absolute', left: '0', top: '0', width: `${PHONE.width / HUD_ZOOM}px`, height: `${PHONE.height / HUD_ZOOM}px`,
        zoom: String(HUD_ZOOM), zIndex: '3', pointerEvents: 'none', display: 'none',
        fontFamily: look.fontFamily, fontSize: look.fontSize, color: look.color, lineHeight: look.lineHeight,
      });
      phone.append(hud);
      encounter.hud = hud;
      // The upright cut hides these wherever they are; here they are wanted.
      const sheet = [...document.styleSheets].find((entry) => entry.href?.endsWith('styles.css')) ?? document.styleSheets[0];
      sheet.insertRule('body.trailer-upright .short-hud :is(.battle-bar, .battle-message) { visibility: visible; }', sheet.cssRules.length);
    }
    const screen = document.querySelector('.battle-screen');
    if (!screen || encounter.lifted) return;
    // A toast lifted over the road goes home first, or the panels put in its place would take it with them.
    restoreToast();
    const player = /** @type {HTMLElement | null} */ (screen.querySelector('.battle-bar.player'));
    const parts = [screen.querySelector('.battle-bar.foe'), player, screen.querySelector('.battle-message')].filter(Boolean);
    if (player && captions) {
      player.style.bottom = 'auto';
      player.style.top = `${playerPlateTop() / HUD_ZOOM}px`;
    }
    encounter.hud.replaceChildren(...parts);
    encounter.lifted = true;
    seatPlayerPlate();
  }

  /**
   * With no line across the seam, the companion's nameplate sits where the
   * game has it: on the right, just above the message box — and above it
   * still when a long line makes the box two lines tall. Asked every frame.
   */
  function seatPlayerPlate() {
    if (captions || !encounter.hud) return;
    const player = /** @type {HTMLElement | null} */ (encounter.hud.querySelector('.battle-bar.player'));
    const message = /** @type {HTMLElement | null} */ (encounter.hud.querySelector('.battle-message'));
    const foe = /** @type {HTMLElement | null} */ (encounter.hud.querySelector('.battle-bar.foe'));
    // The foe's along the bottom of its own half, under its feet.
    if (foe) foe.style.top = `${PHONE.height / 2 / HUD_ZOOM - 4 - foe.offsetHeight}px`;
    if (!player || !message) return;
    player.style.top = 'auto';
    player.style.bottom = `${8 + message.offsetHeight + 4}px`;
  }

  /**
   * An evolution opens over the fight it follows. Its one panel is the line
   * along the bottom, which is wider than the phone: lifted in the same way,
   * in place of the fight's.
   */
  function liftEvolutionLine() {
    if (!upright) return;
    const line = document.querySelector('.evolution-screen .battle-message');
    if (!line || !encounter.hud) return;
    if (line.parentElement !== encounter.hud) {
      restoreToast();
      encounter.hud.replaceChildren(line);
      encounter.lifted = false;
    }
    encounter.hud.style.display = 'block';
    encounter.hud.style.opacity = '1';
  }

  /** Where the game's toast lives, while it is lifted out for the phone. */
  const toastHome = { parent: /** @type {Node | null} */ (null), next: /** @type {Node | null} */ (null) };

  /** The game's toast over the phone's picture, upright: it is wider than the road's close-up. */
  function liftToast() {
    if (!upright) return;
    const toast = document.getElementById('toast');
    if (!toast) return;
    if (!encounter.hud) liftBattleHud();
    if (!encounter.hud) return;
    if (toast.parentElement !== encounter.hud) {
      toastHome.parent = toast.parentNode;
      toastHome.next = toast.nextSibling;
      encounter.hud.replaceChildren(toast);
      encounter.lifted = false;
    }
    encounter.hud.style.display = 'block';
    encounter.hud.style.opacity = '1';
  }

  /** The toast back where the game keeps it. */
  function restoreToast() {
    const toast = document.getElementById('toast');
    if (!toast || !toastHome.parent || toast.parentNode === toastHome.parent) return;
    toastHome.parent.insertBefore(toast, toastHome.next);
    toastHome.parent = null;
  }

  /** The panels gone with the fight they belonged to. */
  function dropBattleHud() {
    restoreToast();
    if (!encounter.hud) return;
    encounter.hud.replaceChildren();
    encounter.hud.style.display = 'none';
    encounter.lifted = false;
  }

  const ENCOUNTER = [
    {
      name: 'encounter',
      // The most it may run: it ends itself, a while after the fight does.
      seconds: 90,
      open: true,
      async begin() {
        closeAll();
        session().rng.seed = encounter.seed >>> 0;
        clock.hour = 12;
        document.getElementById('dragframe').style.display = 'none';
        stage().style.boxShadow = 'none';
        stage().style.borderRadius = '0';
        smooth(false);
        placeStage(0, 0, frameWidth() / 480);
        await preload(['items/poke-ball.png']);
        // The road walks once its picture has come in, which takes real time
        // rather than the film's: given a moment, and walked a little way on.
        await settle(800);
        await preroll(3000);
        app().dismissToast();
        // The road's music is already playing when the take opens.
        audioLog.push({ t: 0, method: 'playMusic', args: [session().area?.music ?? null] });
        turnLog = true;
        // The wild one steps out beyond the right edge: about five seconds' walk away.
        forceEvent('wild');
      },
      async before(frame) {
        app().dismissToast();
        fadeChrome(1);
        // Whoever the road rolled, in its fighting art before the fight opens.
        if (!encounter.met && session().lastWildSpecies) {
          encounter.met = true;
          console.log('met ' + session().lastWildSpecies + ' on frame ' + frame);
          await pokemonArt([session().active.speciesId, session().lastWildSpecies], true);
        }
      },
      // The road while the screen flashes, the fight cut in two once it has
      // shut, and the road again on the very frame the fight hands back: this
      // is asked once the game has drawn the frame, so it goes by what is on
      // screen now.
      panels(frame) {
        const fighting = Boolean(document.querySelector('.battle-screen'));
        if (fighting && encounter.from < 0) {
          encounter.from = frame;
          console.log('fight from frame ' + frame);
        }
        if (!fighting && encounter.from >= 0 && encounter.to < 0) {
          encounter.to = frame;
          console.log('fight to frame ' + frame);
        }
        // What the fight's end has to say is said in the game's own toasts,
        // which nothing in this take leaves room for: gone before they are seen.
        app().dismissToast();
        // The halves come in over the dark the game has just shut the screen
        // with, and once they have met the seam between them is the trailer's
        // pale one again.
        const into = (frame - encounter.from) / FPS - ENCOUNTER_SHUT_S;
        if (panels.node) panels.node.style.background = into < 0.45 ? '#05070c' : '#f4f4f0';
        if (fighting && into >= 0) {
          // The game's panels with the halves: in as they meet.
          liftBattleHud();
          encounter.hud.style.display = 'block';
          encounter.hud.style.opacity = String(Math.min(1, Math.max(0, (into - 0.25) / 0.2)));
        } else if (!fighting) {
          dropBattleHud();
          // The line for this frame was chosen before the game ran it: on the
          // frame the fight hands back, it is the road's again.
          if (encounter.to === frame) drawCaption(captions ? say('onward') : null);
        }
        return fighting && into >= 0 ? 'split' : null;
      },
      crops: ENCOUNTER_CROPS,
      // A line over the road, another across the seam of the fight, and one for the road after it.
      says: () => (encounter.from < 0
        ? say('walk')
        : encounter.to >= 0
          ? say('onward')
          : panels.kind === 'split' ? say('battle', { at: BATTLE_AT, under: true }) : null),
      pan: () => PICKING_FOCUS.x,
      tilt: () => PICKING_FOCUS.y,
      over: (frame) => encounter.to >= 0 && frame - encounter.to >= Math.round(ENCOUNTER_AFTER_S * FPS),
    },
  ];

  /*
   * The serial: one companion's journey, a day of it a reel. Each day picks
   * the run up from the save the day before left, lets the road hand out its
   * next few events one straight after another — the game's own roll, with
   * the minute's wait between them taken out — and films them as one take
   * until it has enough film; whatever is left of the day's events then
   * happens off camera, as the game does while nobody is watching it. A
   * journey to Champion is some 260 events, so six a day is some forty days.
   *
   * The first day opens on the choice of a first partner. No two things of a
   * kind are shown one after the other — a fight is a fight, whoever it is
   * against — so an event of the kind just shown is left to happen behind a
   * closed shutter. A wild Pokémon worth having is thrown a ball when it has
   * been beaten; a badge is held up when it is won; and once the companion is
   * strong enough, the League is walked into.
   *
   * Nothing worth seeing happens off camera: the run is noted down before
   * every event, and if one that was not being filmed turns out to hold an
   * evolution, a badge or a rare Pokémon, the day ends at that note instead —
   * the event is rolled again, the same, at the start of the next day's film.
   */
  /** The hour each day is lit for, in turn, so the days do not all look alike. */
  const JOURNEY_HOURS = [11, 15, 18, 8, 13, 21];
  /** What an event is to someone watching: a fight is a fight, whoever it is against. */
  const kindOf = (kind) => (kind === 'wild' || kind === 'trainer' ? 'battle' : kind);
  /** The level the companion walks into the League at, once it has the badges. */
  const LEAGUE_LEVEL = 80;
  /**
   * The wild Pokémon a ball is thrown at, besides the rare ones: the ones
   * people know by sight, and their families.
   */
  const FAVOURITES = new Set([
    1, 2, 3, 4, 5, 6, 25, 26, 172, 37, 38, 39, 52, 54, 58, 59, 63, 77, 79, 92, 93, 94, 104, 123, 129, 130, 131,
    133, 134, 135, 136, 196, 197, 470, 471, 700, 137, 143, 446, 147, 148, 149, 152, 155, 158, 175, 179, 215, 228,
    246, 247, 248, 252, 255, 258, 280, 281, 282, 302, 303, 359, 371, 374, 387, 390, 393, 403, 443, 444, 445, 447, 448,
    495, 498, 501, 570, 571, 607, 610, 633, 650, 653, 656, 722, 725, 728, 744, 745, 778, 810, 813, 816, 835, 885,
    906, 909, 912,
  ]);

  const journey = {
    day: 1, events: 6, budget: 42, resume: false, starter: 'Squirtle',
    /** The kinds a day's filmed events come in, in turn, when the day is asked for them (`--order berry,ball,battle,berry`). */
    order: /** @type {string[] | null} */ (null),
    /** Whether a day's fights are filmed whole rather than cut after their opening (`--whole-fights`). */
    wholeFights: false,
    /** Whether the other side's held berries are taken off before a fight's first turn (`--no-foe-berries`). */
    noFoeBerries: false,
    /**
     * Whether a machine found on camera is taught there and then, through the
     * bag, and the day's filming ends on it (`--teach`; user, 2026-12-01).
     */
    teach: false,
    /** The bag being gone through to teach a machine just found, while it is. */
    teaching: /** @type {any} */ (null),
    /** Whether the machine has been taught, which is the day's last filmed moment. */
    taught: false,
    /**
     * Filmed events (counted from 1) that happen as usual but are left off the
     * film (`--leave-out 3`), from the moment the event is asked for until the
     * road crosses into another area or the next event is asked for, so the
     * rest of the day rolls out as it would have (user, 2026-11-27).
     */
    leaveOut: /** @type {number[]} */ ([]),
    /**
     * The film's last event (`--end-after 2`): the walk out begins after it
     * whatever the clock says, and the rest of the day goes on off camera
     * (user, 2026-12-20: the day ends on its fight).
     */
    endAfter: /** @type {number | null} */ (null),
    /** Whether the walk out is cut short, to fade before the road crosses into another area. */
    tailShort: false,
    /** A trainer's Pokémon swapped for another species on film (`--foe 2:37`: the second, for a Vulpix), and whether it has been. */
    foeSwap: /** @type {{at: number, species: number}[]} */ ([]),
    foeSwapped: false,
    /** The area a left-out event began in, while it is being left off the film. */
    leaving: /** @type {string | null | undefined} */ (undefined),
    /** The frame the last filmed event let go of the road on, for the walk before the next. */
    endedAt: -1,
    /** Species a ball is thrown at besides the usual ones, when a day is asked to catch something in particular. */
    wanted: /** @type {number[]} */ ([]),
    /** A stand-alone reel's script, in place of the road's own roll (see `momentPlan`). */
    plan: /** @type {any[] | null} */ (null),
    scene: /** @type {any} */ (null),
    intro: false,
    restore: /** @type {(() => void) | null} */ (null),
    /** Events finished today, and whether one is under way and has taken hold of the road. */
    done: 0, running: false, seen: false, since: 0,
    /** Whether frames are being photographed, and the frame the walk out began on. */
    filming: true, tail: -1, over: false,
    /** The kind last shown, and the shutter an event of the same kind happens behind. */
    lastKind: /** @type {string | null} */ (null),
    away: false, dark: false, shutter: { way: 0, at: 0 },
    checkpoint: /** @type {string | null} */ (null),
    final: /** @type {string | null} */ (null),
    current: /** @type {any} */ (null),
    log: /** @type {any[]} */ ([]),
    fight: -1,
    /** The film's frame a fight opened on, and whether its middle is being left out. */
    fightFilm: -1, cut: false,
    capture: /** @type {any} */ (null),
    league: /** @type {any} */ (null),
    leagueTried: false,
    badges: -1, card: /** @type {any} */ (null),
    label: /** @type {HTMLElement | null} */ (null),
    dock: /** @type {HTMLElement | null} */ (null),
    /**
     * The moment of the film its cover is taken from, in seconds: for a day
     * of the serial its opening, with the day's number large over the
     * companion; for a stand-alone reel the first fight once both Pokémon are
     * out — or an evolution's new shape, for the reel that is about one.
     */
    coverAt: /** @type {number | null} */ (null),
    veil: /** @type {HTMLElement | null} */ (null),
  };

  /**
   * How much of a fight is filmed from its start before the rest is left out
   * down to its last turn: a gym leader's three Pokémon take two minutes, and
   * a reel is not that long. The cut falls between turns, and the last turn —
   * the blow that ends it, the experience, the win — is filmed whole.
   */
  const FIGHT_OPENING_S = 7;
  /**
   * A stand-alone reel plays at the game's own pace — hurried, it was too
   * much to follow — and is kept short by being about one moment; its walk
   * out is a little shorter than a day's.
   */
  // A scripted step may ask for more of its fight (the gym reel, so blows are traded on film).
  // `--whole-fights` films a fight uncut in a stand-alone reel too (user, 2026-12-08).
  const fightOpening = () => (journey.wholeFights ? Infinity : journey.plan ? journey.plan[journey.done]?.opening ?? 16 : FIGHT_OPENING_S);
  // A day that ends on a fight walks on a while and fades out slowly (user, 2026-11-22: 1.5 s, then 2.5 s of fade;
  // 2026-12-04: a second longer walk, 2.5 s).
  const endsOnFight = () => !journey.plan && journey.lastKind === 'battle';
  // A road about to cross after the day's last fight: a quick fade before it shuts, so the day ends
  // where it was fought rather than in the next area (user, 2026-12-20). The crossing waits 1 s after a fight.
  const SHORT_TAIL_S = 0.85;
  const fadeOutSeconds = () => (journey.tailShort ? SHORT_TAIL_S : endsOnFight() ? 2.5 : FADE_OUT_S);
  const tailSeconds = () => (journey.tailShort ? SHORT_TAIL_S : endsOnFight() ? 2.5 + fadeOutSeconds() : (journey.plan ? 3 : 2.5) - (journey.lastKind === 'capture' ? CATCH_TAIL_CUT_S : 0));
  /** How much shorter the walk out is after a catch (user, 2026-11-21: a second). */
  const CATCH_TAIL_CUT_S = 1;
  /** The film's fade from black as it opens, and to black as it closes. */
  const FADE_IN_S = 0.5;
  /** How long the day's label takes to step aside, and to come back. */
  const LABEL_FADE_S = 0.4;
  /**
   * How long a day walks before its first event is asked for, on top of the
   * walk up to it: time to read the day's number and see who is walking.
   * 4.5 s from 2026-11-29 (user: the first ball 3 s later); 1 s since
   * 2026-12-09 (user: a Pokémon in the first second; the serial's 3-second
   * skip rate had climbed past 0.5 with the long walk in).
   */
  const FIRST_EVENT_AFTER_S = 1;
  /**
   * How long a day walks between one filmed event and the next asked for, by
   * the kind just shown (user, 2026-11-22: wider gaps; then a longer one after
   * a berry tree, a shorter one after a ball; then each a second longer;
   * 2026-11-27: each half a second longer again; 2026-11-29: each a second
   * longer again; 2026-12-01: a second more after a fight).
   */
  const EVENT_GAP_S = { berry: 5.5, ball: 2.5, battle: 4 };
  const eventGap = () => EVENT_GAP_S[journey.lastKind] ?? 3;
  /**
   * How long a berry tree is picked, and a ball on the road opened, on film:
   * shorter than the game takes (10 s and 5 s) and filmed whole rather than
   * cut (user, 2026-11-22). Only the filmed event is hurried; the game is not changed.
   */
  const GATHER_FILMED_MS = { berry: 4000, ball: 3500 };
  /**
   * How long the film stays on a Pokémon Center's shut door while the
   * companion is inside, the game's word on what it was given up, before the
   * rest of the stay is left out down to the door opening again.
   */
  const CENTER_INSIDE_S = 2.2;
  /**
   * How far ahead of the companion, in the road's pixels, a ball found on the
   * road is put down: at the right edge of the phone's close-up, rather than
   * past the edge of the whole window, so it is walked up to in a moment.
   */
  const BALL_EDGE_AHEAD = 44;
  const FADE_OUT_S = 0.6;

  function journeyTurn(entries) {
    if (!journey.filming || journey.dark || journey.fightFilm < 0) return;
    // A stand-alone reel's cover: its first fight's first turn is about to be
    // played, both Pokémon are out, and nobody has been hit yet.
    if (journey.plan && journey.coverAt === null) journey.coverAt = Math.max(0, frameNumber / FPS - 0.15);
    const last = entries.some((entry) => entry.kind === 'end');
    if (journey.cut && last) {
      journey.cut = false;
      flashLeft = FLASH_FRAMES;
    } else if (!journey.cut && !last && (frameNumber - journey.fightFilm) / FPS >= fightOpening()) {
      journey.cut = true;
    }
  }

  const levelNow = async () => (await load('./engine/pokemon.mjs')).levelOf(session().active);
  /** A line of the game's own, in the language it is being filmed in. */
  const line = async (key, values) => (await load('./core/i18n.mjs')).t(key, values);

  /** The road clear: no event on it, nothing opened over it. */
  const roadClear = () => app().stack.length === 1 && !app().scene?.busy;
  /** The road free of any event, and only the walk into the next area still to come (the area has run out of events). */
  const onlyCrossingDue = () => app().stack.length === 1 && Boolean(app().scene?.busy) && !app().scene?.standing && (session().eventsHere ?? 1) <= 0 && !crossingShut();
  /** Whether the film has what it came for, and the walk out begins after the event now ending. */
  const filmEnough = () => journey.taught || (journey.endAfter && !journey.plan ? journey.done >= journey.endAfter : journey.order && !journey.plan ? journey.done >= journey.order.length : frameNumber / FPS >= journey.budget);

  /** Whether a wild Pokémon is one to throw a ball at: rare, shiny, or one people know. */
  async function worthCatching(pokemon) {
    const { speciesOf } = await load('./core/data.mjs');
    const { isRare } = await load('./engine/encounter.mjs');
    if (session().caught.has(pokemon.speciesId)) return false;
    return Boolean(pokemon.shiny) || isRare(speciesOf(pokemon.speciesId)) || FAVOURITES.has(pokemon.speciesId) || journey.wanted.includes(pokemon.speciesId);
  }

  async function startJourneyEvent(frame) {
    const s = session();
    // An event asked to be left out: off the film until the road crosses or the next is asked for.
    journey.leaving = journey.filming && !journey.plan && journey.leaveOut.includes(journey.done + 1) ? s.area?.id ?? null : undefined;
    // The film's last event (`--end-after`): the area it is counted toward is not left on film. The count
    // is kept, so the road crosses with the next event, off camera, and the day walks out and fades where it
    // was fought (user, 2026-12-20). Only the one call the road makes as this event starts is held back.
    if (journey.filming && !journey.plan && journey.endAfter && journey.done + 1 === journey.endAfter) {
      const count = s.countEvent;
      s.countEvent = function () {
        s.countEvent = count;
        count.call(this);
        return false;
      };
    }
    journey.checkpoint = JSON.stringify(s.toSave());
    journey.running = true;
    journey.seen = false;
    journey.roadCutDone = false;
    journey.since = frame;
    journey.current = {
      filmed: journey.filming && !journey.away, leftOut: journey.leaving !== undefined, level: await levelNow(), badges: s.badges.length, species: s.active.speciesId,
      evolved: false, fought: false, tray: new Set(s.tray), bag: { ...s.bag },
    };
    if (journey.plan) {
      const step = journey.plan[journey.done];
      // Not an event of the road's: somewhere else, someone else, or the League.
      if (step.kind === 'scene') {
        journey.running = false;
        journey.transition = { step, phase: 'hold', at: frame };
        return;
      }
      if (step.kind === 'league') {
        journey.running = false;
        journey.league = { phase: 'show', at: frame, seen: false, step };
        return;
      }
      journey.current.step = step;
      journey.current.kind = kindOf(step.kind === 'leader' ? 'trainer' : step.kind);
      await prepareStep(step);
      forceEvent(step.kind === 'leader' ? 'trainer' : step.kind);
      return;
    }
    // Of another kind than the one just shown, decided before it is rolled —
    // a fight is a fight, whoever it is against — so nothing has to happen
    // behind a curtain: the game's own way of calling an event it has
    // settled on. Once the camera is off the road rolls as it likes.
    if (journey.filming && journey.afterCenter) {
      // Out of the Center and walking: a ball on the road straight away.
      journey.afterCenter = false;
      s.events.forced = 'ball';
    } else if (journey.filming && journey.order?.[journey.done]) {
      // The day's order, as it was asked for.
      const kind = journey.order[journey.done];
      s.events.forced = kind === 'battle' ? s.rng.pick(['wild', 'trainer']) : kind;
    } else if (journey.filming && journey.lastKind) {
      const kinds = ['berry', 'ball', 'battle', 'battle'].filter((kind) => kind !== journey.lastKind);
      const kind = s.rng.pick(kinds);
      s.events.forced = kind === 'battle' ? s.rng.pick(['wild', 'trainer']) : kind;
    }
    // The road's own roll, now rather than in a minute.
    s.eventTimer = 0;
  }

  /**
   * Have the road's next event come out as a reel's script asks: a wild
   * Pokémon of one species (the area's table cut down to it for the roll, and
   * the dice kept from straying), a shiny one, or a gym leader due.
   */
  async function prepareStep(step) {
    const s = session();
    if (step.kind === 'wild' && step.species) {
      const { speciesOf } = await load('./core/data.mjs');
      const area = s.area;
      const chance = s.rng.chance;
      s.area = { ...area, encounters: [{ species: speciesOf(step.species).slug, minLevel: 1, maxLevel: 100, weight: 1 }] };
      // Nothing left to chance but what is certain; a shiny one is certain.
      s.rng.chance = (odds) => odds >= 1;
      if (step.shiny) Object.defineProperty(s, 'shinyOdds', { configurable: true, get: () => 1 });
      journey.restore = () => {
        s.area = area;
        s.rng.chance = chance;
        delete s.shinyOdds;
      };
    }
    if (step.kind === 'leader') {
      s.trainerWins = 99;
      s.leaderRest = 0;
      // The gym the script names, from the leaders whose badge is not yet held.
      if (step.leader) {
        const pick = s.rng.pick;
        s.rng.pick = function chosen(list) {
          const leader = list.find((entry) => entry?.id === step.leader);
          if (!leader) return pick.call(this, list);
          s.rng.pick = pick;
          return leader;
        };
      }
    }
    // A road trainer, never a leader in their place: leaders stay away for it.
    if (step.kind === 'trainer') s.leaderRest = Math.max(s.leaderRest ?? 0, 1);
    // A fight written out rather than fought: one blow, and it is over.
    if (step.blow) scripted = moveTurn({ move: step.blow, foeHp: 0, effectiveness: null, faint: true, won: true });
  }

  /**
   * Somewhere else, with someone else: a scene of the reel ends on a short
   * walk, goes to black, and the next opens on its companion walking its
   * road a moment before anything happens — time enough to see where and who.
   */
  async function driveTransition(frame) {
    const transition = journey.transition;
    const t = (frame - transition.at) / FPS;
    const next = (phase) => {
      transition.phase = phase;
      transition.at = frame;
    };
    if (transition.phase === 'hold') {
      if (t >= 2.5) next('out');
    } else if (transition.phase === 'out') {
      journey.sceneDark = Math.min(1, t / 0.6);
      if (t >= 0.6) {
        journey.sceneDark = 1;
        await setTheScene(transition.step);
        next('in');
      }
    } else if (transition.phase === 'in') {
      journey.sceneDark = Math.max(0, 1 - t / 0.6);
      if (t >= 0.6) {
        journey.sceneDark = 0;
        next('walk');
      }
    } else if (transition.phase === 'walk' && t >= (transition.step.walk ?? 2)) {
      journey.transition = null;
      journey.done++;
      journey.log.push({ kind: 'scene', companion: transition.step.companion, road: transition.step.road });
    }
  }

  /**
   * The event the road has just rolled is known for what it is. One of the
   * kind just shown happens behind a closed shutter; the next that is not
   * opens it again.
   */
  function eventTakesHold(frame) {
    journey.restore?.();
    journey.restore = null;
    // A scripted event is what the script said, and is always filmed.
    if (journey.plan) return;
    const kind = kindOf(session().events.recent?.[0] ?? null);
    journey.current.kind = kind;
    if (!journey.filming) return;
    if (!journey.away && kind === journey.lastKind) {
      journey.away = true;
      journey.shutter = { way: 1, at: frame };
    } else if (journey.away && kind !== journey.lastKind) {
      journey.away = false;
      journey.dark = false;
      journey.shutter = { way: -1, at: frame };
    }
    journey.current.filmed = !journey.away;
  }

  async function finishJourneyEvent(frame) {
    const s = session();
    const event = journey.current;
    const beaten = s.tray.filter((pokemon) => !event.tray.has(pokemon));
    const { speciesOf } = await load('./core/data.mjs');
    const { isRare } = await load('./engine/encounter.mjs');
    const entry = {
      kind: event.step?.kind ?? s.events.recent?.[0] ?? null,
      filmed: event.filmed,
      fought: event.fought,
      level: [event.level, await levelNow()],
      badge: s.badges.length > event.badges ? s.badges[s.badges.length - 1] : null,
      evolved: event.evolved ? [event.species, s.active.speciesId] : null,
      beaten: beaten.map((pokemon) => pokemon.speciesId),
      area: s.area?.id ?? null,
    };
    journey.running = false;
    // Too good to have happened off camera: tomorrow opens on it instead.
    const rare = beaten.some((pokemon) => pokemon.shiny || isRare(speciesOf(pokemon.speciesId)));
    if (!journey.plan && !event.filmed && (entry.badge || entry.evolved || rare)) {
      console.log('held for the next day: ' + JSON.stringify(entry));
      journey.final = journey.checkpoint;
      journey.over = true;
      return;
    }
    // A reel with no fight in it is covered by the end of its first event: the
    // companion under the berry tree, or holding up what it found.
    if (journey.plan && journey.coverAt === null && event.filmed) journey.coverAt = Math.max(0, frameNumber / FPS - 2.5);
    journey.done++;
    journey.log.push(entry);
    console.log('event ' + journey.done + ': ' + JSON.stringify(entry));
    // A left-out event is not what the film last showed, and nothing is caught or taught after it off the film.
    if (event.filmed && !event.leftOut) {
      journey.lastKind = event.kind;
      journey.afterCenter = Boolean(event.center);
      // One of the beaten worth having, with a ball to throw at it.
      for (const pokemon of beaten) {
        if (s.balls().length && (event.step?.catch || (!journey.plan && (await worthCatching(pokemon))))) {
          journey.capture = { target: pokemon, phase: 'open', at: frame, throws: 0, caught: false, balls: event.step?.balls ?? null, outcomes: event.step?.outcomes ?? null };
          return;
        }
      }
      if (journey.teach && !journey.plan && event.kind === 'ball') {
        journey.teaching = await teachingFor(event, frame);
        if (journey.teaching) return;
      }
    }
    afterJourneyEvent(frame);
  }

  /** Enough on film, or the day's events done: the walk out begins. */
  function afterJourneyEvent(frame) {
    journey.endedAt = frame;
    // A day asked for an order is filmed for exactly that many events, however long they take.
    const enough = filmEnough();
    if (journey.filming && !journey.away && (enough || journey.done >= journey.events)) {
      journey.tailShort = endsOnFight() && onlyCrossingDue();
      // The day's last event left out: the film comes back for the walk out and its fade,
      // rather than ending on the frame before the event (user, 2026-12-20).
      journey.leaving = undefined;
      journey.tail = frame;
      if (!journey.plan && SERIAL_EXTRAS) void closingCard();
    }
  }

  // ------------------------------------------------------------------ catching

  /** How long the road is seen between a fight's end and the ball thrown at the one beaten. */
  const CATCH_AFTER_FIGHT_S = 1.5;

  /** The capture screen's panels over the picture, as the fight's are. */
  function liftCaptureHud() {
    if (!upright) return;
    const screen = document.querySelector('.capture-screen');
    if (!screen) return;
    liftBattleHud();
    const name = /** @type {HTMLElement | null} */ (screen.querySelector('.capture-name'));
    // And the window asking for a name, once it is up: the phone is narrow for it otherwise.
    const parts = [screen.querySelector('.capture-attempts'), name, screen.querySelector('.capture-tray'), screen.querySelector('.battle-message'), document.querySelector('.modal')].filter(Boolean);
    if (!parts.length) return;
    // Under the count of throws rather than beside it: the phone is narrow.
    if (name) name.style.top = '44px';
    // The balls and berries up off the message box and a size larger, into the empty ground under the Pokémon (user, 2026-12-03).
    const tray = /** @type {HTMLElement | null} */ (screen.querySelector('.capture-tray'));
    if (tray) Object.assign(tray.style, { bottom: '104px', transform: 'scale(1.3)', transformOrigin: 'center bottom' });
    restoreToast();
    // A toast of the road still up would show under the capture screen's own line, at the game's size.
    const toast = document.getElementById('toast');
    if (toast) toast.hidden = true;
    encounter.hud.replaceChildren(...parts);
    encounter.lifted = false;
    encounter.hud.style.display = 'block';
    encounter.hud.style.opacity = '1';
  }

  /**
   * Throw at a Pokémon just beaten, as a player would: its place in the tray
   * pressed, the ball likeliest to work thrown, and again if it breaks out.
   */
  async function driveCapture(frame) {
    const capture = journey.capture;
    const t = (frame - capture.at) / FPS;
    const step = (phase) => {
      capture.phase = phase;
      capture.at = frame;
    };
    const screen = document.querySelector('.capture-screen');
    if (capture.phase === 'open') {
      // A breath on the road between the fight and the ball (user, 2026-11-21: 1.5 s).
      // And the game's word over the road (a potion used after the fight) read out first, for a while at most.
      const told = !document.getElementById('toast')?.hidden;
      if (t < CATCH_AFTER_FIGHT_S || (told && t < CATCH_AFTER_FIGHT_S + 2)) return;
      // The menus this goes through are a player's own business, not the film's.
      document.body.classList.add('short-quiet');
      const index = session().tray.indexOf(capture.target);
      const slot = /** @type {HTMLElement | undefined} */ (document.querySelectorAll('.tray-slot')[index]);
      if (index < 0 || !slot) return endCapture(frame);
      slot.click();
      step('menu');
    } else if (capture.phase === 'menu') {
      if (clickText('.modal button', [await line('tray.capture')])) step('scene');
      else if (t > 3) endCapture(frame);
    } else if (capture.phase === 'scene') {
      if (screen) {
        // The tray's menu was the player's business; what comes after the
        // catch — the nickname, the box — is the film's.
        document.body.classList.remove('short-quiet');
        step('aim');
      }
      else if (t > 3) endCapture(frame);
    } else if (capture.phase === 'aim') {
      if (!screen) return endCapture(frame);
      // The next ball follows a breakout quicker than the first comes (user, 2026-11-21: a little quicker).
      if (t < (capture.throws ? 0.2 : 1.3)) return;
      const balls = /** @type {HTMLButtonElement[]} */ ([...document.querySelectorAll('.capture-balls:not(.capture-berries) .capture-ball')]).filter((ball) => !ball.disabled);
      if (!balls.length) return t > 4 ? endCapture(frame) : undefined;
      const odds = (ball) => Number.parseFloat(ball.querySelector('.odds')?.textContent ?? '0') || 0;
      // The ball the script names for this throw, or the likeliest to work.
      const named = capture.balls?.[capture.throws];
      const chosen = named
        ? balls.find((ball) => ball.querySelector('img')?.getAttribute('src')?.includes(`items/${named}.png`))
        : balls.sort((a, b) => odds(b) - odds(a))[0];
      if (!chosen) return endCapture(frame);
      // And how the throw goes, when the script says: caught, or out again
      // after the ball has rocked twice.
      const outcome = capture.outcomes?.[capture.throws];
      if (outcome !== undefined) {
        const rng = session().rng;
        const next = rng.next;
        let calls = 0;
        rng.next = () => {
          calls++;
          if (outcome || calls <= 2) return 0;
          rng.next = next;
          return 0.99999;
        };
        capture.restore = () => {
          rng.next = next;
        };
      }
      chosen.click();
      capture.throws++;
      step('thrown');
    } else if (capture.phase === 'thrown') {
      if (t > 0.1) {
        capture.restore?.();
        capture.restore = null;
      }
      if (document.querySelector('.modal')) {
        capture.caught = true;
        step('caught');
      } else if (!screen) endCapture(frame);
      // Out of the ball again: another throw.
      // (2.3 s: the ball breaks open about 1.75 s after it is thrown.)
      else if (t > 2.3) step('aim');
    } else if (capture.phase === 'caught') {
      // Held on the ball shut, the line that says so and the window asking
      // for a name; then no name, pressed where it can be seen.
      if (t >= 2.6 && !journey.ripple && !capture.declined) {
        const no = findButton('.modal button', await line('common.no'));
        if (no) {
          capture.declined = true;
          press(no, frame);
        }
      }
      if (capture.declined && !document.querySelector('.modal')) step('closing');
    } else if (capture.phase === 'closing') {
      // The line that it has gone to the box, for as long as it is up.
      if (!screen && roadClear() && t >= 2.8) endCapture(frame);
      else if (t > 8) endCapture(frame);
    }
  }

  function endCapture(frame) {
    const capture = journey.capture;
    journey.capture = null;
    restoreToast();
    document.body.classList.remove('short-quiet');
    for (const modal of document.querySelectorAll('.modal')) modal.remove();
    const entry = { kind: 'capture', filmed: true, species: capture.target.speciesId, caught: capture.caught, throws: capture.throws };
    journey.log.push(entry);
    console.log('capture: ' + JSON.stringify(entry));
    if (capture.throws) journey.lastKind = 'capture';
    afterJourneyEvent(frame);
  }

  // ------------------------------------------------------------------ teaching

  /** How long the road is seen between a machine found and the bag opened for it. */
  const TEACH_AFTER_FIND_S = 1.2;
  /** How much a step of the bag is held longer or shorter than its own time, at most. */
  const TEACH_JITTER_S = 0.18;
  /** The two halves of the phone the bag is shown in while a machine is taught, and their copies of it. */
  const bagPanels = { host: /** @type {HTMLElement | null} */ (null), halves: /** @type {HTMLElement[]} */ ([]), key: '', copies: /** @type {any[]} */ ([]) };

  /** How far across the bag a node of it starts, in the game's pixels. */
  function bagLeft(node, bag) {
    let x = 0;
    for (let at = node; at && at !== bag; at = /** @type {HTMLElement} */ (at.offsetParent)) x += at.offsetLeft;
    return x;
  }

  /**
   * Where the bag is cut in two, across: its list (or the Pokémon's picture
   * and numbers) on the left, and what the player reads and presses — the
   * item's description and its button, the move slots — on the right.
   */
  function bagSplit(bag) {
    const inspector = /** @type {HTMLElement | null} */ (bag.querySelector('.items-split > :last-child'));
    if (inspector?.offsetWidth) return bagLeft(inspector, bag) - 3;
    const moves = /** @type {HTMLElement | null} */ (bag.querySelector('.move-grid')?.parentElement ?? null);
    if (moves?.offsetWidth) return bagLeft(moves, bag) - 3;
    return 240;
  }

  /**
   * A copy of the bag as it stands, and any window it has open, to be shown
   * in one half of the phone: the bag cannot be in two places, so each half
   * has its own. It is made again only when the bag changes — made every
   * frame, the copies' drawings filled the page's memory until it died
   * (2026-12-01) — and in between its drawings are drawn again and its lists
   * scrolled as the bag's are.
   */
  function copyBag(bag, windows) {
    const holder = document.createElement('div');
    const look = getComputedStyle(stage());
    Object.assign(holder.style, {
      position: 'absolute', left: '0', top: '0', width: '480px', height: '270px', transformOrigin: 'top left', overflow: 'hidden',
      fontFamily: look.fontFamily, fontSize: look.fontSize, color: look.color, lineHeight: look.lineHeight,
    });
    const pictures = [];
    const lists = [];
    for (const source of [bag, ...(windows ? document.querySelectorAll('.modal') : [])]) {
      const copy = /** @type {HTMLElement} */ (source.cloneNode(true));
      const from = [source, ...source.querySelectorAll('*')];
      const to = [copy, ...copy.querySelectorAll('*')];
      from.forEach((node, index) => {
        if (node instanceof HTMLCanvasElement) pictures.push([node, to[index]]);
        else if (/auto|scroll/.test(getComputedStyle(node).overflow)) lists.push([node, to[index]]);
      });
      holder.append(copy);
    }
    return { holder, pictures, lists };
  }

  /** What the bag shows, as words: a copy of it is made again when this changes. */
  function bagKey(bag) {
    return bag.innerHTML + [...document.querySelectorAll('.modal')].map((modal) => modal.outerHTML).join('');
  }

  /** A copy brought up to the bag's drawings and scrolling. */
  function refreshCopy(copy) {
    for (const [source, picture] of copy.pictures) {
      const pen = picture.getContext('2d');
      if (!pen) continue;
      pen.clearRect(0, 0, picture.width, picture.height);
      pen.drawImage(source, 0, 0);
    }
    for (const [source, list] of copy.lists) {
      list.scrollTop = source.scrollTop;
      list.scrollLeft = source.scrollLeft;
    }
  }

  /**
   * The bag in two halves, one over the other, as a fight is shown: each half
   * of it as the game lays it out, cut rather than laid out again, as large
   * as the phone's half allows, and still (user, 2026-12-01: "두 칸으로 나누기",
   * after a camera panning across a whole bag with bands above and below it
   * was not liked). A window the bag opens is shown in the lower half.
   */
  function frameBag(teach) {
    const bag = /** @type {HTMLElement | null} */ (document.querySelector('.inventory-screen'));
    if (!bag || !upright) return;
    // The game brings a move's card into view with the browser's own scroll,
    // which would move the bag itself inside its frame too: those are made
    // boxes that cannot be scrolled.
    if (!teach.clipped) {
      teach.clipped = [];
      for (let at = /** @type {HTMLElement | null} */ (bag); at; at = at.parentElement) {
        teach.clipped.push([at, at.style.overflow]);
        if (getComputedStyle(at).overflow !== 'visible') at.style.overflow = 'clip';
        at.scrollTop = 0;
        at.scrollLeft = 0;
      }
    }
    if (!bagPanels.host) {
      const host = document.createElement('div');
      Object.assign(host.style, { position: 'absolute', inset: '0', zIndex: '2', display: 'none', overflow: 'hidden' });
      // The copies live where the page's searches do not reach: found as the
      // bag or its window, they were copied again with it, twice over each
      // time, until the page died (2026-12-01). The game's styles go with them.
      const room = host.attachShadow({ mode: 'open' });
      const styles = new CSSStyleSheet();
      styles.replaceSync([...document.styleSheets].flatMap((sheet) => { try { return [...sheet.cssRules].map((rule) => rule.cssText); } catch { return []; } }).join('\n'));
      room.adoptedStyleSheets = [styles];
      for (const row of [0, 1]) {
        const half = document.createElement('div');
        Object.assign(half.style, { position: 'absolute', left: '0', top: `${(row * PHONE.height) / 2}px`, width: `${PHONE.width}px`, height: `${PHONE.height / 2}px`, overflow: 'hidden' });
        room.append(half);
        bagPanels.halves.push(half);
      }
      phone.append(host);
      bagPanels.host = host;
    }
    if (!teach.framed) {
      const header = /** @type {HTMLElement | null} */ (bag.querySelector('.screen-header'));
      const body = /** @type {HTMLElement | null} */ (bag.querySelector('.screen-body'));
      const shown = (node) => { const colour = node ? getComputedStyle(node).backgroundColor : ''; return colour && colour !== 'rgba(0, 0, 0, 0)' && colour !== 'transparent' ? colour : null; };
      const seam = shown(header) ?? '#384a63';
      const under = shown(body) ?? shown(bag) ?? '#f4f4ef';
      bagPanels.halves.forEach((half, row) => {
        half.style.background = under;
        half.style.borderTop = row ? `3px solid ${seam}` : 'none';
        half.style.boxSizing = 'border-box';
      });
      bagPanels.host.style.display = 'block';
      teach.framed = true;
    }
    const cut = bagSplit(bag);
    const box = /** @type {HTMLElement | null} */ (document.querySelector('.modal .panel'));
    // The open window, rather than the right of the bag, below.
    const lower = box?.offsetWidth ? [bagLeft(box, /** @type {HTMLElement} */ (box.closest('.modal'))) - 6, bagLeft(box, /** @type {HTMLElement} */ (box.closest('.modal'))) + box.offsetWidth + 6] : [cut, 480];
    const parts = [[0, cut], lower];
    const key = bagKey(bag);
    const fresh = key !== bagPanels.key || bagPanels.copies.length !== 2;
    bagPanels.key = key;
    bagPanels.halves.forEach((half, row) => {
      const [from, to] = parts[row];
      const across = Math.max(1, to - from);
      const room = { width: PHONE.width, height: PHONE.height / 2 };
      const scale = Math.min(room.height / 270, room.width / across);
      if (fresh) {
        // Only the lower half shows a window the bag opens, as a whole.
        bagPanels.copies[row] = copyBag(bag, row === 1);
        half.replaceChildren(bagPanels.copies[row].holder);
      }
      const copy = bagPanels.copies[row];
      const { holder } = copy;
      holder.style.transform = `translate(${room.width / 2 - (from + across / 2) * scale}px, ${room.height / 2 - 135 * scale}px) scale(${scale})`;
      holder.style.clipPath = `inset(0px ${480 - to}px 0px ${from}px)`;
      refreshCopy(copy);
    });
  }

  /** The road again once the bag is shut. */
  function unframeBag(teach) {
    for (const [node, overflow] of teach?.clipped ?? []) node.style.overflow = overflow;
    if (teach) teach.clipped = null;
    if (!teach?.framed) return;
    if (bagPanels.host) {
      bagPanels.host.style.display = 'none';
      for (const half of bagPanels.halves) half.replaceChildren();
      bagPanels.copies = [];
      bagPanels.key = '';
    }
    teach.framed = false;
  }

  /**
   * A machine just found that the companion can learn and has not been
   * taught, and the move it is to go over: the weakest of its own type, or
   * the weakest of all where none is.
   */
  async function teachingFor(event, frame) {
    const s = session();
    const { gameData } = await load('./core/data.mjs');
    const { learnsMachine } = await load('./engine/items.mjs');
    const { name: localized } = await load('./core/i18n.mjs');
    const data = gameData();
    const found = Object.keys(s.bag).filter((slug) => (s.bag[slug] ?? 0) > (event.bag?.[slug] ?? 0));
    const slug = found.find((name) => data.items[name]?.pocket === 'machines' && learnsMachine(s.active, name) && !s.machines.includes(data.items[name].move));
    if (!slug) return null;
    const move = data.items[slug].move;
    const type = data.moves[move]?.type;
    const known = s.active.moves.map((entry, index) => ({ index, move: entry.move, type: data.moves[entry.move]?.type, power: data.moves[entry.move]?.power ?? 0 }));
    if (known.some((entry) => entry.move === move)) return null;
    const pool = known.filter((entry) => entry.type === type).length ? known.filter((entry) => entry.type === type) : known;
    const over = known.length < 4 ? { index: known.length } : pool.sort((a, b) => a.power - b.power)[0];
    const name = localized(data.moves[move]?.name, move);
    console.log(`teaching ${slug} (${move}) over slot ${over.index + 1}${over.move ? ` (${over.move})` : ''}`);
    return { slug, move, name, use: (await load('./core/i18n.mjs')).t('items.use'), replace: (await load('./core/i18n.mjs')).t('pokemon.replaceMove'), slot: over.index, over: over.move ?? null, phase: 'open', at: frame };
  }

  /**
   * Bring a node into view in the list it is in, and nothing more: the
   * browser's own way scrolls every box around it too, the phone's picture
   * among them.
   */
  function scrollWithin(node) {
    for (let at = node.parentElement; at && at !== stage(); at = at.parentElement) {
      if (at.scrollHeight <= at.clientHeight + 1) continue;
      const { overflowY } = getComputedStyle(at);
      if (overflowY !== 'auto' && overflowY !== 'scroll') continue;
      // Where each is laid out, which scrolling does not change.
      const down = (el) => {
        let sum = 0;
        for (let up = el; up && up !== stage(); up = /** @type {HTMLElement} */ (up.offsetParent)) sum += up.offsetTop;
        return sum;
      };
      const top = down(node) - down(at) - at.clientTop;
      if (top < at.scrollTop) at.scrollTop = top;
      else if (top + node.offsetHeight > at.scrollTop + at.clientHeight) at.scrollTop = top + node.offsetHeight - at.clientHeight;
      return;
    }
  }

  /** A button whose words are exactly these, pressed. */
  function pressText(selector, text) {
    const node = /** @type {HTMLElement | undefined} */ ([...document.querySelectorAll(selector)].find((entry) => (entry.textContent || '').trim() === text));
    node?.click();
    return Boolean(node);
  }

  /**
   * Teach the machine just found, as a player would: the bag opened, the
   * machine found in its pocket and used, then the Pokémon's page, the slot
   * it is to go over and the move picked from the list — each held long
   * enough to be read — and the bag shut again.
   */
  async function driveTeach(frame) {
    const teach = journey.teaching;
    const t = (frame - teach.at) / FPS;
    const step = (phase) => {
      teach.phase = phase;
      teach.at = frame;
    };
    const inBag = (selector) => `.inventory-screen ${selector}`;
    const find = (selector) => /** @type {HTMLElement | null} */ (document.querySelector(selector));
    // How long a step is held, a little more or less each time as a hand
    // would (user, 2026-12-01: "버튼 누르는 간격에 조금씩 차이를 둬서"): the
    // same for the same machine and step, so a take films again alike.
    const held = (seconds) => {
      let hash = 7;
      for (const letter of teach.slug + teach.phase) hash = (hash * 31 + letter.charCodeAt(0)) >>> 0;
      return seconds + ((hash % 1000) / 1000 - 0.5) * TEACH_JITTER_S * 2;
    };
    if (teach.phase !== 'open' && teach.phase !== 'bag' && teach.phase !== 'closing') frameBag(teach);
    if (teach.phase === 'open') {
      // The road, and the game's word on what was found, first.
      const told = !document.getElementById('toast')?.hidden;
      if (t < TEACH_AFTER_FIND_S || (told && t < TEACH_AFTER_FIND_S + 2.5) || (!roadClear() && t < 8)) return;
      // The film cuts from the road straight to the machines' pocket (user,
      // 2026-12-01: the way there is not shown): the bag, its Items tab and
      // the pocket are pressed in the one frame, before it is filmed.
      teach.items = await line('inventory.items');
      teach.machines = await line('items.pocket.machines');
      if (!pressText('button', await line('field.inventory'))) return endTeach(frame);
      step('bag');
    }
    if (teach.phase === 'bag') {
      // The bag drawn a frame late is pressed through then.
      if (!pressText(inBag('.tab-strip .tab'), teach.items) || !pressText(inBag('.pocket-tabs button'), teach.machines)) return t > 1 ? endTeach(frame) : undefined;
      step('pocket');
      frameBag(teach);
    } else if (teach.phase === 'pocket') {
      if (t < held(0.9)) return;
      const row = /** @type {HTMLElement | null} */ (document.querySelector(inBag(`.item-row[data-slug="${teach.slug}"]`)));
      if (!row) return endTeach(frame);
      scrollWithin(row);
      row.click();
      step('row');
    } else if (teach.phase === 'row') {
      // The move the machine holds, read in the bag's own words.
      if (t < held(1.8)) return;
      // The item's own button, under its description: the bag also has a pocket called Use.
      const use = /** @type {HTMLElement | undefined} */ ([...document.querySelectorAll(inBag('.items-split button'))].filter((node) => (node.textContent || '').trim() === 'Use' || (node.textContent || '').trim() === teach.use).pop());
      if (!use) return endTeach(frame);
      use.click();
      step('taught');
    } else if (teach.phase === 'taught') {
      if (t < held(1.4)) return;
      if (!pressText(inBag('.tab-strip .tab'), await line('inventory.pokemon'))) return endTeach(frame);
      step('page');
    } else if (teach.phase === 'page') {
      if (t < held(0.8)) return;
      const slot = /** @type {HTMLElement | undefined} */ (document.querySelectorAll(inBag('.move-slot'))[teach.slot]);
      if (!slot) return endTeach(frame);
      scrollWithin(slot);
      slot.click();
      step('slot');
    } else if (teach.phase === 'slot') {
      if (t < held(0.75)) return;
      // An empty slot goes straight to the list.
      if (!document.querySelector('.modal') && !pressText(inBag('button'), await line('pokemon.replaceMove'))) return endTeach(frame);
      step('list');
    } else if (teach.phase === 'list') {
      if (t < held(1)) return;
      const choice = /** @type {HTMLElement | undefined} */ ([...document.querySelectorAll('.modal button.slot')].find((node) => (node.textContent || '').includes(teach.name)));
      if (!choice) return endTeach(frame);
      scrollWithin(choice);
      choice.click();
      step('set');
    } else if (teach.phase === 'set') {
      // The new move in its slot.
      if (t < held(1.7)) return;
      pressText('.inventory-screen .screen-header button', await line('common.close'));
      step('closing');
    } else if (teach.phase === 'closing') {
      if (document.querySelector('.inventory-screen') && t < 2) return;
      unframeBag(teach);
      endTeach(frame);
    }
  }

  function endTeach(frame) {
    const teach = journey.teaching;
    journey.teaching = null;
    unframeBag(teach);
    const pokemon = session().active;
    const taught = pokemon.moves.some((entry) => entry.move === teach.move);
    if (!taught) console.log(`teaching ${teach.slug} stopped at ${teach.phase}`);
    // Out of the bag whatever happened, by its own button, so the road walks on and rolls again.
    const close = /** @type {HTMLElement | undefined} */ ([...document.querySelectorAll('.inventory-screen .screen-header button')].pop());
    close?.click();
    if (document.querySelector('.inventory-screen')) closeAll();
    const entry = { kind: 'teach', filmed: true, machine: teach.slug, move: teach.move, over: teach.over, taught };
    journey.log.push(entry);
    console.log('teach: ' + JSON.stringify(entry));
    journey.lastKind = 'teach';
    journey.taught = true;
    afterJourneyEvent(frame);
  }

  // -------------------------------------------------------------------- badges

  /**
   * A badge won is held up: the badge itself, large, over the road the
   * companion walks back out onto, with the game's own line under it — for
   * as long as its fanfare plays.
   */
  async function showBadge(type, frame) {
    const { badgeIcon } = await load('./ui/badges.mjs');
    const icon = badgeIcon(type);
    // Its size is its own in the badge case, which lays it out; here it is given one.
    icon.style.display = 'block';
    const { gameData } = await load('./core/data.mjs');
    const { name: localized } = await load('./core/i18n.mjs');
    const card = document.createElement('div');
    Object.assign(card.style, {
      // Low on the phone, under the companion's feet; landscape, low on the
      // right, ahead of it on the road — either way off the Pokémon.
      position: phone ? 'absolute' : 'fixed', left: phone ? '0' : '50%', right: '0', top: phone ? `${PHONE.height * 0.6}px` : '38%', zIndex: '140', display: 'flex', flexDirection: 'column',
      alignItems: 'center', gap: '20px', pointerEvents: 'none',
      zoom: phone ? '1' : '0.5',
    });
    const shine = document.createElement('div');
    Object.assign(shine.style, {
      width: '240px', height: '240px', borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center',
      background: 'radial-gradient(circle, rgba(255,255,255,0.95) 0%, rgba(255,243,176,0.85) 42%, rgba(255,203,5,0) 70%)',
    });
    // The badge as the game's own badge case draws it, many times the size.
    const holder = document.createElement('div');
    Object.assign(holder.style, { zoom: '9', lineHeight: '0', imageRendering: 'pixelated' });
    holder.append(icon);
    shine.append(holder);
    const words = document.createElement('div');
    words.textContent = await line('badge.obtained', { name: localized(gameData().types[type]?.name, type) });
    Object.assign(words.style, {
      padding: '12px 26px', border: '4px solid #384a63', borderRadius: '14px', background: 'rgba(248, 248, 240, 0.96)',
      boxShadow: 'inset 0 0 0 4px rgba(255, 255, 255, 0.7)', color: '#2f3542', fontSize: '30px', fontWeight: '700', maxWidth: '470px', textAlign: 'center', whiteSpace: 'nowrap',
      fontFamily: getComputedStyle(stage()).fontFamily,
    });
    card.append(shine, words);
    (phone ?? document.body).append(card);
    journey.card = { node: card, shine, at: frame };
  }

  function drawBadge(frame) {
    const card = journey.card;
    if (!card) return;
    const t = (frame - card.at) / FPS;
    const HOLD_S = 3.4;
    if (t >= HOLD_S) {
      card.node.remove();
      journey.card = null;
      return;
    }
    const land = Math.min(1, t / 0.3);
    card.node.style.opacity = String(Math.min(1, t / 0.12, (HOLD_S - t) / 0.3));
    card.shine.style.transform = `scale(${1.6 - 0.6 * overshoot(land)}) rotate(${(1 - land) * -12}deg)`;
  }

  // ---------------------------------------------------------------- the League

  /**
   * The League, walked into as a player would: its button on the road, then
   * each round's as it comes up, and the ceremony pressed through.
   */
  async function driveLeague(frame) {
    const league = journey.league;
    const t = (frame - league.at) / FPS;
    // The road's panels back, with the way to the League among them; a press
    // on it a moment later.
    if (league.phase === 'show') {
      document.documentElement.dispatchEvent(new MouseEvent('mousemove'));
      fadeChrome(0);
      const button = findButton('.hud button', await line('field.toLeague'));
      if (button) league.target = stageSpot(button);
      if (t >= 2.2) {
        if (!button) return endLeague(frame);
        press(button, frame);
        league.phase = 'inside';
        league.at = frame;
      }
      return;
    }
    if (league.phase === 'enter') {
      if (!clickText('.hud button', [await line('field.toLeague')])) return endLeague(frame);
      league.phase = 'inside';
      league.at = frame;
      return;
    }
    // Still on a button just pressed, for the press to be seen.
    league.target = league.pressedAt !== undefined && frame - league.pressedAt < 0.6 * FPS ? league.pressedSpot : null;
    const hall = document.querySelector('.league-screen');
    const battling = Boolean(document.querySelector('.battle-screen'));
    const ceremony = /** @type {HTMLElement | null} */ (document.querySelector('.fame-screen'));
    if (hall || battling || ceremony) league.seen = true;
    if (ceremony && frame - (league.pressed ?? 0) > 2.6 * FPS) {
      ceremony.click();
      league.pressed = frame;
    } else if (hall && !battling && !ceremony) {
      // The next round, once the hall has been back for a second (a moment
      // longer the first time, to see where the companion has come).
      if (league.hallSince === undefined || league.hallSince < 0) league.hallSince = frame;
      const wait = league.rounds ? 1 : 1.8;
      const next = /** @type {HTMLButtonElement | null} */ (document.querySelector('.league-actions button.primary'));
      // Upright, the camera goes to the button for the last moment before it is pressed.
      if (next && frame - league.hallSince > (wait - 0.6) * FPS) league.target = stageSpot(next);
      if (next && !next.disabled && frame - league.hallSince > wait * FPS) {
        league.pressedAt = frame;
        league.pressedSpot = stageSpot(next);
        press(next, frame);
        league.pressed = frame;
        league.rounds = (league.rounds ?? 0) + 1;
        league.hallSince = -1;
      }
    } else {
      league.hallSince = -1;
    }
    if ((league.seen && roadClear()) || (!league.seen && t > 6)) endLeague(frame);
  }

  /** A button that says a thing. */
  function findButton(selector, text) {
    return /** @type {HTMLElement | undefined} */ ([...document.querySelectorAll(selector)].find((node) => (node.textContent || '').includes(text)));
  }

  /** Where a node of the game's picture is, as shares of the picture across and down. */
  function stageSpot(node) {
    let x = node.offsetWidth / 2;
    let y = node.offsetHeight / 2;
    for (let at = node; at && at !== stage(); at = /** @type {HTMLElement} */ (at.offsetParent)) {
      x += at.offsetLeft;
      y += at.offsetTop;
    }
    return { x: x / 480, y: y / 270 };
  }

  /** Press a button as a pointer would: a ring where it lands, then the click. */
  function press(button, frame) {
    const ring = document.createElement('div');
    ring.className = 'click-ripple';
    // On the button itself, so it goes wherever the button has been put.
    if (getComputedStyle(button).position === 'static') button.style.position = 'relative';
    Object.assign(ring.style, { left: '50%', top: '50%', animation: 'none', zIndex: '60' });
    button.append(ring);
    journey.ripple = { ring, at: frame, button, clicked: false };
  }

  /** The ring spreading and fading, on the film's own clock. */
  function drawRipple(frame) {
    const ripple = journey.ripple;
    if (!ripple) return;
    const t = (frame - ripple.at) / (0.45 * FPS);
    if (!ripple.clicked && t >= 0.5) {
      ripple.clicked = true;
      ripple.ring.remove();
      ripple.button.click();
      journey.ripple = null;
      return;
    }
    ripple.ring.style.transform = `scale(${0.35 + 1.6 * t})`;
    ripple.ring.style.opacity = String(0.95 * (1 - t * 0.6));
  }

  function endLeague(frame) {
    journey.league = null;
    const entry = { kind: 'league', filmed: true, champion: Boolean(session().champion) };
    journey.log.push(entry);
    console.log('league: ' + JSON.stringify(entry));
    journey.lastKind = 'league';
    // A day with the League in it is that day's film, whatever else was to come;
    // a scripted reel goes on to its next step.
    if (journey.plan) journey.done++;
    else journey.done = journey.events;
    afterJourneyEvent(frame);
  }

  /*
   * What makes a day of the serial more than a road: a word or two that pops
   * up as something happens — who it is up against, the win, a level, an
   * evolution, a catch, a find — a line under the day's number saying where
   * the companion is and at what level, and a card as the day walks out
   * saying how it went and that the next one comes tomorrow.
   */
  /**
   * Off: the owner wants the serial to be the game and nothing said over it
   * (2026-11-18) — no callouts, no status line, no closing card. Kept for a
   * cut that may want them.
   */
  const SERIAL_EXTRAS = false;
  const callouts = { queue: /** @type {any[]} */ ([]), shown: /** @type {any} */ (null), node: /** @type {HTMLElement | null} */ (null), big: null, small: null };
  /** The game's music cues by what they are for, for `onSound`. */
  let cueKind = /** @type {Record<string, string>} */ ({});

  const outline = (width, colour) => [...Array(16)].map((_, i) => {
    const angle = (i / 16) * Math.PI * 2;
    return `${(Math.cos(angle) * width).toFixed(1)}px ${(Math.sin(angle) * width).toFixed(1)}px 0 ${colour}`;
  }).join(', ');

  /** Queue a callout: a big line and a small one, centred at a share of the phone's height. */
  function callout(big, small = '', at = 0.5) {
    if (!journey.filming || journey.plan || !callouts.node) return;
    callouts.queue.push({ big, small, at });
  }

  function makeCallouts() {
    const node = document.createElement('div');
    Object.assign(node.style, {
      position: 'absolute', left: '0', right: '0', zIndex: '145', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '6px',
      fontFamily: "'Segoe UI Black', 'Malgun Gothic', sans-serif", fontWeight: '900', lineHeight: '1', whiteSpace: 'nowrap', pointerEvents: 'none', opacity: '0',
    });
    const big = document.createElement('div');
    Object.assign(big.style, { fontSize: '64px', color: LOGO.yellow, textShadow: `${outline(5, LOGO.blue)}, 0 7px 0 ${LOGO.navy}` });
    const small = document.createElement('div');
    Object.assign(small.style, { fontSize: '24px', color: '#fff', letterSpacing: '0.03em', textShadow: outline(3, LOGO.blue) });
    node.append(big, small);
    phone.append(node);
    Object.assign(callouts, { node, big, small });
  }

  /** The callout on screen, popping in and out; the next in the queue once it has gone. */
  function drawCallouts(frame) {
    if (!callouts.node) return;
    const HOLD_S = 1.5;
    if (!callouts.shown && callouts.queue.length) {
      callouts.shown = { ...callouts.queue.shift(), from: frame };
      callouts.big.textContent = callouts.shown.big;
      callouts.small.textContent = callouts.shown.small;
      callouts.small.style.display = callouts.shown.small ? 'block' : 'none';
      // As large as fits across.
      let size = 64;
      callouts.big.style.fontSize = `${size}px`;
      while (callouts.big.offsetWidth > PHONE.width - 40 && size > 28) callouts.big.style.fontSize = `${(size -= 4)}px`;
    }
    const shown = callouts.shown;
    if (!shown) return;
    const t = (frame - shown.from) / FPS;
    if (t >= HOLD_S) {
      callouts.shown = null;
      callouts.node.style.opacity = '0';
      return;
    }
    callouts.node.style.top = `${shown.at * PHONE.height - callouts.node.offsetHeight / 2}px`;
    const land = Math.min(1, t / 0.2);
    callouts.node.style.opacity = String(Math.min(1, t / 0.06, (HOLD_S - t) / 0.2));
    callouts.big.style.transform = `scale(${1.45 - 0.45 * overshoot(land)}) rotate(${-3 * (1 - land) - 1}deg)`;
  }

  /** Callouts for what the game plays: the win, a level, an evolution, a catch, a find. */
  function soundCallout(method, args) {
    if (method !== 'playJingle' || !callouts.node) return;
    const kind = cueKind[args[0]];
    const s = session();
    const pokemonModule = imports['./engine/pokemon.mjs'];
    if (kind === 'victoryWild' || kind === 'victoryTrainer') callout('VICTORY!', '', 0.25);
    else if (kind === 'levelUp' && pokemonModule) callout(`LEVEL ${pokemonModule.levelOf(s.active)}!`, '', 0.25);
    else if (kind === 'evolved') callout('EVOLVED!', '', 0.18);
    else if (kind === 'caught') callout('GOTCHA!', '', 0.2);
    else if (kind === 'obtainBerry') callout('BERRIES!', '', 0.36);
    else if (kind === 'obtainItem' || kind === 'obtainTm') callout('ITEM GET!', '', 0.36);
  }

  /** A line under the day's number: who is walking, at what level, and where. */
  async function statusLine() {
    if (!journey.status) return;
    const { speciesOf } = await load('./core/data.mjs');
    const { name: localized } = await load('./core/i18n.mjs');
    const s = session();
    const species = speciesOf(s.active.speciesId);
    const text = `${localized(species?.name, '')} Lv.${(await load('./engine/pokemon.mjs')).levelOf(s.active)} · ${localized(s.area?.name, s.area?.id ?? '')}`.toUpperCase();
    if (journey.status.textContent !== text) journey.status.textContent = text;
  }

  /** The card the day walks out under: how far it came, and that the next day comes tomorrow. */
  async function closingCard() {
    if (journey.card2 || !phone) return;
    const { levelOf } = await load('./engine/pokemon.mjs');
    const s = session();
    const card = document.createElement('div');
    Object.assign(card.style, {
      position: 'absolute', left: '0', right: '0', top: `${PHONE.height * 0.66}px`, zIndex: '146', display: 'flex', flexDirection: 'column', alignItems: 'center',
      gap: '10px', fontFamily: "'Segoe UI Black', 'Malgun Gothic', sans-serif", fontWeight: '900', lineHeight: '1', whiteSpace: 'nowrap', pointerEvents: 'none', opacity: '0',
    });
    const title = document.createElement('div');
    title.textContent = `DAY ${journey.day} CLEAR`;
    Object.assign(title.style, { fontSize: '50px', color: LOGO.yellow, textShadow: `${outline(4.5, LOGO.blue)}, 0 6px 0 ${LOGO.navy}` });
    const line = document.createElement('div');
    const from = journey.startLevel ?? levelOf(s.active);
    const badges = s.badges.length;
    line.textContent = `LV ${from} → ${levelOf(s.active)}  ·  BADGES ${badges}/8`;
    Object.assign(line.style, { fontSize: '26px', color: '#fff', textShadow: outline(3, LOGO.blue) });
    const next = document.createElement('div');
    next.textContent = `DAY ${journey.day + 1} TOMORROW ▶`;
    Object.assign(next.style, { fontSize: '22px', color: LOGO.yellow, textShadow: outline(3, LOGO.navy) });
    card.append(title, line, next);
    phone.append(card);
    journey.card2 = { node: card, title };
  }

  function drawClosingCard(frame) {
    const card = journey.card2;
    if (!card || journey.tail < 0) return;
    const t = (frame - journey.tail) / FPS;
    const land = Math.min(1, t / 0.25);
    card.node.style.opacity = String(Math.min(1, t / 0.15));
    card.title.style.transform = `scale(${1.4 - 0.4 * overshoot(land)})`;
  }

  // ------------------------------------------------------------ what is put over

  /**
   * What a short puts over the picture: the black it fades in from and out
   * to, and for a day of the serial "DAY 12 / OF BECOMING CHAMPION" across
   * the top as it opens, in the trailer's lettering.
   *
   * @param {boolean} labelled
   */
  function layOver(labelled) {
    const outline = (width, colour) => [...Array(16)].map((_, i) => {
      const angle = (i / 16) * Math.PI * 2;
      return `${(Math.cos(angle) * width).toFixed(1)}px ${(Math.sin(angle) * width).toFixed(1)}px 0 ${colour}`;
    }).join(', ');
    const node = document.createElement('div');
    Object.assign(node.style, {
      // Low enough to be inside the profile grid's picture of the reel, which
      // is its middle three quarters (3:4 of a 9:16 frame): the opening
      // moments are the serial's cover.
      position: 'absolute', left: '0', right: '0', top: `${PHONE.height * 0.135}px`, zIndex: '150', display: 'flex', flexDirection: 'column',
      alignItems: 'center', gap: '12px', fontFamily: "'Segoe UI Black', 'Malgun Gothic', sans-serif", fontWeight: '900', lineHeight: '1',
      pointerEvents: 'none', whiteSpace: 'nowrap',
    });
    const big = document.createElement('div');
    big.textContent = `DAY ${journey.day}`;
    // Letters a little closer (user, 2026-12-02: "글자간 간격을 조금 붙여보자").
    Object.assign(big.style, { fontSize: '92px', letterSpacing: '-0.02em', color: LOGO.yellow, textShadow: `${outline(6.5, LOGO.blue)}, 0 9px 0 ${LOGO.navy}` });
    const small = document.createElement('div');
    small.textContent = 'OF BECOMING CHAMPION';
    Object.assign(small.style, { fontSize: '30px', letterSpacing: '0.01em', color: '#fff', textShadow: outline(3.5, LOGO.blue) });
    node.append(big, small);
    if (labelled && SERIAL_EXTRAS) {
      // Who is walking, at what level, and where — kept up to date as it changes.
      const status = document.createElement('div');
      Object.assign(status.style, { fontSize: '20px', letterSpacing: '0.03em', color: '#fff', marginTop: '4px', textShadow: outline(2.5, LOGO.navy) });
      node.append(status);
      journey.status = status;
      makeCallouts();
    }
    if (labelled) {
      phone.append(node);
      journey.label = node;
      // And for the rest of the day, small in the top right corner — clear of
      // the wild one's nameplate, which runs along the top left in a fight.
      const dock = document.createElement('div');
      Object.assign(dock.style, {
        position: 'absolute', right: '16px', top: '16px', zIndex: '150', display: 'flex', flexDirection: 'column', alignItems: 'flex-end',
        gap: '5px', fontFamily: "'Segoe UI Black', 'Malgun Gothic', sans-serif", fontWeight: '900', lineHeight: '1', pointerEvents: 'none',
        whiteSpace: 'nowrap', textAlign: 'right', opacity: '0',
      });
      const day = document.createElement('div');
      day.textContent = `DAY ${journey.day}`;
      Object.assign(day.style, { fontSize: '36px', color: LOGO.yellow, textShadow: `${outline(3.5, LOGO.blue)}, 0 4px 0 ${LOGO.navy}` });
      const under = document.createElement('div');
      under.innerHTML = 'OF BECOMING<br>CHAMPION';
      Object.assign(under.style, { fontSize: '13px', letterSpacing: '0.04em', lineHeight: '1.15', color: '#fff', textShadow: outline(2, LOGO.blue) });
      dock.append(day, under);
      // Not used: the large label stays up instead (see `drawOver`).
      void dock;
    }
    // The League's buttons are seen in a short, as the challenge goes on.
    {
      const sheet = [...document.styleSheets].find((entry) => entry.href?.endsWith('styles.css')) ?? document.styleSheets[0];
      sheet.insertRule('body.trailer-upright .league-screen .league-actions { visibility: visible; }', sheet.cssRules.length);
    }
    const veil = document.createElement('div');
    Object.assign(veil.style, { position: phone ? 'absolute' : 'fixed', inset: '0', zIndex: '200', background: '#000', pointerEvents: 'none' });
    (phone ?? document.body).append(veil);
    journey.veil = veil;
    // The menus the film presses its way through are not part of it.
    const sheet = [...document.styleSheets].find((entry) => entry.href?.endsWith('styles.css')) ?? document.styleSheets[0];
    sheet.insertRule('body.short-quiet .modal { visibility: hidden; }', sheet.cssRules.length);
  }

  /** Whether the road has begun to shut for a crossing into another area. */
  const crossingShut = () => [...document.querySelectorAll('.field-shut')].some((band) => band.offsetHeight > 0);

  /**
   * Whether what the companion found is being, or is about to be, held up
   * over its head, where the day's number would cover it: from just before
   * the picking ends until it is put away (user, 2026-11-27).
   */
  function holdingUp() {
    const standing = app().scene?.standing ?? null;
    if (!standing || (standing.kind !== 'ball' && standing.kind !== 'berry')) return false;
    return standing.phase === 'show' || (standing.phase === 'gather' && standing.timer <= LABEL_FADE_S * 1000);
  }

  /** The day's number for its first moments, and the film's way in from black and out to it. */
  function drawOver(frame) {
    const t = frameNumber / FPS;
    // The day's number, large, for as long as the road is what is seen: it
    // goes as a fight, an evolution, a catch or the League opens over the
    // road, so as not to sit on them, and comes back once the road is back.
    if (journey.label) {
      const covered = Boolean(document.querySelector('.battle-screen, .evolution-screen, .capture-screen, .league-screen, .fame-screen, .inventory-screen'));
      // Once a fight has been on film the label stays down for the rest of the day (user, 2026-12-02: "전투 후에 데이9 자막은 빼버리고").
      if (journey.filming && document.querySelector('.battle-screen')) journey.labelDone = true;
      // Gone before the bag a machine is taught in, which the film cuts to.
      const wanted = journey.filming && !covered && !journey.teaching && !journey.labelDone && !holdingUp() ? 1 : 0;
      const step = 1 / (LABEL_FADE_S * FPS);
      // Up and waiting while a left-out event is off the film, so the film comes back to it whole.
      if (journey.leaving !== undefined) journey.labelLevel = journey.labelDone ? 0 : 1;
      else journey.labelLevel = wanted > (journey.labelLevel ?? 0)
        ? Math.min(wanted, (journey.labelLevel ?? 0) + step)
        : Math.max(wanted, (journey.labelLevel ?? 0) - step);
      journey.label.style.opacity = String(Math.min(journey.labelLevel, t / 0.15));
    }
    let dark = Math.max(0, 1 - t / FADE_IN_S, journey.sceneDark ?? 0);
    if (journey.tail >= 0) dark = Math.max(dark, 1 - (tailSeconds() - (frame - journey.tail) / FPS) / fadeOutSeconds());
    if (journey.veil) journey.veil.style.opacity = String(Math.min(1, Math.max(0, dark)));
  }

  /** The day opening on the choice of a first partner: the three balls, one looked at, and taken. */
  const STARTER_SHOT = {
    name: 'starter',
    seconds: 3,
    async begin() {
      document.getElementById('dragframe').style.display = 'none';
      stage().style.boxShadow = 'none';
      stage().style.borderRadius = '0';
      // The whole of the screen's middle rather than the road's close-up: the
      // three balls are wider than that. What shows above and below it is
      // the screen's own sky carried on.
      placeStage(120, 128, 1.5);
      // The line over the balls is as wide as the game's window, and the way
      // back is not the film's: the one folded to the phone, the other left out.
      const prompt = /** @type {HTMLElement | null} */ (document.querySelector('.starter-caption'));
      if (prompt) Object.assign(prompt.style, { maxWidth: '168px', margin: '0 auto' });
      const back = /** @type {HTMLElement | null} */ (document.querySelector('.starter-back'));
      if (back) back.style.visibility = 'hidden';
      film.style.background = 'linear-gradient(180deg, #2b3448 0%, #2b3448 14%, #151a26 86%, #151a26 100%)';
      audioLog.push({ t: 0, method: 'playMusic', args: [app().audio.wanted ?? null] });
      drawOver(0);
    },
    before(frame, frames) {
      drawOver(frame);
      const pick = /** @type {HTMLElement | undefined} */ ([...document.querySelectorAll('.starter-pick')].find((node) => {
        const alt = node.querySelector('img')?.getAttribute('alt') ?? '';
        return alt.toLowerCase() === journey.starter.toLowerCase() || alt === STARTER_NAMES[journey.starter.toLowerCase()];
      }));
      if (!pick) return;
      // Looked at, taken, and said yes to as the shutter closes on it.
      if (frame === Math.round(0.5 * FPS)) pick.dispatchEvent(new MouseEvent('mouseenter'));
      if (frame === Math.round(1.6 * FPS)) pick.click();
      if (frame === frames - 2) {
        const yes = /** @type {HTMLElement | null} */ (document.querySelector('.modal .actions button'));
        yes?.click();
      }
    },
    pan: () => 0.5,
    tilt: () => 0.5,
  };
  /** The starters by their Korean names, for a film shot in Korean. */
  const STARTER_NAMES = { bulbasaur: '이상해씨', charmander: '파이리', squirtle: '꼬부기' };

  const EPISODE_SHOT = {
    name: 'episode',
    // The most it may run, off camera included: it ends itself.
    seconds: 1800,
    open: true,
    crops: ENCOUNTER_CROPS,
    async begin() {
      // A run just begun on the starter's screen takes a moment to be there.
      for (let i = 0; i < 100 && !session(); i++) await settle(50);
      // The game's toasts are its own words for what happens on camera, and
      // stay: only those of what happened off it are taken down (see `before`).
      await settle(300);
      closeAll();
      const s = session();
      if (!journey.resume) {
        s.rng.seed = encounter.seed >>> 0;
        await pokemonArt([s.active.speciesId]);
      }
      // No event of the game's own choosing: the day asks for each.
      s.eventTimer = 1e9;
      clock.hour = journey.scene?.hour ?? JOURNEY_HOURS[(journey.day - 1) % JOURNEY_HOURS.length];
      document.getElementById('dragframe').style.display = 'none';
      stage().style.boxShadow = 'none';
      stage().style.borderRadius = '0';
      if (film) film.style.background = '';
      smooth(false);
      placeStage(0, 0, frameWidth() / 480);
      await preload(['items/poke-ball.png']);
      // The road walks once its picture has come in, which takes real time
      // rather than the film's: given a moment, and walked a little way on —
      // unless the film has been on it since the desktop.
      if (!journey.intro) {
        await settle(800);
        await preroll(3000);
      }
      app().dismissToast();
      // The road's music, from the first frame when the film opens on the
      // desktop: the companion's window is already walking that road there.
      audioLog.push({ t: journey.intro ? 0 : frameNumber / FPS, method: 'playMusic', args: [s.area?.music ?? null] });
      turnLog = true;
      onTurn = journeyTurn;
      if (!journey.plan) {
        const { gameData } = await load('./core/data.mjs');
        await load('./engine/pokemon.mjs');
        cueKind = Object.fromEntries(Object.entries(gameData().bgm?.cues ?? {}).map(([key, name]) => [name, key]));
        if (SERIAL_EXTRAS) onSound = soundCallout;
        journey.startLevel = (await load('./engine/pokemon.mjs')).levelOf(s.active);
      }
      journey.badges = s.badges.length;
    },
    async before(frame) {
      // A left-out event comes back on the film as the road starts to cross
      // into the next area, so the crossing is seen whole, shutting and opening.
      if (journey.leaving !== undefined && (crossingShut() > 0 || session().area?.id !== journey.leaving)) journey.leaving = undefined;
      // What the game says of a stretch off camera is not left for the film to pick up.
      if (!journey.filming || (journey.cut && !journey.roadCut) || journey.dark || journey.leaving !== undefined) app().dismissToast();
      // The road's panels away, but for the moment the League's button is pressed.
      if (journey.league?.phase !== 'show') fadeChrome(1);
      drawOver(frame);
      const s = session();

      // The shutter an event of the kind just shown happens behind.
      const { way, at } = journey.shutter;
      if (way > 0) {
        manualShut = Math.min(1, (frame - at) / 12);
        if (manualShut >= 1) journey.dark = true;
      } else if (way < 0) {
        manualShut = Math.max(0, 1 - (frame - at) / 14);
        if (manualShut <= 0) journey.shutter = { way: 0, at: frame };
      }

      const battling = Boolean(document.querySelector('.battle-screen'));
      if (battling && journey.current) journey.current.fought = true;
      if (battling && journey.fightFilm < 0) journey.fightFilm = frameNumber;
      if (!battling) {
        journey.fightFilm = -1;
        journey.cut = false;
      }
      // A long event on the road: its start, and then — with the same flash
      // a fight's cut has — what it came to, the game's word on it.
      // A script's berry tree or ball hurried on film to its step's `gatherMs`; the game is not changed.
      if (journey.plan && journey.current?.step?.gatherMs && journey.running) {
        const standing = app().scene?.standing ?? null;
        if (standing?.kind === journey.current.step.kind && standing.phase === 'approach' && !standing.hurried) {
          standing.hurried = true;
          standing.phaseDuration = Math.min(standing.phaseDuration ?? Infinity, journey.current.step.gatherMs);
        }
      }
      if (!journey.plan) {
        const opened = Boolean(document.querySelector('.evolution-screen, .capture-screen, .league-screen'));
        const told = !document.getElementById('toast')?.hidden;
        const standing = app().scene?.standing ?? null;
        const filmedHere = journey.filming && !journey.away && journey.running;
        // The stay inside a Center: the shut door, and then the door opening.
        const inside = standing?.kind === 'heal' && Boolean(standing.beat?.heal);
        if (standing?.kind === 'heal' && journey.current) journey.current.center = true;
        if (!inside) journey.insideAt = null;
        else if (journey.insideAt == null) journey.insideAt = frame;
        if (filmedHere && standing) {
          // A ball on the road put down at the edge of the picture; a berry
          // tree just past it, so it is seen coming in rather than flashed to
          // (user, 2026-11-22).
          if ((standing.kind === 'ball' || standing.kind === 'berry') && standing.phase === 'approach' && !standing.edged) {
            standing.edged = true;
            const past = standing.kind === 'berry' ? Math.ceil((standing.prop?.sprite?.meta?.width ?? 32) / 2) : 0;
            standing.worldX = Math.min(standing.worldX, app().scene.offset + BALL_EDGE_AHEAD + past);
            standing.phaseDuration = Math.min(standing.phaseDuration ?? Infinity, GATHER_FILMED_MS[standing.kind]);
          }
          // The day's first event a fight: its Pokémon or trainer put just past
          // the picture's right edge too, so the film has a Pokémon in its
          // first seconds rather than a long walk up to it (user, 2026-12-09).
          if ((standing.kind === 'wild' || standing.kind === 'trainer') && standing.phase === 'approach' && !standing.edged && journey.done === 0) {
            standing.edged = true;
            const past = Math.ceil((standing.prop?.sprite?.meta?.width ?? 48) / 2);
            standing.worldX = Math.min(standing.worldX, app().scene.offset + BALL_EDGE_AHEAD + past);
          }
          // Out of the Center and the building gone past the picture's left
          // edge: the walk past it is over, and the road free for what is next.
          const width = standing.prop?.sprite?.meta?.width ?? 64;
          if (standing.kind === 'heal' && standing.phase === 'passing' && standing.timer > 0 && standing.worldX + width < app().scene.offset - 30) standing.timer = 0;
        }
        const over = journey.roadCut === 'center' ? !inside : told || battling || opened || !journey.running || roadClear();
        if (journey.roadCut && over) {
          journey.roadCut = false;
          journey.roadCutDone = true;
          // Whatever comes next is filmed from its start: a fight's own cut is its own business.
          journey.cut = false;
          flashLeft = FLASH_FRAMES;
        } else if (!journey.roadCut && !journey.roadCutDone && filmedHere && !battling && !opened) {
          // A Center's stay is cut to the door opening; a berry tree and a find
          // on the road are filmed whole, walked up to from the edge of the picture.
          if (inside && (frame - journey.insideAt) / FPS >= CENTER_INSIDE_S) journey.roadCut = 'center';
        }
        if (journey.roadCut) journey.cut = true;
      }
      if (document.querySelector('.evolution-screen') && journey.current) journey.current.evolved = true;
      // A wild one's fighting art, before the fight opens on it.
      if (journey.running && s.lastWildSpecies && journey.current.wild !== s.lastWildSpecies) {
        journey.current.wild = s.lastWildSpecies;
        if (journey.filming && !journey.dark) await pokemonArt([s.active.speciesId, s.lastWildSpecies], true);
      }
      // A badge just won, held up — if the camera is there to see it.
      if (s.badges.length > journey.badges) {
        journey.badges = s.badges.length;
        if (journey.filming && !journey.dark) await showBadge(s.badges[s.badges.length - 1], frame);
      }
      drawBadge(frame);
      drawRipple(frame);
      drawCallouts(frame);
      if (!journey.plan) await statusLine();
      drawClosingCard(frame);

      if (journey.transition) return driveTransition(frame);
      if (journey.capture) return driveCapture(frame);
      if (journey.teaching) return driveTeach(frame);
      if (journey.league) return driveLeague(frame);

      const clear = roadClear();
      if (journey.running) {
        // The film's last event over, and only a crossing to come: it ends here, before the road shuts.
        const lastOnFilm = journey.seen && journey.filming && !journey.away && !journey.plan && !journey.capture && (journey.done + 1 >= journey.events || (journey.endAfter ? journey.done + 1 >= journey.endAfter : false)) && onlyCrossingDue();
        if (!clear && !lastOnFilm) {
          if (!journey.seen) {
            journey.seen = true;
            journey.heldAt = frame;
            eventTakesHold(frame);
          }
        } else if (journey.seen) await finishJourneyEvent(frame);
        // Rolled and nothing came of it: asked for again.
        else if (frame - journey.since > 20 * FPS) {
          journey.since = frame;
          s.eventTimer = 0;
        }
      }
      if (journey.running || journey.over || journey.capture || journey.teaching) return;
      // The walk on after the last event filmed, and then the camera is off, whether or not the road is still busy.
      if (journey.tail >= 0) {
        if (frame - journey.tail < Math.round(tailSeconds() * FPS)) return;
        journey.tail = -1;
        journey.filming = false;
        // The camera is off for the rest of the day: nothing of the fights to come is laid out.
        showPanels(null);
        dropBattleHud();
      }
      if (!clear) return;
      if (journey.done >= journey.events) {
        journey.final = JSON.stringify(s.toSave());
        journey.over = true;
        return;
      }
      // A day of the serial walks a while before anything happens.
      if (!journey.plan && journey.done === 0 && frame < Math.round(FIRST_EVENT_AFTER_S * FPS)) return;
      // And a while between one event and the next, while the camera is on.
      if (!journey.plan && journey.filming && journey.done > 0 && journey.endedAt >= 0 && frame - journey.endedAt < Math.round(eventGap() * FPS)) return;
      // A script's step may ask for a walk before it.
      if (journey.plan && journey.done > 0 && journey.endedAt >= 0 && frame - journey.endedAt < Math.round((journey.plan[journey.done]?.walkBefore ?? 0) * FPS)) return;
      // Strong enough, and the badges in hand: the League instead of the road's next event.
      if (!journey.plan && journey.filming && !journey.away && !journey.leagueTried && !s.champion && s.badges.length >= 8 && (await levelNow()) >= LEAGUE_LEVEL) {
        journey.leagueTried = true;
        journey.league = { phase: 'enter', at: frame, seen: false };
        return;
      }
      await startJourneyEvent(frame);
    },
    // As the encounter has it: the road while the screen flashes, the fight
    // cut in two with the game's panels over it — and an evolution or a
    // capture, which open over the road, as the whole picture again.
    panels(frame) {
      const evolving = Boolean(document.querySelector('.evolution-screen'));
      const catching = Boolean(document.querySelector('.capture-screen'));
      const fighting = Boolean(document.querySelector('.battle-screen')) && !evolving;
      if (fighting && journey.fight < 0) journey.fight = frame;
      if (!fighting) {
        journey.fight = -1;
        journey.calledFight = false;
      }
      const into = fighting ? (frame - journey.fight) / FPS - ENCOUNTER_SHUT_S : -1;
      if (panels.node) panels.node.style.background = into < 0.45 ? '#05070c' : '#f4f4f0';
      if (fighting && into >= 0) {
        liftBattleHud();
        seatPlayerPlate();
        // Upright only: landscape, the battle screen's own panels are on it.
        if (encounter.hud) {
          encounter.hud.style.display = 'block';
          encounter.hud.style.opacity = String(Math.min(1, Math.max(0, (into - 0.25) / 0.2)));
        }
        // Who it is against, in the lower half while it is still empty.
        if (SERIAL_EXTRAS && !journey.calledFight && into >= 0.3) {
          journey.calledFight = true;
          const s = session();
          const opening = document.querySelector('.battle-message')?.textContent ?? '';
          const wild = s.events.recent?.[0] === 'wild';
          const name = (opening.match(/^A wild (.+) appeared!$/) ?? [])[1];
          callout(wild && name ? `WILD ${name.toUpperCase()}!` : /^Gym Leader/.test(opening) ? 'GYM BATTLE!' : 'TRAINER BATTLE!', '', 0.74);
        }
      } else if (evolving) {
        liftEvolutionLine();
        // The new shape, once the flash it comes out of has faded (see the evolution scene's timings).
        if (journey.plan && !journey.evolutionCover && journey.filming) {
          journey.evolutionCover = true;
          journey.coverAt = frameNumber / FPS + 8.4;
        }
      } else if (catching) {
        liftCaptureHud();
      } else if (!document.getElementById('toast')?.hidden) {
        // The game's word on what has just happened, where the phone's picture shows it.
        liftToast();
      } else {
        dropBattleHud();
      }
      return fighting && into >= 0 ? 'split' : null;
    },
    // On the companion on the road; on the middle of the picture for what opens over it.
    pan: () => (journey.league?.target ? journey.league.target.x : document.querySelector('.evolution-screen, .capture-screen, .league-screen, .fame-screen') ? 0.5 : PICKING_FOCUS.x),
    tilt: () => (journey.league?.target ? journey.league.target.y : document.querySelector('.evolution-screen') ? 0.62 : document.querySelector('.capture-screen') ? 0.47 : document.querySelector('.league-screen, .fame-screen') ? 0.5 : PICKING_FOCUS.y),
    look: () => (document.querySelector('.capture-screen') ? CAPTURE_LOOK : LOOK),
    skip: () => !journey.filming || journey.cut || journey.dark || journey.leaving !== undefined,
    over: () => journey.over,
  };

  /*
   * Stand-alone reels, between the days of the serial: a moment or two of the
   * game with a companion and a road of their own, scripted rather than
   * rolled — a ball found and a Pokémon caught with it, a shiny one met, an
   * evolution, a gym and its badge, a quiet stretch of road. Who and where
   * follow from the seed, so each is a different reel every time. With
   * `intro` it opens as the trailer does, on the companion's window in the
   * corner of a desktop, and comes in on it.
   */
  /** Companions, from every generation: the first of a line, grown to the reel's level where it says so. */
  const MOMENT_COMPANIONS = [
    25, 133, 1, 4, 7, 152, 155, 158, 252, 255, 258, 387, 390, 393, 495, 498, 501, 650, 653, 656, 722, 725, 728, 810, 813, 816,
    906, 909, 912, 447, 175, 280, 371, 443, 610, 633, 744, 778, 885, 92, 147, 246, 37, 58, 39, 52, 54, 63, 129, 143, 359, 403,
  ];
  /** Who evolves, and the level it is at the moment before. */
  const MOMENT_EVOLVERS = [
    [4, 15], [1, 15], [7, 15], [152, 15], [155, 13], [158, 17], [252, 15], [255, 15], [258, 15], [387, 17], [390, 13], [393, 15],
    [495, 16], [498, 16], [501, 16], [650, 15], [653, 15], [656, 15], [722, 16], [725, 16], [728, 16], [810, 15], [813, 15],
    [816, 15], [906, 15], [909, 15], [912, 15], [92, 24], [280, 19], [403, 14], [147, 29], [443, 23], [610, 37], [633, 49],
    [246, 29], [371, 29], [744, 24], [129, 19], [63, 15], [374, 19], [436, 32], [602, 38],
  ];

  /**
   * Other balls and the catching berries in the capture screen's tray, there to be seen and not used
   * (user, 2026-12-03); the throws stay Ultra Balls, as they were when the Ultra Ball was the likeliest.
   */
  const SHOWN_TRAY = { 'great-ball': 3, 'timer-ball': 2, 'silver-razz-berry': 2, 'golden-razz-berry': 1 };
  const ULTRA_ONLY = ['ultra-ball', 'ultra-ball', 'ultra-ball', 'ultra-ball', 'ultra-ball'];

  /** The everyday Pokémon of the first routes, for a fight the companion is to win. */
  const ROUTE_REGULARS = [16, 19, 10, 13, 161, 163, 261, 263, 265, 396, 399, 506, 504, 519, 659, 661, 731, 734, 819, 821, 831, 915, 921];

  /**
   * A stand-alone reel's script. Its companion, its road and whoever it meets
   * come from its own dice, so the reels made one after another (seeds a few
   * apart) are not the same few Pokémon going round.
   */
  function momentPlan(name, seed) {
    const dice = { s: (seed * 2654435761) >>> 0 };
    const roll = (n) => {
      dice.s = (dice.s + 0x6d2b79f5) >>> 0;
      let t = dice.s;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return (((t ^ (t >>> 14)) >>> 0) / 4294967296) * n | 0;
    };
    const pick = (list) => list[roll(list.length)];
    const [road, hour] = pick(ROADS);
    const companion = pick(MOMENT_COMPANIONS);
    // One worth the ball, and not the companion's own kind.
    const catches = [...FAVOURITES].filter((id) => id !== companion);
    const caught = pick(catches);
    switch (name) {
      // One moment each, at the game's pace: the walk up to it, it, and the walk on.
      case 'catch':
        return { scene: { companion, level: 18, grown: true, road, hour, bag: SHOWN_TRAY }, steps: [{ kind: 'wild', species: caught, catch: true, balls: ULTRA_ONLY }] };
      case 'shiny':
        return { scene: { companion, level: 20, grown: true, road, hour, bag: SHOWN_TRAY }, steps: [{ kind: 'wild', species: caught, shiny: true, catch: true, balls: ULTRA_ONLY }] };
      case 'evolve': {
        const [species, level] = pick(MOMENT_EVOLVERS);
        return { scene: { companion: species, level, almost: true, road, hour }, steps: [{ kind: 'wild', species: pick(ROUTE_REGULARS) }] };
      }
      case 'gym':
        // Two badges held, so the leader's team stands at 26-30 against a level 33
        // companion: a fight with blows traded, not one-hit knockouts of a level 10 team.
        return { scene: { companion, level: 33, grown: true, road, hour, badges: ['rock', 'normal'] }, steps: [{ kind: 'leader', opening: 26 }] };
      case 'trainer':
        // A road trainer, not a leader, met on the companion's way (user,
        // 2026-12-06: one with two Pokémon; the game decides the party, so a
        // seed is picked by `--dry` for a pair). Past level 17 a road trainer
        // brings one or two.
        return { scene: { companion, level: 30, grown: true, road, hour }, steps: [{ kind: 'trainer', opening: 26 }] };
      case 'showcase': {
        // Charmander, Charmeleon and Charizard each at a gym of its own; the
        // League walked into and won, to the Hall of Fame; and three catches —
        // an Emolga at the first Ultra Ball, a Tyranitar out of two Ultra
        // Balls and into a Timer Ball, an Arceus in a Master Ball.
        const all = ['rock', 'fighting', 'electric', 'fire', 'normal', 'flying', 'psychic', 'water'];
        const catcher = { companion: 6, level: 70, champion: true, badges: all, bag: { 'ultra-ball': 5, 'timer-ball': 2, 'master-ball': 1 } };
        return {
          scene: { companion: 4, level: 15, road: 'route101', hour: 11, badges: [], champion: false },
          steps: [
            { kind: 'leader', leader: 'grass-erika' },
            { kind: 'scene', companion: 5, level: 34, road: 'route119', hour: 15, badges: ['grass', 'rock'], champion: false },
            { kind: 'leader', leader: 'ice-pryce' },
            { kind: 'scene', companion: 6, level: 70, road: 'route111', hour: 17, badges: ['grass', 'rock', 'ice', 'water', 'electric'], champion: false, trained: { moves: ['flamethrower', 'air-slash', 'dragon-pulse', 'slash'], item: 'leftovers' } },
            { kind: 'leader', leader: 'fighting-bea' },
            { kind: 'scene', companion: 6, level: 100, road: 'route103', hour: 13, badges: all, champion: false, trained: { moves: ['flamethrower', 'air-slash', 'dragon-pulse', 'focus-blast'], item: 'leftovers' } },
            { kind: 'league' },
            { kind: 'scene', companion: 5, level: 35, champion: false, badges: ['grass', 'rock', 'ice'], bag: catcher.bag, road: 'route110', hour: 12 },
            { kind: 'wild', species: 587, blow: 'flamethrower', catch: true, balls: ['ultra-ball'], outcomes: [true] },
            { kind: 'scene', ...catcher, road: 'meteor-falls', hour: 16 },
            { kind: 'wild', species: 248, blow: 'air-slash', catch: true, balls: ['ultra-ball', 'ultra-ball', 'timer-ball'], outcomes: [false, false, true] },
            { kind: 'scene', ...catcher, road: 'route120', hour: 20 },
            { kind: 'wild', species: 493, blow: 'flamethrower', catch: true, balls: ['master-ball'], outcomes: [true] },
          ],
        };
      }
      case 'road':
      default:
        // The quiet one: no fight, a berry tree and a ball on the way.
        // The berry tree picked for half the game's 10 s on film, and a 2 s walk
        // before the ball (user, 2026-11-24).
        return { scene: { companion, level: 16, grown: true, road, hour }, steps: [{ kind: 'berry', gatherMs: 5000 }, { kind: 'ball', walkBefore: 2 }] };
    }
  }

  /** Put a reel's companion on its road, at its level — one experience point short of the next, for an evolution. */
  async function setTheScene(given = null) {
    const { gameData } = await load('./core/data.mjs');
    const { createPokemon } = await load('./engine/pokemon.mjs');
    const scene = given ?? journey.scene;
    const s = session();
    // As far along its line as its level has it, for a companion met part way through its journey.
    if (scene.grown) scene.companion = (await load('./engine/encounter.mjs')).evolveToLevel(scene.companion, scene.level);
    const companion = await travelWith(scene.companion, scene.level);
    if (scene.almost) companion.experience = createPokemon(s.rng, scene.companion, scene.level + 1, { ivFloor: 20 }).experience - 1;
    // Only the evolution reel evolves: anyone else holds an Everstone, so a
    // level gained in a fight does not turn a catch into an evolution.
    else companion.heldItem = 'everstone';
    // A companion the scene needs to win with, as a player who trained it
    // would have it: every IV at its best, effort where it hits, the moves
    // that cover its weaknesses, and something to hold.
    if (scene.trained) {
      const { setMove, fullyHeal } = await load('./engine/pokemon.mjs');
      for (const stat of Object.keys(companion.ivs ?? {})) companion.ivs[stat] = 31;
      companion.evs = { hp: 252, atk: 0, def: 4, spa: 252, spd: 0, spe: 0 };
      (scene.trained.moves ?? []).forEach((move, index) => setMove(companion, index, move));
      if (scene.trained.item) companion.heldItem = scene.trained.item;
      fullyHeal(companion);
    }
    // The companion's moves set on film only (`--moves power-whip,sludge-bomb`), in order.
    for (const [index, move] of (journey.moves ?? []).entries()) (await load('./engine/pokemon.mjs')).setMove(companion, index, move);
    if (journey.moves?.length && turnLog) console.log('companion moves: ' + companion.moves.map((entry) => entry.move).join(','));
    // A move of the companion's swapped for another on film only (`--swap-move sleep-powder:sludge-bomb`), in the same slot.
    for (const [out, into] of journey.moveSwap ?? []) {
      const slot = companion.moves.findIndex((entry) => entry.move === out);
      if (slot >= 0) (await load('./engine/pokemon.mjs')).setMove(companion, slot, into);
      else console.warn(`--swap-move: the companion does not know ${out}`);
    }
    // Balls good enough to be done in a throw or two.
    s.bag['ultra-ball'] = Math.max(s.bag['ultra-ball'] ?? 0, 5);
    for (const [ball, count] of Object.entries(scene.bag ?? {})) s.bag[ball] = Math.max(s.bag[ball] ?? 0, count);
    // Where the companion stands in its journey: the badges it holds, whether it is Champion.
    if (scene.badges) s.badges = [...scene.badges];
    if (scene.champion !== undefined) s.champion = scene.champion;
    s.leagueRun = null;
    journey.badges = s.badges.length;
    s.tray.length = 0;
    // The new road's picture takes real time to come in.
    await settle(600);
    s.seen.add(scene.companion);
    s.caught.add(scene.companion);
    s.area = gameData().areas.find((entry) => entry.id === scene.road) ?? s.area;
    clock.hour = scene.hour;
    await pokemonArt([scene.companion]);
    await preload([`areas/${scene.road}/${timeKey(scene.hour)}.png`]);
  }

  const momentShots = () => (journey.intro
    ? [TRAILER.find((shot) => shot.name === 'desktop'), TRAILER.find((shot) => shot.name === 'zoom'), EPISODE_SHOT]
    : [EPISODE_SHOT]);

  /** A day's shots: the first day opens on the choice of a partner, and every other on the road. */
  const episodeShots = () => (journey.resume ? [EPISODE_SHOT] : [STARTER_SHOT, { ...EPISODE_SHOT, into: { kind: 'shutter', out: 12, in: 14 } }]);

  // -------------------------------------------------------------- christmas

  /**
   * The Christmas reel: the companion, in the hat drawn for it, comes on an
   * unlit tree at night, lights it with a Thunderbolt used on the road, and
   * steps from foot to foot beside it. Seconds into the film.
   */
  const XMAS = { stop: 5, notice: 5.3, bolt: 7.5, light: 8.6, near: 10.2, dance: 11.2, end: 24.2, ahead: 41, beside: 33 };
  const christmas = { gifts: /** @type {string[]} */ ([]), presents: /** @type {HTMLImageElement[]} */ ([]), flyer: /** @type {string|null} */ (null), bird: /** @type {HTMLImageElement|null} */ (null), costume: /** @type {string|null} */ (null), deep: /** @type {HTMLCanvasElement|null} */ (null), topper: /** @type {string|null} */ (null), lit: 0, star: /** @type {HTMLImageElement|null} */ (null), tree: /** @type {HTMLImageElement|null} */ (null), veil: /** @type {HTMLElement|null} */ (null), drawn: '' };
  const TREE = { height: 57, scale: 2, foot: 28 };
  const BULB_COLOURS = ['#ff5a4d', '#ffd34d', '#5ad1ff', '#ff8ae0', '#8dff6a'];
  /**
   * The ornaments, foot first: the tree's own fruit, as its ripe frame draws
   * it — edge, light, body and shade — hung again about the tree and coloured.
   * [column, row] of the sprite where the fruit's corner goes.
   */
  const FRUIT = [' ## ', '#ox#', '#xs#', ' ## '];
  const BULBS = [[10, 17], [4, 17], [3, 12], [9, 10]]
    .map(([column, row], index) => ({ x: column * 2 - 16, y: row * 2 + 1, colour: ['#ff4a3d', '#ffd23f', '#4fc3ff', '#ff7ad9'][index % 4] }));
  /** @type {Map<string, HTMLCanvasElement>} */
  const fruits = new Map();

  /** The tree's fruit in a colour. */
  function fruitIn(colour) {
    let canvas = fruits.get(colour);
    if (canvas) return canvas;
    canvas = document.createElement('canvas');
    canvas.width = canvas.height = 4;
    const paint = canvas.getContext('2d');
    const layer = (mark, fill, alpha = 1) => {
      paint.globalAlpha = alpha;
      paint.fillStyle = fill;
      FRUIT.forEach((row, y) => [...row].forEach((at, x) => { if (mark.includes(at)) paint.fillRect(x, y, 1, 1); }));
    };
    layer('#', '#103900');
    layer('oxs', colour);
    layer('o', '#ffffff', 0.75);
    layer('s', '#301030', 0.35);
    fruits.set(colour, canvas);
    return canvas;
  }

  /** The road's own Sitrus tree at twice its size, in a deeper green; made once. */
  function deepTree() {
    if (christmas.deep) return christmas.deep;
    const canvas = document.createElement('canvas');
    canvas.width = 16;
    canvas.height = 32;
    const paint = canvas.getContext('2d');
    paint.drawImage(christmas.tree, 64, 0, 16, 32, 0, 0, 16, 32);
    paint.globalCompositeOperation = 'multiply';
    paint.fillStyle = '#4f9a5c';
    // The leaves only: the trunk below them keeps its own brown.
    paint.fillRect(0, 0, 16, 23);
    paint.globalCompositeOperation = 'destination-in';
    paint.drawImage(christmas.tree, 64, 0, 16, 32, 0, 0, 16, 32);
    christmas.deep = canvas;
    return canvas;
  }

  /** The tree with its ornaments and star already on it, grey until it is struck. */
  function drawTree(context, x, ground) {
    if (!christmas.tree) return;
    const top = ground - TREE.height;
    context.imageSmoothingEnabled = false;
    context.drawImage(deepTree(), x - 8 * TREE.scale, ground - (TREE.foot + 1) * TREE.scale, 16 * TREE.scale, 32 * TREE.scale);
  }

  /** The star, upright on the tree's own grid of dots. */
  function drawStar(context, x, y) {
    context.drawImage(christmas.star, x - 8, y - 8, 16, 16);
  }

  /** What shines, over the night: the bulbs lit so far, twinkling, the star last, and the glow of it all. */
  function drawLights(context, x, ground) {
    const top = ground - TREE.height;
    const t = filmTime;
    if (christmas.lit > 0) {
      const glow = context.createRadialGradient(x, top + 32, 4, x, top + 32, 78);
      glow.addColorStop(0, `rgba(255, 214, 120, ${0.2 * christmas.lit})`);
      glow.addColorStop(0.5, `rgba(255, 180, 90, ${0.12 * christmas.lit})`);
      glow.addColorStop(1, 'rgba(255, 170, 80, 0)');
      context.fillStyle = glow;
      context.fillRect(0, 0, 240, 153);
    }
    // The tree over its own glow, in its own green, as it comes alight.
    if (christmas.lit > 0) {
      context.globalAlpha = christmas.lit;
      context.drawImage(deepTree(), x - 8 * TREE.scale, ground - (TREE.foot + 1) * TREE.scale, 16 * TREE.scale, 32 * TREE.scale);
      context.globalAlpha = 1;
    }
    for (const bulb of BULBS) context.drawImage(fruitIn('#7c8084'), x + bulb.x, top + bulb.y, 8, 8);
    if (christmas.star && christmas.lit < 1) {
      context.filter = 'grayscale(1) brightness(0.62)';
      drawStar(context, x, top + 7);
      context.filter = 'none';
    }
    BULBS.forEach((bulb, index) => {
      if (christmas.lit * (BULBS.length + 2) < index + 1) return;
      const bright = (Math.floor(t * 2.4) + index) % 3 !== 0;
      if (bright) {
        const halo = context.createRadialGradient(x + bulb.x + 4, top + bulb.y + 4, 1, x + bulb.x + 4, top + bulb.y + 4, 8);
        halo.addColorStop(0, bulb.colour);
        halo.addColorStop(1, 'rgba(255, 255, 255, 0)');
        context.globalAlpha = 0.4;
        context.fillStyle = halo;
        context.fillRect(x + bulb.x - 5, top + bulb.y - 5, 20, 20);
        context.globalAlpha = 1;
      }
      context.drawImage(fruitIn(bulb.colour), x + bulb.x, top + bulb.y, 8, 8);
      context.globalAlpha = 1;
    });
    if (christmas.lit >= 1 && christmas.star) {
      drawStar(context, x, top + 7);
    }
  }

  /**
   * Three Bombirdier over the tree, a present each in the pouch: which present,
   * where it comes to lie from the tree's middle and how far down the road,
   * and the bar of the dance's song it lands on. Their picture is a strip of
   * three steps of the wing beat, and the front of the pouch alone at the end.
   */
  const FLIGHT = { speed: 48, fall: 0.55, bar: 240 / 182, width: 48, height: 53, beat: [0, 1, 2, 1], bob: [0, 0, -1], pouch: { x: 4.5, y: 17.5 } };
  const DROPS = [
    { gift: 0, to: -11, down: 0, bar: 3, top: 0 },
    { gift: 0, to: 13, down: 0, bar: 4, top: 1 },
    { gift: 1, to: 1, down: 4, bar: 5, top: -1 },
  ];

  function drawDelivery(context, x, ground) {
    if (!christmas.bird) return;
    const t = filmTime;
    const snap = (value) => Math.round(value * 2) / 2;
    context.imageSmoothingEnabled = false;
    // Five dots by five, each as big as the tree's; in the pouch only the top three rows show.
    const present = (drop, centre, top, rows = 5) => context.drawImage(christmas.presents[drop.gift], 0, 0, 5, rows, snap(centre - 5), snap(top), 10, rows * 2);
    for (const drop of DROPS) {
      const lands = XMAS.dance + drop.bar * FLIGHT.bar;
      const lets = lands - FLIGHT.fall;
      // A wing beat to every two beats of the song, each bird on its own step of it.
      const stepAt = (at) => FLIGHT.beat[Math.floor(((at - XMAS.dance) * 4) / (FLIGHT.bar / 2) + drop.bar + 400) % 4];
      const top = (at) => drop.top + FLIGHT.bob[stepAt(at)] / 2;
      const centre = drop.to - FLIGHT.pouch.x + FLIGHT.speed * (t - lets);
      const flying = centre > -90 && centre < 60;
      const bird = (frame, y) => {
        const left = snap(x + centre - FLIGHT.width / 4);
        context.save();
        // The picture looks left; they fly to the right.
        context.translate(left * 2 + FLIGHT.width / 2, 0);
        context.scale(-1, 1);
        context.drawImage(christmas.bird, frame * FLIGHT.width, 0, FLIGHT.width, FLIGHT.height, left, y, FLIGHT.width / 2, FLIGHT.height / 2);
        context.restore();
      };
      if (flying) bird(stepAt(t), drop.top);
      if (t < lets) {
        if (flying) {
          present(drop, x + centre + FLIGHT.pouch.x, top(t) + FLIGHT.pouch.y, 3);
          bird(4, top(t));
        }
        continue;
      }
      // Down in front of the tree, two small bounces, and there it stays.
      const from = top(lets) + FLIGHT.pouch.y;
      const rest = ground + drop.down - 10;
      const since = t - lands;
      const hop = (start, length, high) => (since > start && since < start + length ? 4 * high * ((since - start) / length) * (1 - (since - start) / length) : 0);
      present(drop, x + drop.to, since < 0 ? from + (rest - from) * ((t - lets) / FLIGHT.fall) ** 2 : rest - hop(0, 0.24, 4) - hop(0.24, 0.15, 1.5));
    }
  }

  const CHRISTMAS_SHOT = {
    name: 'christmas',
    seconds: XMAS.end,
    async begin() {
      const { gameData } = await load('./core/data.mjs');
      closeAll();
      await travelWith(25, 30);
      const s = session();
      s.area = gameData().areas.find((entry) => entry.id === 'route103');
      s.eventTimer = 1e9;
      clock.hour = 22;
      document.getElementById('dragframe').style.display = 'none';
      stage().style.boxShadow = 'none';
      stage().style.borderRadius = '0';
      smooth(false);
      placeStage(0, 0, frameWidth() / 480);
      await pokemonArt([25]);
      await preload([`areas/route103/${timeKey(22)}.png`]);
      app().scene.prepareMove('thunderbolt', app());
      await settle(1500);
      await preroll(1500);
      const image = new Image();
      image.src = christmas.costume;
      await image.decode();
      christmas.tree = await (await load('./core/assets.mjs')).loadImage('props/berry-trees/sitrus.png');
      christmas.star = new Image();
      christmas.star.src = christmas.topper;
      await christmas.star.decode();
      christmas.presents = await Promise.all(christmas.gifts.map(async (from) => {
        const picture = new Image();
        picture.src = from;
        await picture.decode();
        return picture;
      }));
      if (christmas.flyer) {
        christmas.bird = new Image();
        christmas.bird.src = christmas.flyer;
        await christmas.bird.decode();
      }
      const scene = app().scene;
      scene.wear(image);
      christmas.lit = 0;
      this.tree = scene.offset + XMAS.ahead + 34 * XMAS.stop;
      this.set = {
        at: this.tree, stop: this.tree - XMAS.ahead, weather: 'snow', key: () => 'tree',
        draw: (context, x, ground) => drawTree(context, x, ground),
        over: (context, x, ground) => { drawLights(context, x, ground); drawDelivery(context, x, ground); },
      };
      scene.dressRoad(this.set);
      christmas.veil = document.createElement('div');
      Object.assign(christmas.veil.style, { position: 'absolute', inset: '0', zIndex: '200', background: '#000', pointerEvents: 'none' });
      (phone ?? document.body).append(christmas.veil);
      await settle(300);
      // The road's music is already playing when the take opens.
      audioLog.push({ t: 0, method: 'playMusic', args: [s.area.music] });
    },
    before(frame) {
      const t = frame / FPS;
      const at = (seconds) => frame === Math.round(seconds * FPS);
      const scene = app().scene;
      app().dismissToast();
      const hud = /** @type {HTMLElement|null} */ (document.querySelector('.hud'));
      if (hud) hud.style.visibility = 'hidden';
      if (at(XMAS.notice)) app().audio.playCry(25);
      if (at(XMAS.bolt)) console.log('thunderbolt: ' + scene.useMove('thunderbolt', app(), { ahead: XMAS.ahead, height: 44 }));
      christmas.lit = Math.min(1, Math.max(0, (t - XMAS.light) / 1.1));
      if (at(XMAS.near)) this.set.stop = this.tree - XMAS.beside;
      // The song's first beat comes 0.18 s after it is asked for: the first step is on it.
      if (at(XMAS.dance - 0.18)) app().audio.playMusic('mus_game_corner', { match: session().area.music });
      if (at(XMAS.dance)) scene.dance(true);
      // The road's picture is eighteen field pixels taller than the frame: its
      // lower part until the dance, and then up to the top of it.
      const up = glide(t, [[XMAS.dance, 0], [XMAS.dance + 240 / 182, 1]]);
      placeStage(0, -18 * 2 * (1 - up) * (frameWidth() / 480), frameWidth() / 480);
      const dark = Math.max(1 - t / 0.5, 1 - (XMAS.end - t) / 0.6, 0);
      christmas.veil.style.opacity = String(Math.min(1, dark));
    },
    look: () => 1.8,
    // On the companion as it walks, and on it and the tree together once it has stopped.
    pan: (frame) => glide(frame / FPS, [[3.2, 77 / 240], [5.2, 99 / 240]]),
    tilt: () => 0.5,
  };

  /** The cuts by name; the trailer is the one filmed when none is asked for. */
  const CUTS = { trailer: TRAILER, encounter: ENCOUNTER, christmas: [CHRISTMAS_SHOT] };
  let SHOTS = TRAILER;

  function timeKey(hour) {
    const bands = [['night', 0], ['dawn', 5], ['day', 10], ['afternoon', 14], ['dusk', 18], ['night', 21]];
    let key = 'night';
    for (const [name, from] of bands) if (hour >= from) key = name;
    return key;
  }

  /** Start one of the road's events now, rather than waiting for the timer. */
  function forceEvent(kind) {
    const s = session();
    const roll = s.events.roll;
    s.events.roll = () => {
      s.events.roll = roll;
      return kind;
    };
    s.eventTimer = 0;
  }

  /** How many frames each shot runs, from its length in bars or seconds. */
  function frameCounts() {
    let at = 0;
    return SHOTS.map((shot) => {
      const seconds = shot.bars !== undefined ? shot.bars * BAR : shot.seconds;
      const from = Math.round(at * FPS);
      at += seconds;
      return Math.round(at * FPS) - from;
    });
  }

  // ------------------------------------------------------------------ the run

  let counts = [];
  let frameNumber = 0;

  window.__trailer = {
    FPS,
    BAR,

    /** Boot a fresh run with Charmander on Route 101, and take the clock. */
    async setup({ wallpaper, icon, costume = null, topper = null, gifts = [], flyer = null, upright: lying = false, captions: lines = true, cut = 'trailer', seed = 1, day = 1, resume = false, events = 6, budget = 42, starter = 'Squirtle', wanted = [], order = null, wholeFights = false, noFoeBerries = false, teach = false, leaveOut = [], endAfter = null, foeSwap = [], plan = 'road', intro = false, companion = null, moveSwap = [], level = null, wild = null, moves = [], wildMoves = [] }) {
      encounter.seed = seed;
      Object.assign(journey, { day, resume, events: Math.max(events, order?.length ?? 0), budget, starter, wanted, order: order?.length ? order : null, wholeFights, noFoeBerries, teach, leaveOut, endAfter, tailShort: false, foeSwap, foeSwapped: false, moves, wildMoves });
      if (cut === 'moment') {
        const script = momentPlan(plan, seed);
        // A companion asked for by name (`--companion 390`) walks as itself, not grown along its line.
        if (companion && plan !== 'showcase') Object.assign(script.scene, { companion, grown: false });
        // `--level 55` sets the companion's level (the wild one comes out near it); `--wild 371` names who is met.
        if (level && plan !== 'showcase') script.scene.level = level;
        if (wild && plan !== 'showcase') for (const step of script.steps) if (step.kind === 'wild') step.species = wild;
        // All of it is filmed: a script is as long as it was written to be.
        Object.assign(journey, { plan: script.steps, scene: script.scene, events: script.steps.length, budget: 1e9, intro, moveSwap });
      }
      SHOTS = cut === 'episode' ? episodeShots() : cut === 'moment' ? momentShots() : CUTS[cut] ?? TRAILER;
      // The serial's first day is filmed from the choice of a partner on.
      const fresh = cut === 'episode' && !resume;
      wallpaperUrl = wallpaper;
      Object.assign(christmas, { costume, topper, gifts, flyer });
      window.__trailerIcon = icon;
      upright = lying;
      captions = lines;
      // The game's messages along the bottom, larger on film than on a desk:
      // a phone is held further off than a window is, and seen for a moment.
      const sheet = [...document.styleSheets].find((entry) => entry.href?.endsWith('styles.css')) ?? document.styleSheets[0];
      for (const rule of TOAST_RULES) sheet.insertRule(rule, sheet.cssRules.length);
      for (let i = 0; i < 200 && !app()?.scene; i++) await settle(50);
      document.getElementById('notice-screen')?.click();
      await settle(400);
      if (resume) {
        // The journey so far, which record.mjs has put in the first slot.
        clickText('button', ['이어하기', 'Continue']);
        await settle(400);
        clickText('button', ['1.']);
        await settle(1200);
      } else {
        clickText('button', ['새 게임', 'New Game']);
        await settle(300);
        clickText('button', ['1.']);
        await settle(400);
        if (!fresh) {
          clickImageAlt(['파이리', 'Charmander']);
          await settle(300);
          clickText('button', ['예', 'Yes']);
          await settle(800);
        }
      }
      muteAndLog();
      install();
      app().dismissToast();
      await scriptTurns();
      if (!fresh) {
        const s = session();
        // A run picked up is where it was left; a new one starts on Route 101.
        if (!resume) s.area = (await load('./core/data.mjs')).gameData().areas.find((entry) => entry.id === 'route101');
        // No event of the game's own choosing gets in the way of the script.
        s.eventTimer = 1e9;
        if (cut === 'moment') {
          s.rng.seed = seed >>> 0;
          await setTheScene();
          // The new road's picture takes real time to come in.
          await settle(800);
        }
        await pokemonArt([s.active.speciesId]);
        // Walk a few seconds in, so the road is moving and the windows have
        // faded the way they do with nobody's pointer over them.
        for (let i = 0; i < FPS * 6; i++) step();
        await settle(200);
      }
      if (upright) uprightSetup();
      if (cut === 'episode' || cut === 'moment') layOver(cut === 'episode');
      // A day of the serial is covered by its opening: the first day once its
      // partner has been looked at on the starter screen, any other once the
      // film is in from black, the companion walking under the day's number.
      if (cut === 'episode') journey.coverAt = resume ? 1.2 : 2.5;
      counts = frameCounts();
      return SHOTS.map((shot, index) => ({
        name: shot.name,
        frames: counts[index],
        freeze: shot.into?.kind === 'fade',
        open: Boolean(shot.open),
      }));
    },

    /**
     * Set a shot up. Its sounds are written down only once it is rolling,
     * unless it opens on a moment that makes one (`listen`): the run up to
     * the rest is not in the film.
     */
    async begin(index) {
      const shot = SHOTS[index];
      filmTime = frameNumber / FPS;
      recording = Boolean(shot.listen);
      hushed = Boolean(shot.quiet);
      await shot.begin?.call(shot);
      await settle(120);
      recording = true;
    },

    /**
     * Film one frame of a shot: what the shot does first, then a frame of game.
     * Answers 'over' on the last frame of a shot that decides its own length,
     * and 'skip' for a frame that was run but is not to be photographed
     * ('over-skip' for both).
     */
    async frame(index, frame) {
      const shot = SHOTS[index];
      filmTime = frameNumber / FPS;
      // The berry tree is put in the road so that the companion reaches it as
      // the melody comes in with the montage. The walk to a new event takes
      // about five seconds, so it is spawned while the desktop is still on.
      if (SHOTS === TRAILER && !berryStarted && frameNumber >= montageFrame() - Math.round(BERRY_WALK_S * FPS) - 1) {
        berryStarted = true;
        forceEvent('berry');
      }
      await shot.before?.call(shot, frame, counts[index]);
      if (journey.veil) drawOver(frame);
      // A shot may run a frame without its being photographed: nothing it
      // sounds is written down, and the film's own clock stays where it is.
      const skipped = Boolean(shot.skip?.call(shot, frame));
      if (shot.skip) recording = !skipped;
      if (upright) {
        aim(shot.pan?.call(shot, frame, counts[index]) ?? 0.5, shot.tilt?.call(shot, frame, counts[index]) ?? 0.5, shot.look?.call(shot, frame) ?? LOOK);
        drawCaption(captions ? (shot.says?.call(shot, frame) ?? null) : null);
      }
      drawTransition(index, frame);
      const before = app().scene?.offset;
      step();
      // Panels are drawn from the frame the game has just painted.
      // A frame not photographed is not laid out either; what was on the
      // phone stays as it was, for a shot that comes back to it.
      if (upright && !skipped) await compose(shot, frame);
      if (berryStarted && !window.__arrived && before !== undefined && app().scene?.offset === before) {
        window.__arrived = true;
        console.log(`arrived at the tree on frame ${frameNumber}, the montage starts on ${montageFrame()}`);
      }
      if (!skipped) frameNumber++;
      // A shot that ends itself says so, and the film moves on from this frame.
      const over = Boolean(shot.over?.call(shot, frame));
      if (over || frame === counts[index] - 1) shot.end?.call(shot);
      return over ? (skipped ? 'over-skip' : 'over') : skipped ? 'skip' : true;
    },

    /** Wait for the frame to reach the screen: two real frames, or a moment if the window gets none. */
    painted: () => Promise.race([
      new Promise((resolve) => realRAF(() => realRAF(() => resolve(true)))),
      settle(40),
    ]),

    /** Hold the last frame filmed over the start of the next shot, to fade off it. */
    async freeze(image) {
      const frozen = curtains().frozen;
      frozen.src = image;
      await frozen.decode().catch(() => {});
      frozen.style.opacity = '1';
      return true;
    },

    audioLog: () => audioLog,

    /** How a day of the journey came out: the run as it is to be picked up next, and what happened. */
    journey: () => ({ day: journey.day, save: journey.plan ? null : journey.final, log: journey.log, cover: journey.coverAt, fadeOut: fadeOutSeconds() }),

    /** Where each shot starts on the film, in seconds. */
    cuts: () => {
      let at = 0;
      return counts.map((count, index) => {
        const cut = { name: SHOTS[index].name, at: at / FPS };
        at += count;
        return cut;
      });
    },
  };
})();
