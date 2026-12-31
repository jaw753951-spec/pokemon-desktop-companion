/**
 * Film the update reel's friend-room takes: two hidden games (`multi-drive.mjs`),
 * a host and a guest, joined through the room on this computer. The film is
 * the guest's window alone ("me"), a frame at a time; the host plays the
 * friend off screen.
 *
 *   node dev/tools/trailer/multi-film.mjs [--out trailer/update-1.1/multi] [--only join,trade,battle] [--lang en]
 *
 * Writes, each with `.sfx.json` (what was heard, see `sounds.mjs`) and
 * `.cues.json` (where the things pressed were, for the reel's camera):
 *   join.mp4    the field, the Friends panel opened, the code in, Join, a "hi" in the room
 *   trade.mp4   the trade with my Gengarite up, "I want Gengar!", the friend putting Gengar up, Confirm
 *   battle.mp4  the friend battle from the send-outs, two turns picked from the moves
 * Nothing here ships.
 */
import { spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { keepSounds } from './sounds.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..', '..', '..');
const args = process.argv.slice(2);
const option = (flag, fallback) => (args.includes(flag) ? args[args.indexOf(flag) + 1] : fallback);
const OUT = resolve(option('--out', join(ROOT, 'trailer', 'update-1.1', 'multi')));
const ONLY = option('--only', 'join,trade,battle').split(',');
const LANGUAGE = option('--lang', 'en');
const ELECTRON = createRequire(import.meta.url)('electron');
const HOST = 7811;
const GUEST = 7812;
const KO = LANGUAGE === 'ko';
const word = (en, ko) => (KO ? ko : en);

const children = [HOST, GUEST].map((port) => spawn(ELECTRON, [join(HERE, 'multi-drive.mjs'), '--port', String(port), '--lang', LANGUAGE], { stdio: ['ignore', 'inherit', 'inherit'], windowsHide: true }));
process.on('exit', () => { for (const child of children) child.kill(); });

const call = async (port, path, body = '') => {
  const response = await fetch(`http://127.0.0.1:${port}${path}`, { method: 'POST', body });
  const text = await response.text();
  if (!response.ok) throw new Error(`${port}${path}: ${text}`);
  return JSON.parse(text);
};
const ev = (port, code) => call(port, '/eval', code);
const both = (code) => Promise.all([ev(HOST, code), ev(GUEST, code)]);
for (let i = 0; i < 100; i++) {
  try { await both('return 1'); break; } catch { await new Promise((done) => setTimeout(done, 300)); }
}

// ------------------------------------------------------------- page helpers

/** Put into each page once: pressing buttons by their words, and where things are, in the film's pixels. */
const HELPERS = `
  window.__m = {
    button(words, root = document) {
      const button = [...root.querySelectorAll('button')].find((node) => node.offsetParent && (node.textContent.trim() === words || (words instanceof RegExp && words.test(node.textContent.trim()))));
      if (!button) throw new Error('no button ' + words + ' among ' + [...root.querySelectorAll('button')].filter((node) => node.offsetParent).map((node) => node.textContent.trim()).join(' | '));
      return button;
    },
    click(words, root = document) { this.button(words, root).click(); },
    rect(target) {
      const node = typeof target === 'string' ? document.querySelector(target) : target;
      if (!node) return null;
      const box = node.getBoundingClientRect();
      return { x: box.x * 2, y: box.y * 2, w: box.width * 2, h: box.height * 2 };
    },
    /** Press a button and say where it was. */
    press(words, root = document) { const button = this.button(words, root); const at = this.rect(button); button.click(); return at; },
    layer: () => document.querySelector('.friend-layer')?.innerText ?? '',
    type(selector, words) {
      const input = document.querySelector(selector);
      input.value = words;
      input.dispatchEvent(new Event('input', { bubbles: true }));
      return window.__m.rect(input);
    },
  };
  return true;`;

/** A party a game could hold: each caught, then grown, so the room takes them (see save.mjs). */
const team = (ids, salt, items = {}, lead = 72) => `
  const { createPokemon, maxHp } = await import('./engine/pokemon.mjs');
  const { Rng } = await import('./core/rng.mjs');
  const { saves } = await import('./core/bridge.mjs');
  const s = window.__pdcApp.session;
  const RealDate = Object.getPrototypeOf(window.Date);
  let n = 0;
  const make = async (id, level) => {
    const grown = createPokemon(new Rng(id * 31 + ${salt}), id, level, { ivFloor: 25 });
    const young = createPokemon(new Rng(id), id, 5);
    const at = RealDate.now() + n++;
    for (const p of [grown, young]) { p.shiny = false; p.ball = 'ultra-ball'; p.caughtAt = at; }
    grown.ownership = await saves.ownership(s.slot, structuredClone(young), 'capture');
    grown.hp = maxHp(grown);
    return grown;
  };
  const ids = ${JSON.stringify(ids)};
  s.active = await make(ids[0], ${lead});
  s.box = [];
  for (const id of ids.slice(1)) s.box.push(await make(id, 68));
  for (const p of [s.active, ...s.box]) { s.seen[p.speciesId] = true; s.caught[p.speciesId] = true; }
  Object.assign(s.bag, ${JSON.stringify(items)});
  s.money = 250000;
  await s.save();
  return true;`;

// ------------------------------------------------------------------ filming

/**
 * Film the guest's window to a script of steps, each run as the one before
 * is done:
 *   { wait: n }                     so many frames
 *   { until: test, side?, most? }   until a test holds (on the guest, or 'a' the host)
 *   { side?, code, label? }         run code; with a label, keep what it answers and when
 * then `tail` frames more.
 */
async function film(name, steps, tail = 60) {
  await mkdir(OUT, { recursive: true });
  const file = join(OUT, `${name}.mp4`);
  await call(GUEST, `/open?file=${encodeURIComponent(file)}`);
  await ev(GUEST, 'window.__update.mark(); return 1');
  const cues = [];
  let frame = 0;
  let step = 0;
  let waitUntil = -1;
  let since = 0;
  let left = -1;
  for (;;) {
    while (step < steps.length) {
      const entry = steps[step];
      const port = entry.side === 'a' ? HOST : GUEST;
      if (entry.wait !== undefined) {
        if (waitUntil < 0) waitUntil = frame + entry.wait;
        if (frame < waitUntil) break;
        waitUntil = -1;
      } else if (entry.until) {
        if (!since) since = frame || 1;
        if (!(await ev(port, entry.until))) {
          if (frame - since > (entry.most ?? 900)) throw new Error(`${name}: waited too long for ${entry.until}`);
          break;
        }
        since = 0;
      } else {
        let value = null;
        try { value = await ev(port, entry.code); } catch (error) { throw new Error(`${name} at ${frame}: ${error.message}`); }
        if (entry.label) cues.push({ frame, at: +(frame / 60).toFixed(4), label: entry.label, value });
      }
      step++;
    }
    if (step >= steps.length && left < 0) left = tail;
    if (left === 0) break;
    if (left > 0) left--;
    await both('await window.__update.advance(1, 1); return 1');
    await call(GUEST, '/frame');
    frame++;
  }
  await call(GUEST, '/close');
  await writeFile(join(OUT, `${name}.cues.json`), JSON.stringify(cues, null, 1));
  await keepSounds((code) => ev(GUEST, code), join(OUT, '..', 'sfx'), join(OUT, `${name}.sfx.json`));
  console.log(`${name}: ${(frame / 60).toFixed(2)}s, ${cues.length} cues`);
}
/** Run both games on without filming, until a test holds on one or for so long. */
async function runOn(frames, test = null, side = HOST) {
  for (let i = 0; i < frames; i += 30) {
    await both('await window.__update.advance(30, 3); return 1');
    if (test && (await ev(side, test))) return true;
  }
  return false;
}
/** As runOn, but it must come. */
async function need(frames, test, side = HOST) {
  if (!(await runOn(frames, test, side))) throw new Error(`never came on ${side === HOST ? "the host" : "the guest"}: ${test} (${(await ev(side, "return window.__m.layer()")).slice(0, 300)})`);
}
/** Do something in a page, again a little later if the page is not ready for it yet. */
async function retry(port, code, tries = 12) {
  for (let i = 0; ; i++) {
    try { return await ev(port, code); } catch (error) { if (i >= tries) throw error; await runOn(30); }
  }
}
/** Typing, a letter every two frames, into the chat. */
const typing = (words) => [...words].flatMap((_, i) => [
  { code: `return window.__m.type('.friend-chat-form input', ${JSON.stringify(words.slice(0, i + 1))})`, label: i === 0 ? 'typing' : undefined },
  { wait: 2 },
]);
const layerHas = (pattern) => `return ${pattern}.test(window.__m.layer())`;

// --------------------------------------------------------------------- run

await both(`return await window.__update.setup(${JSON.stringify({ language: LANGUAGE })})`);
for (let i = 0; i < 3; i++) await Promise.all([fetch(`http://127.0.0.1:${HOST}/shot`), fetch(`http://127.0.0.1:${GUEST}/shot`)]);
await both('return await window.__update.warm()');
await both(HELPERS);
// `--win`: the battle one Pokémon a side, the friend's Charizard young enough to fall to one Shadow Ball.
const WIN = process.argv.includes('--win');
await ev(HOST, team([6, 448, 94, 445, 133], 1, {}, WIN ? 34 : 72));
// Without the trade filmed, the Gengar it would have brought is there already.
await ev(GUEST, team([658, 282, 248, 25, 149, ...(ONLY.includes('trade') ? [] : [94])], 2, { 'mega-stone-gengar': 1 }));
const FRIENDS = word('Friends', '친구');
await ev(HOST, `window.__m.click(${JSON.stringify(FRIENDS)}); await window.__update.advance(40, 2); window.__m.click(/Create Room|방 만들기/); return 1`);
await runOn(300, "return /[A-Z0-9]{4}-[A-Z0-9]{4}-/.test(window.__m.layer())");
const code = (await ev(HOST, 'return window.__m.layer()')).match(/[A-Z0-9]{4}(?:-[A-Z0-9]{4}){4}/)[0];
console.log(`room ${code}`);
await runOn(60);

// Joining: the field, the Friends button, the code pasted in, Join, and a hi once in.
const connected = layerHas('/Friend connected|친구 연결/');
if (ONLY.includes('join')) {
  await film('join', [
    { wait: 70 },
    { code: `return window.__m.press(${JSON.stringify(FRIENDS)})`, label: 'friends' },
    { wait: 40 },
    { code: "return window.__m.rect('.friend-panel')", label: 'panel' },
    { code: `return window.__m.type('.friend-layer input', ${JSON.stringify(code)})`, label: 'code' },
    { wait: 40 },
    { code: `return window.__m.press(/^(Join|참가)$/)`, label: 'join' },
    { until: connected, most: 1200 },
    { wait: 30 },
    { code: "return window.__m.rect('.friend-panel')", label: 'room' },
    ...typing('hi'),
    { wait: 12 },
    { code: `return window.__m.press(/^(Send|보내기)$/)`, label: 'send' },
    { until: "return /hi$/.test(document.querySelector('.friend-chat-log')?.innerText.trim() ?? '')", most: 600 },
    { wait: 4 },
    { code: "return window.__m.rect('.friend-chat-log > :last-child')", label: 'line' },
  ], 100);
} else {
  await ev(GUEST, `window.__m.click(${JSON.stringify(FRIENDS)}); await window.__update.advance(40, 2); window.__m.type('.friend-layer input', ${JSON.stringify(code)}); window.__m.click(/^(Join|참가)$/); return 1`);
}
await runOn(900, connected, GUEST);
await runOn(900, connected, HOST);
await runOn(60);

// The trade: my Gengarite up off the film; on it, asking for Gengar, the friend putting it up, Confirm.
const GENGAR = word('Gengar', '팬텀');
const theirs = "document.querySelectorAll('.trade-offer')[1]";
if (ONLY.includes('trade')) {
  for (let tries = 0; tries < 10; tries++) {
    await ev(HOST, "window.__m.click(/Trade|교환/, document.querySelector('.friend-layer')); return 1").catch(() => null);
    if (await runOn(120, layerHas('/You offer|내가 줄/'), GUEST)) break;
  }
  await runOn(240, layerHas('/You offer|내가 줄/'), HOST);
  await retry(GUEST, `window.__m.click(/^(Add|항목 추가)$/, document.querySelector('.friend-layer')); return 1`);
  await runOn(30);
  await retry(GUEST, `const pockets = [...document.querySelectorAll('button')].filter((node) => node.offsetParent && /^(Items|도구)$/.test(node.textContent.trim())); pockets[pockets.length - 1].click(); return 1`);
  await runOn(30);
  await retry(GUEST, `window.__m.click(/^(Gengarite|팬텀나이트)/); return 1`);
  await runOn(30);
  await retry(GUEST, `window.__m.click(/^(Add|올리기)$/); return 1`);
  await runOn(240, "return document.querySelectorAll('.trade-offer .trade-cell.filled').length === 1", GUEST);
  await runOn(60);
  await film('trade', [
    { wait: 40 },
    { code: "return window.__m.rect('.trade-offers')", label: 'offers' },
    ...typing(word(`I want ${GENGAR}!`, `${GENGAR} 주세요!`)),
    { wait: 10 },
    { code: `return window.__m.press(/^(Send|보내기)$/)`, label: 'send' },
    { until: `return /${GENGAR}!?$|주세요!$/.test(document.querySelector('.friend-chat-log')?.innerText.trim() ?? '')`, most: 600 },
    { wait: 4 },
    { code: "return window.__m.rect('.friend-chat-log > :last-child')", label: 'line' },
    { wait: 60 },
    { side: 'a', code: `window.__m.click(/^(Add|항목 추가)$/, document.querySelector('.friend-layer')); return 1` },
    { wait: 20 },
    { side: 'a', code: `window.__m.click(/^(Box|박스)$/); return 1` },
    { wait: 20 },
    { side: 'a', code: "[...document.querySelectorAll('button.box-space:not(.empty)')][1].click(); return 1" },
    { wait: 15 },
    { side: 'a', code: `window.__m.click(/^(Add|올리기)$/); return 1` },
    { until: `return ${theirs}?.textContent.includes(${JSON.stringify(GENGAR)})`, most: 600 },
    { code: `return window.__m.rect(${theirs})`, label: 'theirs' },
    { wait: 40 },
    { side: 'a', code: `window.__m.click(/^(Confirm|확정)$/); return 1` },
    { until: `return !!${theirs}?.querySelector('.trade-confirmed-badge')`, most: 600 },
    { wait: 20 },
    { code: "return window.__m.rect('.trade-confirm')", label: 'confirm' },
    { wait: 45 },
    { code: `return window.__m.press(/^(Confirm|확정)$/)`, label: 'press' },
  ], 70);
  await runOn(1800, layerHas('/Trade complete|교환이 완료/'), GUEST);
}

// The battle: the rules and the teams off the film, then from the send-outs, two turns picked by hand.
if (ONLY.includes('battle')) {
  await need(900, layerHas('/What would you like|무엇을 할까요/'), HOST);
  await need(900, layerHas('/What would you like|무엇을 할까요/'), GUEST);
  await retry(HOST, "window.__m.click(/Battle|배틀/, document.querySelector('.friend-layer')); return 1");
  await need(120, layerHas('/Battle rules|배틀 룰/'));
  // One Pokémon a side: the team size stepped down to one, the entries with it.
  if (WIN) {
    await ev(HOST, "for (let i = 0; i < 2; i++) { const less = [...document.querySelectorAll('.friend-step')].find((b) => /^(Team size|총 출전 수) −$/.test(b.getAttribute('aria-label') ?? '')); if (!less || less.disabled) break; less.click(); await window.__update.advance(6, 2); } return 1");
  }
  await retry(HOST, "window.__m.click(/^(Propose rules|규칙 제안)$/); return 1");
  await need(300, layerHas('/Agree to these rules|이 규칙에 동의/'), GUEST);
  // A press while the room is busy asking is let go: pressed again until it takes.
  for (let tries = 0; ; tries++) {
    await retry(GUEST, "window.__m.click(/^(Agree to these rules|이 규칙에 동의)$/); return 1");
    if (await runOn(120, layerHas('/Register your team|출전할 포켓몬 등록/'), GUEST)) break;
    if (tries > 8) await need(30, layerHas('/Register your team|출전할 포켓몬 등록/'), GUEST);
  }
  await need(300, layerHas('/Register your team|출전할 포켓몬 등록/'), HOST);
  const species = (port, ids) => ev(port, `const { speciesOf } = await import('./core/data.mjs'); const { name } = await import('./core/i18n.mjs'); return ${JSON.stringify(ids)}.map((id) => name(speciesOf(id).name))`);
  const register = (names) => `for (const name of ${JSON.stringify(names)}) { let card; for (let t = 0; t < 20 && !(card = [...document.querySelectorAll('.friend-pokemon-card')].find((c) => c.textContent.includes(name))); t++) await window.__update.advance(10, 2); if (!card) throw new Error('no card ' + name); card.click(); await window.__update.advance(10, 2); } window.__m.click(/^(Register|등록)$/); return 1`;
  await ev(HOST, register(await species(HOST, [6, 448, 445])));
  await ev(GUEST, register(await species(GUEST, [94, 658, 282])));
  const preview = "return document.querySelectorAll('.friend-pokemon-card').length > 0 && /Confirm entries|엔트리 확정/.test(window.__m.layer())";
  await need(400, preview, GUEST);
  await need(400, preview, HOST);
  await both("for (const c of [...document.querySelectorAll('.friend-pokemon-card')]) { c.click(); await window.__update.advance(8, 2); } window.__m.click(/^(Confirm entries|엔트리 확정)$/); return 1");
  await runOn(600, 'return window.__pdcApp.stack.length > 1', GUEST);
  const menu = "return !!document.querySelector('.friend-turn .friend-moves')";
  const pick = (move) => [
    { until: menu, most: 1800 },
    { until: menu, side: 'a', most: 600 },
    { code: "return { panel: window.__m.rect('.friend-turn'), moves: window.__m.rect('.friend-moves') }", label: 'menu' },
    { wait: 75 },
    { code: `return window.__m.press(new RegExp('^' + ${JSON.stringify(move)}), document.querySelector('.friend-turn'))`, label: 'pick' },
    // The friend hits back: the first move of theirs that does damage.
    { side: 'a', code: "const moves = [...document.querySelectorAll('.friend-turn .friend-move')]; (moves.find((b) => /Flamethrower|Flare Blitz|Fire Blast|Heat Wave|Air Slash|Dragon Claw|Fire Fang|Inferno|Slash|Wing Attack|화염방사|플레어드라이브|불대문자|열풍|에어슬래시|드래곤클로|불꽃엄니|불꽃세례|베어가르기|날개치기/.test(b.textContent)) ?? moves[0]).click(); return 1" },
    { wait: 30 },
  ];
  const WON = word('You won the battle.', '대전에서 승리했습니다.');
  await film('battle', WIN ? [
    ...pick(word('Shadow Ball', '섀도볼')),
    { until: `return [...document.querySelectorAll('.friend-chat-line.result')].some((line) => line.textContent.includes(${JSON.stringify(WON)})) && !!document.querySelector('.friend-layer:not([hidden])')`, most: 60 * 30 },
    { code: "return window.__m.rect('.friend-chat-line.result')", label: 'result' },
    { code: "return window.__m.rect('.friend-panel')", label: 'room' },
  ] : [
    ...pick(word('Shadow Ball', '섀도볼')),
    ...pick(word('Dark Pulse', '악의파동')),
  ], WIN ? 60 * 3 : 60 * 9);
}
await both('return 1');
for (const port of [HOST, GUEST]) await call(port, '/quit').catch(() => null);
process.exit(0);
