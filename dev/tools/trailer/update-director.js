/*
 * The update reel's takes, run inside the game's own page by `update-film.mjs`.
 *
 * A take is one battle, filmed from the first turn on: either turns written
 * out (a Pokémon using one move after another, for the move animations), or
 * the engine's own first turn (both sides Mega Evolving). The page's clock is
 * taken over as `director.js` does it, so a take plays the same however long
 * a frame takes to photograph. The page is laid out for the window it is in,
 * the game's stage filling it. Not part of the shipped app.
 */
(() => {
  const FPS = 60;
  const STEP_MS = 1000 / FPS;
  const app = () => window.__pdcApp;
  const session = () => app().session;

  // ------------------------------------------------------------------ clock

  const clock = { now: performance.now(), rafs: [], timers: [], nextId: 1 };
  const realTimeout = window.setTimeout.bind(window);
  const realRAF = window.requestAnimationFrame.bind(window);
  const settle = (ms = 50) => new Promise((resolve) => realTimeout(resolve, ms));
  const RealDate = Date;
  const dateBase = RealDate.now();
  const clockBase = clock.now;

  function install() {
    performance.now = () => clock.now;
    window.Date = class extends RealDate {
      constructor(...args) {
        if (args.length === 0) {
          super(dateBase + (clock.now - clockBase));
          this.setHours(13, 0, 0, 0);
        } else super(...args);
      }
      static now() { return dateBase + (clock.now - clockBase); }
    };
    window.requestAnimationFrame = (cb) => { const id = clock.nextId++; clock.rafs.push({ id, cb }); return id; };
    window.cancelAnimationFrame = (id) => { clock.rafs = clock.rafs.filter((entry) => entry.id !== id); };
    window.setTimeout = (cb, ms = 0, ...rest) => {
      const id = clock.nextId++;
      clock.timers.push({ id, at: clock.now + Math.max(0, Number(ms) || 0), cb: () => cb(...rest) });
      return id;
    };
    window.clearTimeout = (id) => { clock.timers = clock.timers.filter((entry) => entry.id !== id); };
  }

  function step() {
    clock.now += STEP_MS;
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
    for (const entry of rafs) { try { entry.cb(clock.now); } catch (error) { console.error(error); } }
  }

  // ------------------------------------------------------------------ helpers

  const imports = {};
  const load = async (path) => (imports[path] ??= await import(path));
  const clickText = (selector, texts) => {
    const match = [...document.querySelectorAll(selector)].find((node) => texts.some((text) => (node.textContent || '').includes(text)));
    if (match) match.click();
    return Boolean(match);
  };
  const clickImageAlt = (alts) => {
    const image = [...document.querySelectorAll('img')].find((node) => alts.includes(node.alt));
    if (image) (image.closest('button') || image).click();
    return Boolean(image);
  };
  const closeAll = () => {
    for (const modal of document.querySelectorAll('.modal')) modal.remove();
    while (app().stack.length > 1) app().pop();
    app().scene.setPaused?.(false);
  };
  async function preload(paths) {
    const { loadImage } = await load('./core/assets.mjs');
    await Promise.all(paths.map((path) => loadImage(path).catch(() => null)));
  }
  async function pokemon(spec) {
    const { createPokemon, maxHp, setMove } = await load('./engine/pokemon.mjs');
    const { Rng } = await load('./core/rng.mjs');
    const made = createPokemon(new Rng(spec.species * 7919 + 13), spec.species, spec.level ?? 60, { ivFloor: 25 });
    made.shiny = false;
    made.heldItem = spec.item ?? null;
    (spec.moves ?? []).slice(0, 4).forEach((move, index) => setMove(made, index, move));
    // Only the moves it was given: a foe told to Splash has nothing else to use.
    if (spec.moves?.length) made.moves = made.moves.slice(0, spec.moves.length);
    // A foe to stand there and take it: past any number of hits, its bar hidden.
    made.hp = spec.hp ?? maxHp(made);
    return made;
  }

  // ------------------------------------------------------------------ the takes

  /** What the turns of the take now filming are: a list of moves, or the engine's own (null). */
  let script = /** @type {string[] | null} */ (null);
  let turnsTaken = 0;
  /** Set once the battle asks for a turn after the last written one: the take is over. */
  let spent = false;
  /** For an engine take: turns played off the film first (a Mega Evolution, say), and how many are filmed then (0: no end). */
  let skipTurns = 0;
  let filmTurns = 0;
  /** The foe Mega Evolves as a trainer with a ring would, in a wild battle. */
  let foeRing = false;

  /** What was heard and played since the take started filming (see `mark`): sounds, move animations, turns. */
  let heard = { from: 0, sounds: [], moves: [], turns: [] };

  async function patchBattle() {
    const { MoveAnimation } = await load('./render/move-animation.mjs');
    if (!MoveAnimation.__update) {
      MoveAnimation.__update = true;
      const start = MoveAnimation.start;
      MoveAnimation.start = function startOne(move, side, ...rest) {
        const animation = start.call(this, move, side, ...rest);
        if (animation) {
          const shown = { move, side, start: clock.now, end: null };
          heard.moves.push(shown);
          const stop = animation.stop;
          animation.stop = function stopOne() { if (shown.end === null) shown.end = clock.now; return stop.call(this); };
        }
        return animation;
      };
    }
    const { Battle } = await load('./engine/battle.mjs');
    const { moveOf } = await load('./core/data.mjs');
    if (Battle.prototype.__update) return;
    Battle.prototype.__update = true;
    Object.defineProperty(Battle.prototype, 'foeMega', {
      configurable: true,
      get() { return foeRing || this.__foeMega; },
      set(value) { this.__foeMega = value; },
    });
    const take = Battle.prototype.takeTurn;
    Battle.prototype.takeTurn = function takeTurn(...args) {
      turnsTaken++;
      heard.turns.push(clock.now);
      if (!script) {
        const entries = take.apply(this, args);
        console.log('turn: ' + entries.map((entry) => entry.kind + (entry.side ? ':' + entry.side : '') + (entry.data?.move ? '(' + entry.data.move + ')' : '')).join(' '));
        return entries;
      }
      const move = script[turnsTaken - 1];
      if (!move) { spent = true; return []; }
      const player = this.player.pokemon.hp;
      const before = this.foe.pokemon.hp;
      const hits = (moveOf(move)?.power ?? 0) > 0;
      const after = hits ? Math.max(1, before - Math.round(before * 0.04)) : before;
      this.foe.pokemon.hp = after;
      const entries = [{ kind: 'move', side: 'player', data: { move }, hp: { player, foe: before } }];
      if (hits) entries.push({ kind: 'damage', side: 'foe', data: { amount: before - after }, hp: { player, foe: after } });
      return entries;
    };
  }

  window.__update = {
    FPS,
    async setup({ language = 'en' } = {}) {
      for (let i = 0; i < 200 && !app()?.scene; i++) await settle(50);
      document.getElementById('notice-screen')?.click();
      await settle(400);
      clickText('button', ['새 게임', 'New Game']);
      await settle(300);
      clickText('button', ['1.']);
      await settle(400);
      clickImageAlt(['파이리', 'Charmander']);
      await settle(300);
      clickText('button', ['예', 'Yes']);
      await settle(800);
      // Silent on film, but every sound is written down with its moment, for the reel to lay in after.
      for (const method of ['playJingle', 'playMusic', 'stopMusic']) app().audio[method] = () => Promise.resolve();
      for (const [method, kind] of [['playCry', 'cry'], ['blip', 'blip'], ['playEffect', 'effect'], ['playSample', 'sample']]) {
        app().audio[method] = (...args) => {
          heard.sounds.push({ at: clock.now, kind, args: JSON.parse(JSON.stringify(args.map((arg) => (arg && typeof arg === 'object' ? { ...arg, active: undefined } : arg)))) });
          return Promise.resolve();
        };
      }
      install();
      app().dismissToast?.();
      await patchBattle();
      session().eventTimer = 1e9;
      // On film the battle is its two Pokémon and the moves between them: the panels and the message box are hidden.
      const sheet = [...document.styleSheets].find((entry) => entry.href?.endsWith('styles.css')) ?? document.styleSheets[0];
      sheet.insertRule('body.update-bare .battle-screen > * { visibility: hidden !important; }', sheet.cssRules.length);
      void language;
      return true;
    },

    /**
     * Once the window has been photographed: the loop's last real frame has
     * come, and the game runs on the clock from here.
     */
    async warm() {
      for (let i = 0; i < FPS * 2; i++) step();
      await settle(200);
      return clock.rafs.length;
    },

    /**
     * Set a take up and run it to the moment its first turn is asked for.
     * `moves` written out turn by turn, or none for the engine's own fight.
     */
    async begin({ player, foe, backdrop = 'grass', moves = null, megaRing = false, foeMega = false, lead = 0, hud = false, skip = 0, turns = 0 }) {
      closeAll();
      document.body.classList.toggle('update-bare', !hud);
      const s = session();
      const { battleScene } = await load('./scenes/battle.mjs');
      const { battlerArt } = await load('./render/battler.mjs');
      const mine = await pokemon(player);
      const theirs = await pokemon(foe);
      s.active = mine;
      s.bag['mega-ring'] = megaRing ? 1 : 0;
      foeRing = foeMega;
      script = moves;
      turnsTaken = 0;
      spent = false;
      skipTurns = skip;
      filmTurns = turns;
      await preload([`battle/${backdrop}.png`, 'items/poke-ball.png', ...[mine, theirs].map((p) => battlerArt(p)?.path).filter(Boolean)]);
      app().push(battleScene({ session: s, foes: [theirs], backdrop, weather: null, onFinish: () => {} }));
      // The way in, the send-outs: off the film, up to the first turn, and `lead` frames before it.
      const history = [];
      for (let i = 0; i < FPS * 30 && turnsTaken <= skipTurns; i++) {
        step();
        history.push(i);
        if (i % 20 === 0) await settle(4);
      }
      await settle(300);
      return { ok: turnsTaken > skipTurns, lead, stack: app().stack.map((entry) => entry.node?.className || entry.scene?.constructor?.name || '?'), text: document.body.innerText.slice(0, 300), active: s.active?.speciesId };
    },

    /** One frame of the take: 'over' once it has had its last. */
    frame() {
      step();
      // The battle has asked for a turn past the script: this frame is already the way out.
      if (spent || (filmTurns && turnsTaken > skipTurns + filmTurns)) return 'over-skip';
      return 'more';
    },

    /** Run the game on so many frames, giving real time a moment now and then (the network, pictures). */
    async advance(frames = 1, every = 10) {
      for (let i = 0; i < frames; i++) {
        step();
        if (i % every === every - 1) await settle(4);
      }
      return true;
    },

    /** From the next frame on, what is heard is written down for this film. */
    mark() { heard = { from: clock.now, sounds: [], moves: heard.moves.filter((entry) => entry.end === null), turns: [] }; return true; },
    /**
     * What has been heard since `mark`, in seconds of the film: a thing
     * that happened in the step before the frame numbered k is first seen in it.
     */
    log() {
      const at = (time) => (time === null ? null : +((time - heard.from) / 1000 - 1 / FPS).toFixed(4));
      return {
        sounds: heard.sounds.map((entry) => ({ ...entry, at: at(entry.at) })),
        moves: heard.moves.map((entry) => ({ ...entry, start: at(entry.start), end: at(entry.end) })),
        turns: heard.turns.map(at),
      };
    },
    /** One sound of the log, played offline as the game would play it: a WAV, as base64. */
    async renderSound(kind, args) {
      const audio = app().audio;
      const engine = Object.getPrototypeOf(audio);
      let seconds = 3;
      if (kind === 'effect') {
        const buffer = await audio.preloadEffect(args[0]);
        seconds = Math.min((buffer?.duration ?? 1) / (args[1]?.rate ?? 1), args[1]?.seconds ?? Infinity) + 0.05;
      } else if (kind === 'blip') seconds = 1.5;
      const rate = 48000;
      const context = new OfflineAudioContext(2, Math.ceil(seconds * rate), rate);
      const sink = context.createGain();
      sink.connect(context.destination);
      const fake = Object.create(engine);
      Object.assign(fake, { context, effectGain: sink, cryGain: sink, buffers: new Map(), start() {}, preloadEffect: (name) => audio.preloadEffect(name) });
      const method = { cry: 'playCry', blip: 'blip', effect: 'playEffect', sample: 'playSample' }[kind];
      await engine[method].apply(fake, args);
      const rendered = await context.startRendering();
      const channels = [rendered.getChannelData(0), rendered.getChannelData(1)];
      // Cut off the silence after it.
      let length = rendered.length;
      while (length > 1 && Math.abs(channels[0][length - 1]) < 1e-4 && Math.abs(channels[1][length - 1]) < 1e-4) length--;
      length = Math.min(rendered.length, length + Math.round(rate * 0.02));
      const bytes = new DataView(new ArrayBuffer(44 + length * 4));
      const word = (offset, text) => { for (let i = 0; i < 4; i++) bytes.setUint8(offset + i, text.charCodeAt(i)); };
      word(0, 'RIFF'); bytes.setUint32(4, 36 + length * 4, true); word(8, 'WAVE'); word(12, 'fmt ');
      bytes.setUint32(16, 16, true); bytes.setUint16(20, 1, true); bytes.setUint16(22, 2, true); bytes.setUint32(24, rate, true);
      bytes.setUint32(28, rate * 4, true); bytes.setUint16(32, 4, true); bytes.setUint16(34, 16, true); word(36, 'data'); bytes.setUint32(40, length * 4, true);
      for (let i = 0; i < length; i++) for (let c = 0; c < 2; c++) bytes.setInt16(44 + i * 4 + c * 2, Math.max(-1, Math.min(1, channels[c][i])) * 32767, true);
      let text = '';
      const raw = new Uint8Array(bytes.buffer);
      for (let i = 0; i < raw.length; i += 0x8000) text += String.fromCharCode(...raw.subarray(i, i + 0x8000));
      return { seconds: length / rate, wav: btoa(text) };
    },

    /** For a take of the engine's own: how many turns it has asked for. */
    turns: () => turnsTaken,
    painted: () => Promise.race([new Promise((resolve) => realRAF(() => realRAF(() => resolve(true)))), settle(40)]),
  };
})();
