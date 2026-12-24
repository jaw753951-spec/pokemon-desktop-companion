import http from 'node:http';
import { BrowserWindow, WebContentsView } from 'electron';
import { BATTLE_TEAM_MAX, TRADE_SLOTS, validTeam, validTradeItems, validTradeOffer } from './validation.mjs';
import { slotHasItem, verifyOwnedTeam } from './save.mjs';
import os from 'node:os';
import { createHash, randomBytes } from 'node:crypto';

/** Both windows must speak the same version of the room's protocol. */
const PROTOCOL = 12;
/**
 * The relay that carries a room between two homes (the relay/ folder, on
 * Cloudflare). PDC_RELAY_URL points a test at another one; PDC_RELAY_ONLY
 * makes a guest skip the local network, to try the relay on one machine.
 */
const RELAY_URL = (process.env.PDC_RELAY_URL || 'wss://pdc-friend-relay.mirrorsteamwishlist.workers.dev').replace(/\/+$/, '');
const RELAY_ONLY = process.env.PDC_RELAY_ONLY === '1';
/** What a guest on the relay is told when its line drops; it reconnects on the next request. */
const LINK_DROPPED = '연결이 잠시 끊겼습니다. 다시 연결하는 중입니다.';
/** How long a guest waits for the first answer before giving up on a way in. */
const JOIN_TIMEOUT_MS = 6000;
// How long a guest gives the host's own address before also asking the relay.
const DIRECT_HEAD_START_MS = 900;
/** A turn's clock starts once both windows show the turn, or after this long. */
const TURN_READY_GRACE_MS = 15000;
/** How long a finished trade stays on screen before both go back to the room. */
const TRADE_CLOSE_MS = 2500;
const CHAT_KEEP = 60;
const CHAT_MAX = 120;
const CHAT_GAP_MS = 250;
const AUTO_ATTACK = -1;
/** A turn's choice from here up is a move slot (engine/battle.mjs FRIENDLY_MOVE). */
const FRIENDLY_MOVE = 100;
/** Mega Evolve, then use the move in the slot (FRIENDLY_MEGA), or attack automatically (FRIENDLY_MEGA_AUTO). */
const FRIENDLY_MEGA = 200;
const FRIENDLY_MEGA_AUTO = 299;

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
const DEFAULT_RULES = { teamSize: 3, entrySize: 3, turnSeconds: 15, prepSeconds: 90, format: 'single', moveChoice: 'manual', level: 0, stake: 0, heldItems: true, speciesClause: false };
function checkRules(rules) {
  if (!rules || typeof rules !== 'object') fail('대전 규칙 오류');
  const out = {};
  for (const [key, allowed] of /** @type {Array<[string, any[]]>} */ (Object.entries(RULE_CHOICES))) {
    if (!allowed.includes(rules[key])) fail('대전 규칙 오류');
    out[key] = rules[key];
  }
  if (out.entrySize > out.teamSize) fail('대전 규칙 오류');
  if (!Number.isSafeInteger(rules.stake) || rules.stake < 0 || rules.stake > 1000000) fail('판돈 오류');
  out.stake = rules.stake;
  return out;
}
function checkTeamMember(pokemon) {
  return pokemon && Number.isInteger(pokemon.speciesId) && pokemon.speciesId > 0 && pokemon.speciesId <= 10000 &&
    Array.isArray(pokemon.moves) && pokemon.ivs && Number.isInteger(pokemon.experience) && !pokemon.rider &&
    JSON.stringify(pokemon).length <= 16000;
}
const secret = () => randomBytes(18).toString('hex');
let server, room, remote, relay, remoteResult = null, pendingJoin = null;
// How long the host waits on a guest that has gone silent before counting it gone.
const GUEST_TIMEOUT_MS = 30000;

// ---------------------------------------------------------------------------
// Each other's screen, while one of you is out on the field. Only between
// windows that reach each other straight (this computer, this network): the
// pictures never go through the relay.
// ---------------------------------------------------------------------------
const SCREEN_EVERY_MS = 200;
const SCREEN_WIDTH = 384;
let screenSource = null, screenTimer = null, screenBusy = false;
let ownFrame = null, peerFrame = null, frameSeq = 0;
// The friend's screen is shown in a view of its own laid over the game, not
// in the page: the game's own picture, which goes to the friend, never holds
// it, so neither of you sees the other's screen inside your own.
let peerView = null, peerShown = -1;
// The picture is drawn whole, at its own proportions, on black: the bands
// either side are the letterbox.
const PEER_PAGE = 'data:text/html;charset=utf-8,' + encodeURIComponent('<!doctype html><html><body style="margin:0;overflow:hidden;background:transparent">'
  + '<canvas id="c" style="box-sizing:border-box;display:block;width:100vw;height:100vh;background:#000;'
  + 'border:2px solid #2f3d55;border-radius:5px"></canvas><script>'
  + 'const c=document.getElementById("c"),g=c.getContext("2d"),im=new Image();'
  + 'function draw(){const d=devicePixelRatio||1,w=Math.max(1,Math.round(c.clientWidth*d)),h=Math.max(1,Math.round(c.clientHeight*d));'
  + 'if(c.width!==w||c.height!==h){c.width=w;c.height=h;}g.fillStyle="#000";g.fillRect(0,0,w,h);'
  + 'if(!im.src||!im.naturalWidth)return;const k=Math.min(w/im.naturalWidth,h/im.naturalHeight),iw=im.naturalWidth*k,ih=im.naturalHeight*k;'
  + 'g.imageSmoothingQuality="high";g.drawImage(im,(w-iw)/2,(h-ih)/2,iw,ih);}'
  + 'im.onload=draw;addEventListener("resize",draw);'
  + 'window.show=s=>{if(s)im.src=s;else{im.removeAttribute("src");draw();}};draw();'
  + '</script></body></html>');

/** Where the friend's screen goes over the window, in the page's pixels; null takes it away. */
export function placeFriendScreen(sender, rect) {
  const window = BrowserWindow.fromWebContents(sender);
  if (!window || window.isDestroyed()) return;
  if (!rect) { peerView?.setVisible(false); return; }
  if (!peerView || peerView.webContents.isDestroyed()) {
    // A picture and nothing more: no bridge to the game, no way elsewhere.
    peerView = new WebContentsView({ webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, devTools: false } });
    peerView.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    peerView.webContents.on('will-navigate', event => event.preventDefault());
    peerView.setBackgroundColor('#00000000');
    peerView.webContents.loadURL(PEER_PAGE);
    peerView.webContents.on('did-finish-load', () => { peerShown = -1; showPeerFrame(); });
    window.on('closed', () => { peerView = null; });
  }
  if (!window.contentView.children.includes(peerView)) window.contentView.addChildView(peerView);
  const zoom = sender.getZoomFactor();
  peerView.setBounds({ x: Math.round(rect.x * zoom), y: Math.round(rect.y * zoom),
    width: Math.max(1, Math.round(rect.width * zoom)), height: Math.max(1, Math.round(rect.height * zoom)) });
  peerView.setVisible(true);
  showPeerFrame();
}
function showPeerFrame() {
  if (!peerView || peerView.webContents.isDestroyed() || peerView.webContents.isLoading()) return;
  const src = peerFrame?.data ?? '';
  const seq = peerFrame?.seq ?? null;
  if (seq === peerShown) return;
  peerShown = seq;
  peerView.webContents.executeJavaScript('show(' + JSON.stringify(src) + ')').catch(() => {});
}

/** The window to picture, and whether to keep picturing it and trading pictures. */
export function shareScreen(source, on) {
  if (source) screenSource = source;
  if (on && !screenTimer) {
    screenTimer = setInterval(() => { void screenTick(); }, SCREEN_EVERY_MS);
    screenTimer.unref?.();
  } else if (!on && screenTimer) {
    clearInterval(screenTimer);
    screenTimer = null;
    ownFrame = null; peerFrame = null;
    if (room) room.frames = [null, null];
    peerView?.setVisible(false);
    showPeerFrame();
  }
}
async function screenTick() {
  if (screenBusy || !screenSource || screenSource.isDestroyed()) return;
  screenBusy = true;
  try {
    const shot = await screenSource.capturePage();
    if (!shot.isEmpty()) {
      const image = shot.resize({ width: SCREEN_WIDTH, quality: 'good' });
      ownFrame = { seq: ++frameSeq, data: 'data:image/jpeg;base64,' + image.toJPEG(72).toString('base64') };
    }
    if (room && room.via === 'direct') {
      room.frames ??= [null, null];
      if (ownFrame) room.frames[0] = ownFrame;
      if (room.frames[1]) peerFrame = room.frames[1];
    } else if (remote && !remote.relay && ownFrame) {
      const theirs = await post(remote, { type: 'frame', frame: ownFrame, seen: peerFrame?.seq ?? null }, 2000);
      if (theirs) peerFrame = theirs;
    }
  } catch { /* a missed picture; the next one follows */ }
  finally { screenBusy = false; }
  showPeerFrame();
}
function validFrame(frame) {
  return frame && Number.isSafeInteger(frame.seq) && typeof frame.data === 'string'
    && frame.data.startsWith('data:image/jpeg;base64,') && frame.data.length < 200000;
}
const clone = x => JSON.parse(JSON.stringify(x));
const fail = msg => { throw new Error(msg); };

// ---------------------------------------------------------------------------
// Invite codes
//
// A code is a random-looking string of letters and digits. Inside it are a
// fresh token for the room and, scrambled with that token, the port and the
// host's addresses on the local network, so a friend can find the room with
// no server in between. Crockford's alphabet leaves out I, L, O and U, which
// are easy to misread, and reading accepts them as the digits they look like.
// ---------------------------------------------------------------------------
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const TOKEN_BYTES = 5;
const CODE_VERSION = 1;

function toBase32(bytes) {
  let bits = 0, value = 0, out = '';
  for (const byte of bytes) {
    value = (value << 8) | byte; bits += 8;
    while (bits >= 5) { out += ALPHABET[(value >>> (bits - 5)) & 31]; bits -= 5; }
    value &= (1 << bits) - 1;
  }
  if (bits > 0) out += ALPHABET[(value << (5 - bits)) & 31];
  return out;
}
function fromBase32(text) {
  let bits = 0, value = 0;
  const out = [];
  for (const ch of text) {
    const digit = ALPHABET.indexOf(ch);
    if (digit < 0) return null;
    value = (value << 5) | digit; bits += 5;
    if (bits >= 8) { out.push((value >>> (bits - 8)) & 255); bits -= 8; }
    value &= (1 << bits) - 1;
  }
  return Buffer.from(out);
}
const mask = token => createHash('sha256').update(token).digest();
const roomIdOf = tokenHex => createHash('sha256').update('pdc-room:' + tokenHex).digest('hex').slice(0, 16);

/** The machine's addresses a friend on the same network is likeliest to reach, best first. */
function localAddresses() {
  const ranked = [];
  for (const [name, list] of Object.entries(os.networkInterfaces())) {
    for (const entry of list ?? []) {
      // Node before 18.4 numbered the family.
      if ((entry.family !== 'IPv4' && /** @type {unknown} */ (entry.family) !== 4) || entry.internal) continue;
      const address = entry.address;
      if (address.startsWith('169.254.')) continue;
      let score = /^192\.168\./.test(address) ? 0 : /^10\./.test(address) ? 1
        : /^172\.(1[6-9]|2\d|3[01])\./.test(address) ? 2 : 3;
      if (/vEthernet|VirtualBox|VMware|WSL|Hyper-V|vmnet|docker|Loopback|Bluetooth/i.test(name)) score += 10;
      ranked.push({ address, score });
    }
  }
  ranked.sort((a, b) => a.score - b.score);
  const addresses = [...new Set(ranked.map(entry => entry.address))].slice(0, 2);
  return addresses.length ? addresses : ['127.0.0.1'];
}

function encodeInvite(token, port, addresses) {
  const body = Buffer.alloc(3 + addresses.length * 4);
  body[0] = (CODE_VERSION << 4) | addresses.length;
  body.writeUInt16BE(port, 1);
  addresses.forEach((address, index) => {
    address.split('.').forEach((part, offset) => { body[3 + index * 4 + offset] = Number(part); });
  });
  const key = mask(token);
  for (let i = 0; i < body.length; i++) body[i] ^= key[i];
  const text = toBase32(Buffer.concat([token, body]));
  return text.match(/.{1,4}/g).join('-');
}

export function decodeInvite(input) {
  const text = String(input).toUpperCase().replace(/[^0-9A-Z]/g, '')
    .replace(/O/g, '0').replace(/[IL]/g, '1');
  if (text.length < 16 || text.length > 40) return null;
  const bytes = fromBase32(text);
  if (!bytes || bytes.length < TOKEN_BYTES + 3) return null;
  const token = bytes.subarray(0, TOKEN_BYTES);
  const body = Buffer.from(bytes.subarray(TOKEN_BYTES));
  const key = mask(token);
  for (let i = 0; i < body.length; i++) body[i] ^= key[i];
  const count = body[0] & 15;
  if (body[0] >> 4 !== CODE_VERSION || count < 1 || count > 3 || body.length !== 3 + count * 4) return null;
  const port = body.readUInt16BE(1);
  if (port < 1) return null;
  const hosts = [];
  for (let index = 0; index < count; index++) hosts.push([...body.subarray(3 + index * 4, 7 + index * 4)].join('.'));
  return { token: token.toString('hex'), port, hosts };
}

// ---------------------------------------------------------------------------
// The room
// ---------------------------------------------------------------------------
function system(kind, side = -1) {
  pushChat({ side, system: kind });
}
function pushChat(entry) {
  room.chatSeq++;
  room.chat.push({ id: room.chatSeq, at: Date.now(), ...entry });
  if (room.chat.length > CHAT_KEEP) room.chat.splice(0, room.chat.length - CHAT_KEEP);
}
function freshTrade(lobby) {
  lobby.offers = [{ pokemon: [], items: [] }, { pokemon: [], items: [] }];
  lobby.revision++;
  lobby.deadline = null;
  lobby.rejected = false;
  lobby.confirmed = [false, false];
  lobby.result = null;
  lobby.tradeClosesAt = null;
}
function freshBattle(lobby) {
  lobby.battle = null;
  lobby.rules = { ...(lobby.rules ?? DEFAULT_RULES) };
  lobby.rulesRevision = (lobby.rulesRevision ?? 0) + 1;
  lobby.rulesAccepted = [false, false];
  lobby.phase = 'rules';
  lobby.registered = [null, null];
  lobby.entries = [null, null];
  lobby.previewDeadline = null;
  lobby.turn = 0;
  lobby.turnDeadline = null;
  lobby.choices = {};
  lobby.ready = {};
  lobby.battleDone = [false, false];
}
/** A guest silent for longer than any dropped line lasts has gone: the room is freed. */
function expireGuest() {
  if (!room?.guest || room.left || Date.now() - (room.lastGuestSeen ?? Date.now()) < GUEST_TIMEOUT_MS) return;
  room.deadline = null;
  if (!room.left) system('left', 1);
  room.guestLeft = true;
  room.left = true;
}
function advance() {
  expireGuest();
  if (room.deadline && Date.now() >= room.deadline) {
    room.deadline = null;
    room.result = { id: secret(), received: [room.offers[1], room.offers[0]], done: [false, false] };
  }
  if (room.tradeClosesAt && Date.now() >= room.tradeClosesAt) {
    room.activity = null;
    freshTrade(room);
  }
  // Out of time to choose: whoever has not picked fights with the first of
  // the team they registered, in the order they registered it.
  if (room.phase === 'preview' && room.previewDeadline && Date.now() >= room.previewDeadline) {
    for (const side of [0, 1]) {
      room.entries[side] ??= room.registered[side].slice(0, room.rules.entrySize).map((_, index) => index);
    }
    beginBattle(room);
  }
}
function beginBattle(lobby) {
  const teams = [0, 1].map(side => lobby.entries[side].map(index => lobby.registered[side][index]));
  lobby.phase = 'battle';
  lobby.previewDeadline = null;
  lobby.battle = { id: secret(), teams, seed: randomBytes(4).readUInt32LE(), rules: lobby.rules };
  lobby.turn = 0;
  lobby.turnDeadline = null;
  lobby.choices = {};
  lobby.ready = {};
  lobby.battleDone = [false, false];
}
function view(side) {
  advance();
  return { protocol: PROTOCOL, side, activity: room.activity, mode: room.activity,
    connected: !!room.guest && !room.left, left: !!room.left, offers: room.offers,
    revision: room.revision, deadline: room.deadline,
    remainingMs: room.deadline === null ? null : Math.max(0, room.deadline - Date.now()),
    rejected: room.rejected, confirmed: room.confirmed, result: room.result,
    battle: room.battle, stake: room.rules.stake, rules: room.rules, rulesRevision: room.rulesRevision,
    rulesAccepted: room.rulesAccepted, phase: room.phase,
    registered: room.registered.map(Boolean), entered: room.entries.map(Boolean),
    // Each sees the other's registered team once both are in: team preview.
    preview: room.phase === 'preview' ? room.registered : null,
    prepRemainingMs: room.previewDeadline === null ? null : Math.max(0, room.previewDeadline - Date.now()),
    battleDone: room.battleDone, chat: room.chat,
    // Whether a friend outside this network can come in: the host's link to the relay.
    online: side === 0 ? !!relay?.online : true, via: room.via ?? null,
    // Who is out on the field with the room left open behind them.
    away: room.away ?? [false, false] };
}
function finishBattleTurn(lobby, choices) {
  if (!choices.every(choice => choice !== null)) return;
  lobby.turn++;
  lobby.turnDeadline = null;
}
/** Whether a clock set for this battle's turn still has anything to do. */
function stillTurn(lobby, battle, turn) {
  return room === lobby && !lobby.left && lobby.battle === battle && !!battle && lobby.turn === turn;
}
function expireBattleTurn(lobby, turn) {
  if (room !== lobby || lobby.left || turn !== lobby.turn || lobby.turnDeadline === null) return;
  if (performance.now() < lobby.turnDeadline) return;
  const choices = lobby.choices[turn];
  if (!choices) return;
  for (const side of [0, 1]) {
    if (choices[side] === null) choices[side] = AUTO_ATTACK;
  }
  finishBattleTurn(lobby, choices);
}
/** Start a turn's clock. Choices made before it started are kept. */
function startBattleTurn(lobby, turn) {
  if (!lobby.battle || !lobby.choices[turn] || lobby.turn !== turn || lobby.turnDeadline !== null) return;
  // Every clock belongs to one battle: one still running when that battle is
  // over, and a new one has begun at the same turn number, does nothing.
  const battle = lobby.battle;
  const turnMs = lobby.rules.turnSeconds * 1000;
  lobby.turnDeadline = performance.now() + turnMs;
  const expire = () => {
    if (!stillTurn(lobby, battle, turn) || lobby.turnDeadline === null) return;
    const remaining = lobby.turnDeadline - performance.now();
    if (remaining > 0) setTimeout(expire, Math.ceil(remaining)).unref();
    else expireBattleTurn(lobby, turn);
  };
  setTimeout(expire, turnMs).unref();
}
/**
 * A window asking about the current turn has finished showing the last one.
 * The clock waits for both, so neither player loses their seconds to the
 * other window's animation.
 */
function markReady(lobby, turn, side) {
  if (!lobby.choices[turn]) {
    lobby.choices[turn] = [null, null];
    lobby.ready[turn] = [false, false];
  }
  const ready = lobby.ready[turn];
  if (ready[side]) return;
  ready[side] = true;
  if (ready.every(Boolean)) startBattleTurn(lobby, turn);
  else {
    const battle = lobby.battle;
    setTimeout(() => {
      if (stillTurn(lobby, battle, turn)) startBattleTurn(lobby, turn);
    }, TURN_READY_GRACE_MS).unref();
  }
}
function needActivity(name) {
  if (room.activity !== name) fail('다른 화면으로 바뀌었습니다. 다시 시도하세요.');
}
function dispatch(side, a) {
  if (!room) fail('방이 없습니다.');
  const other = 1 - side;
  advance();
  if (a.type === 'join') return view(side);
  if (a.type === 'state') return view(side);
  if (a.type === 'away') {
    room.away ??= [false, false];
    if (a.on) {
      if (room.via !== 'direct') fail('같은 네트워크로 연결된 경우에만 필드로 나갈 수 있습니다.');
      if (room.activity) fail('다른 화면으로 바뀌었습니다. 다시 시도하세요.');
    }
    room.away[side] = !!a.on;
    return view(side);
  }
  if (a.type === 'frame') {
    if (!validFrame(a.frame)) fail('잘못된 요청');
    room.frames ??= [null, null];
    room.frames[side] = a.frame;
    const theirs = room.frames[other];
    return theirs && theirs.seq !== a.seen ? theirs : null;
  }
  if (a.type === 'leave') {
    room.deadline = null;
    if (!room.left) system('left', side);
    room.left = true;
    if (side === 1) room.guestLeft = true;
    return view(side);
  }
  if (a.type === 'battleDone') {
    if (!room.battle || a.id !== room.battle.id) return view(side);
    room.battleDone[side] = true;
    if (room.battleDone.every(Boolean) || room.left) {
      freshBattle(room);
      room.activity = null;
    }
    return view(side);
  }
  if (room.left && a.type !== 'ack') fail('친구가 방에서 나갔습니다.');
  if (a.type === 'chat') {
    const text = typeof a.text === 'string'
      ? a.text.replace(/[\u0000-\u001f\u007f‪-‮⁦-⁩]/g, ' ').trim().slice(0, CHAT_MAX) : '';
    if (!text) fail('메시지를 입력하세요.');
    room.lastChat ??= [0, 0];
    if (Date.now() - room.lastChat[side] < CHAT_GAP_MS) fail('조금 천천히 보내 주세요.');
    room.lastChat[side] = Date.now();
    pushChat({ side, text });
    return view(side);
  }
  if (a.type === 'turnChoice') {
    if (!room.battle || a.id !== room.battle.id || !Number.isInteger(a.turn) ||
        a.turn < 0 || a.turn > room.turn) fail('전투 턴 오류');
    if (a.turn === room.turn) markReady(room, a.turn, side);
    expireBattleTurn(room, a.turn);
    const choices = room.choices[a.turn];
    if (a.turn === room.turn && choices[side] === null && a.index !== undefined) {
      const manual = room.battle.rules.moveChoice === 'manual';
      const move = manual && ((a.index >= FRIENDLY_MOVE && a.index < FRIENDLY_MOVE + 4) ||
        (a.index >= FRIENDLY_MEGA && a.index < FRIENDLY_MEGA + 4));
      const megaAuto = !manual && a.index === FRIENDLY_MEGA_AUTO;
      if (!Number.isInteger(a.index) || (!move && !megaAuto && (a.index < -2 || a.index >= room.battle.teams[side].length)))
        fail('교체 포켓몬 오류');
      choices[side] = a.index;
      if (a.index === -2 && choices[other] === null) choices[other] = AUTO_ATTACK;
      finishBattleTurn(room, choices);
    }
    const complete = a.turn < room.turn;
    return {
      choices: complete ? choices : null,
      turn: room.turn,
      remainingMs: complete ? 0 : room.turnDeadline === null ? null : Math.max(0, room.turnDeadline - performance.now()),
      submitted: choices[side] !== null,
    };
  }
  if (!room.guest) fail('친구가 아직 연결되지 않았습니다.');
  if (a.type === 'activity') {
    const next = a.activity === 'trade' || a.activity === 'battle' ? a.activity : null;
    if (next) {
      if (room.activity === next) return view(side);
      if (room.away?.some(Boolean)) fail('친구가 필드에 나가 있습니다.');
      if (room.activity) fail('친구가 다른 활동을 열었습니다.');
      room.activity = next;
      if (next === 'trade') freshTrade(room); else freshBattle(room);
      system(next === 'trade' ? 'tradeOpened' : 'battleOpened', side);
      return view(side);
    }
    if (!room.activity) return view(side);
    if (room.activity === 'trade') {
      if (room.deadline || room.result) fail('거래가 마무리되는 중입니다.');
      freshTrade(room);
    } else {
      if (room.battle) fail('대전 중에는 친구 방으로 돌아갈 수 없습니다.');
      freshBattle(room);
    }
    room.activity = null;
    system('backToRoom', side);
    return view(side);
  }
  if (a.type === 'tradeOffer') {
    needActivity('trade');
    if (room.result || room.deadline || room.confirmed[side]) fail('거래 제안을 변경할 수 없습니다.');
    const { pokemon, items } = a;
    // Checked against the game's own tables: a real species, moves it can
    // learn, stats in range, items that can be traded.
    if (!validTeam(pokemon, TRADE_SLOTS)) fail('포켓몬 정보가 올바르지 않습니다.');
    if (!validTradeItems(items, pokemon.length)) fail('거래 아이템이나 수량이 올바르지 않습니다.');
    room.offers[side] = { pokemon: clone(pokemon), items: items.map(({ slug, count }) => ({ slug, count })) };
    room.confirmed = [false, false];
    room.rejected = false;
    room.revision++;
  } else if (a.type === 'confirm') {
    needActivity('trade');
    if (room.result || room.deadline || a.revision !== room.revision ||
        !room.offers.some(offer => offer.pokemon.length || offer.items.length)) fail('제안이 변경되었습니다. 거래 내용을 다시 확인하세요.');
    room.confirmed[side] = true;
    if (room.confirmed.every(Boolean)) room.deadline = Date.now() + 5000;
  } else if (a.type === 'unconfirm') {
    needActivity('trade');
    if (room.result || a.revision !== room.revision)
      fail('제안이 변경되었습니다. 거래 내용을 다시 확인하세요.');
    room.confirmed[side] = false;
    room.deadline = null;
  } else if (a.type === 'tradeReject') {
    needActivity('trade');
    if (room.result) fail('이미 완료 단계에 들어간 거래입니다.');
    room.offers = [{ pokemon: [], items: [] }, { pokemon: [], items: [] }];
    room.confirmed = [false, false];
    room.deadline = null;
    room.rejected = true;
    room.revision++;
  } else if (a.type === 'ack') {
    if (!room.result || a.id !== room.result.id) fail('교환 기록을 찾을 수 없습니다.');
    room.result.done[side] = true;
    if (room.result.done.every(Boolean) && !room.tradeClosesAt) {
      room.tradeClosesAt = Date.now() + TRADE_CLOSE_MS;
      system('tradeDone');
    }
  } else if (a.type === 'proposeRules') {
    needActivity('battle');
    // The host sets the rules; the guest sees them once proposed and agrees.
    if (side !== 0) fail('규칙은 호스트만 정할 수 있습니다.');
    if (room.phase !== 'rules') fail('대전 설정이 변경되었습니다.');
    room.rules = checkRules(a.rules);
    room.rulesRevision++;
    room.rulesAccepted = [false, false];
    room.rulesAccepted[side] = true;
  } else if (a.type === 'acceptRules') {
    needActivity('battle');
    if (room.phase !== 'rules' || a.revision !== room.rulesRevision || !room.rulesAccepted[0]) fail('대전 설정이 변경되었습니다.');
    room.rulesAccepted[side] = true;
    if (room.rulesAccepted.every(Boolean)) room.phase = 'register';
  } else if (a.type === 'registerTeam') {
    needActivity('battle');
    if (room.phase !== 'register' || room.registered[side]) fail('대전 설정이 변경되었습니다.');
    const team = a.team;
    if (!Array.isArray(team) || team.length !== room.rules.teamSize || !team.every(checkTeamMember)
        || !validTeam(team, BATTLE_TEAM_MAX)) fail('대전 포켓몬 정보 오류');
    if (room.rules.speciesClause && new Set(team.map(p => p.speciesId)).size !== team.length)
      fail('같은 포켓몬은 한 마리만 낼 수 있습니다.');
    room.registered[side] = clone(team);
    if (room.registered.every(Boolean)) {
      room.phase = 'preview';
      room.previewDeadline = Date.now() + room.rules.prepSeconds * 1000;
    }
  } else if (a.type === 'chooseEntry') {
    needActivity('battle');
    if (room.phase !== 'preview' || room.entries[side]) fail('대전 설정이 변경되었습니다.');
    const order = a.order;
    if (!Array.isArray(order) || order.length !== room.rules.entrySize || new Set(order).size !== order.length ||
        order.some(index => !Number.isInteger(index) || index < 0 || index >= room.registered[side].length))
      fail('엔트리 오류');
    room.entries[side] = order.slice();
    if (room.entries.every(Boolean)) beginBattle(room);
  } else fail('알 수 없는 요청');
  return view(side);
}
function stop() {
  shareScreen(null, false);
  if (server) server.close();
  relay?.stop();
  remote?.relay?.close();
  server = null; room = null; remote = null; relay = null; remoteResult = null;
}

/** A guest's request, however it came: who it is, then the room's answer. */
function serveGuest(msg, via = 'direct') {
  if (typeof msg?.id !== 'string' || !/^[a-f0-9]{36}$/.test(msg.id)) fail('접속 오류');
  if (!room) fail('방이 없습니다.');
  if (via !== 'direct' && (msg.action?.type === 'frame' || msg.action?.type === 'away')) fail('잘못된 요청');
  if (!room.guest && msg.action?.type === 'join') {
    room.guest = msg.id;
    room.via = via;
    system('joined', 1);
    // A friend on this network (or this computer) talks to the room straight;
    // the relay line has nothing more to carry for this room.
    if (via === 'direct') { relay?.stop(); relay = null; }
  }
  if (room.guest !== msg.id) fail('이미 사용 중인 방입니다.');
  expireGuest();
  room.lastGuestSeen = Date.now();
  return dispatch(1, msg.action);
}

/**
 * The host's line to the relay. It reconnects on its own, waiting a little
 * longer each time, for as long as the room is open; a guest's request comes
 * down it tagged with the guest's connection, and the answer goes back up
 * with the same tag.
 */
function openRelay(token) {
  const key = randomBytes(24).toString('hex');
  const url = RELAY_URL + '/room/' + roomIdOf(token) + '/host?key=' + key;
  const link = { online: false, stopped: false, ws: null, retry: 0, timer: null };
  const later = () => {
    if (link.stopped) return;
    const wait = Math.min(15000, 1000 * 2 ** link.retry++);
    link.timer = setTimeout(connect, wait);
    link.timer.unref?.();
  };
  function connect() {
    if (link.stopped) return;
    let ws;
    try { ws = new WebSocket(url); } catch { later(); return; }
    link.ws = ws;
    ws.onopen = () => { link.online = true; link.retry = 0; };
    ws.onmessage = (event) => {
      let parcel;
      try { parcel = JSON.parse(String(event.data)); } catch { return; }
      if (typeof parcel?.g !== 'string' || typeof parcel.m !== 'string') return;
      let rid = null, answer;
      try {
        if (parcel.m.length > 250000) fail('요청 크기 초과');
        const msg = JSON.parse(parcel.m);
        rid = typeof msg?.rid === 'string' ? msg.rid : null;
        if (!room || msg.token !== room.token) fail('접속 코드 오류');
        answer = { rid, ok: true, value: serveGuest(msg, 'relay') };
      } catch (e) { answer = { rid, ok: false, error: e.message }; }
      try { ws.send(JSON.stringify({ g: parcel.g, m: JSON.stringify(answer) })); } catch { /* the line just dropped */ }
    };
    ws.onclose = () => {
      if (link.ws !== ws) return;
      link.online = false;
      link.ws = null;
      later();
    };
    ws.onerror = () => { /* onclose follows */ };
  }
  link.stop = () => {
    link.stopped = true;
    link.online = false;
    clearTimeout(link.timer);
    try { link.ws?.close(); } catch { /* already closed */ }
  };
  connect();
  return link;
}

/**
 * A guest's line to the room through the relay: requests go up with an id,
 * and each answer finds its request by that id. It opens when first used and
 * again after a drop.
 */
function relayClient(tokenHex) {
  const url = RELAY_URL + '/room/' + roomIdOf(tokenHex) + '/guest';
  const waiting = new Map();
  let socket = null, opening = null, seq = 0, closed = false;
  const open = () => {
    if (socket) return Promise.resolve(socket);
    opening ??= new Promise((resolve, reject) => {
      let ws;
      try { ws = new WebSocket(url); } catch (e) { opening = null; reject(e); return; }
      const timer = setTimeout(() => { try { ws.close(); } catch { /* closing anyway */ } }, JOIN_TIMEOUT_MS);
      ws.onopen = () => { clearTimeout(timer); socket = ws; opening = null; resolve(ws); };
      ws.onmessage = (event) => {
        let answer;
        try { answer = JSON.parse(String(event.data)); } catch { return; }
        const done = waiting.get(answer?.rid);
        if (done) { waiting.delete(answer.rid); done(answer); }
      };
      ws.onclose = () => {
        clearTimeout(timer);
        if (socket === ws) socket = null;
        opening = null;
        for (const [rid, done] of waiting) done({ rid, ok: false, error: 'LINK_LOST' });
        waiting.clear();
        reject(new Error(LINK_DROPPED));
      };
      ws.onerror = () => { /* onclose follows */ };
    });
    return opening;
  };
  return {
    async call(body, timeout) {
      if (closed) throw new Error(LINK_DROPPED);
      const ws = await open();
      const rid = String(++seq);
      return await new Promise((resolve, reject) => {
        const timer = setTimeout(() => { waiting.delete(rid); reject(new Error(LINK_DROPPED)); }, timeout);
        waiting.set(rid, (answer) => { clearTimeout(timer); resolve(answer); });
        try { ws.send(JSON.stringify({ rid, ...body })); }
        catch (e) { clearTimeout(timer); waiting.delete(rid); reject(e); }
      });
    },
    close() {
      closed = true;
      try { socket?.close(); } catch { /* already closed */ }
      socket = null;
    },
  };
}
/**
 * Where a Pokémon this window was just given in a finished trade sits among
 * what it received, or -1: the save keeps it as acquired by trade only then.
 */
export function tradeAcquisitionIndex(id, pokemon) {
  const result = remote ? remoteResult : room?.result;
  if (!result || result.id !== id) return -1;
  const encoded = JSON.stringify(pokemon);
  return result.received[remote ? 1 : 0].pokemon.findIndex(p => JSON.stringify(p) === encoded);
}
// One host, join or leave at a time: a second click while the first is still
// on its way would otherwise open two rooms.
let roomActionPending = false;
export async function friendCommand(a) {
  if (!a || typeof a.type !== 'string') fail('잘못된 요청');
  if (a.type !== 'host' && a.type !== 'join' && a.type !== 'stop') return dispatchCommand(a);
  if (roomActionPending) fail('친구 연결을 처리 중입니다. 잠시 후 다시 시도하세요.');
  roomActionPending = true;
  try {
    return await dispatchCommand(a);
  } finally {
    roomActionPending = false;
  }
}
async function dispatchCommand(a) {
  // Only Pokémon this save has a record of getting go out to a friend.
  if (a.type === 'tradeOffer' || a.type === 'registerTeam') {
    const team = a.type === 'tradeOffer' ? a.pokemon : a.team;
    if (!Array.isArray(team) || !await verifyOwnedTeam(a.slot, team)) fail('획득 기록을 확인할 수 없는 포켓몬이 있습니다.');
    const { slot, ...payload } = a;
    // A team for battle carries whether its trainer has a Mega Ring, read
    // from the save rather than taken on the window's word.
    if (payload.type === 'registerTeam') {
      const megaRing = await slotHasItem(slot, 'mega-ring');
      payload.team = payload.team.map(pokemon => ({ ...pokemon, megaRing }));
    }
    a = payload;
  }
  if (a.type === 'stop') {
    pendingJoin = null;
    if (room) advance();
    if (remote) {
      try { await send({ type: 'leave' }); } catch { /* The room may already be closed. */ }
    }
    if (room?.guest && (!room.guestLeft || (room.result && !room.result.done[1]))) {
      // Keep the final room state reachable while the guest returns to the field.
      room.deadline = null;
      if (!room.left) system('left', 0);
      room.left = true;
      const closingRoom = room;
      setTimeout(() => {
        if (room === closingRoom) stop();
      }, 60000).unref();
      return true;
    }
    stop();
    return true;
  }
  if (a.type === 'host') {
    stop();
    const tokenBytes = randomBytes(TOKEN_BYTES);
    const token = tokenBytes.toString('hex');
    room = { token, activity: null, guest: null, left: false, guestLeft: false, revision: 0, chat: [], chatSeq: 0 };
    freshTrade(room);
    freshBattle(room);
    const srv = http.createServer(async (req, res) => {
      res.setHeader('content-type', 'application/json');
      try {
        if (req.method !== 'POST' || req.headers.authorization !== 'Bearer ' + token) fail('접속 코드 오류');
        // Whole bytes first: a character split between two chunks would
        // otherwise come out as two broken halves.
        const chunks = [];
        let bytes = 0;
        for await (const chunk of req) { bytes += chunk.length; if (bytes > 250000) fail('요청 크기 초과'); chunks.push(chunk); }
        res.end(JSON.stringify({ ok: true, value: serveGuest(JSON.parse(Buffer.concat(chunks).toString('utf8'))) }));
      } catch (e) { res.statusCode = 400; res.end(JSON.stringify({ ok: false, error: e.message })); }
    });
    await new Promise((resolve, reject) => { srv.once('error', reject); srv.listen(0, '0.0.0.0', () => resolve(undefined)); });
    server = srv;
    relay = openRelay(token);
    const code = encodeInvite(tokenBytes, /** @type {import('node:net').AddressInfo} */ (srv.address()).port, localAddresses());
    return { code, state: view(0) };
  }
  if (a.type === 'join') {
    stop();
    const invite = decodeInvite(a.code ?? '');
    if (!invite) fail('초대 코드 형식 오류');
    // A reply can be lost after the host has already let this window in:
    // trying the same code again comes back as the same guest.
    if (pendingJoin?.code !== a.code) pendingJoin = { code: a.code, id: secret() };
    const id = pendingJoin.id;
    // The same network first, straight to the host: two windows on one
    // computer or friends on one network never touch the relay. The relay is
    // asked only once every direct way has failed, or the host has been
    // silent for a moment (a friend somewhere else).
    const hosts = RELAY_ONLY ? [] : [...new Set([...invite.hosts, '127.0.0.1'])];
    const online = { relay: relayClient(invite.token), token: invite.token, id };
    const direct = hosts.map(host => ({ url: `http://${host}:${invite.port}/`, token: invite.token, id }));
    const join = async (target) => ({ target, value: await post(target, { type: 'join' }, target.relay ? JOIN_TIMEOUT_MS : 2500) });
    const straight = direct.length ? Promise.any(direct.map(join)) : Promise.reject(new AggregateError([]));
    let wait;
    const turn = new Promise((resolve) => {
      wait = setTimeout(resolve, DIRECT_HEAD_START_MS);
      straight.catch(resolve);
    });
    const viaRelay = (async () => {
      await turn;
      clearTimeout(wait);
      if (remote) throw new Error('joined directly');
      return join(online);
    })();
    try {
      const joined = await Promise.any([straight, viaRelay]);
      clearTimeout(wait);
      remote = joined.target;
      if (remote !== online) online.relay.close();
      pendingJoin = null;
      return checkedView(joined.value, remote);
    } catch (error) {
      clearTimeout(wait);
      const all = [...(error.errors ?? [])].flatMap(e => e?.errors ?? [e]);
      error = { errors: all };
      online.relay.close();
      const told = (error.errors ?? []).find(e => e?.fromRoom);
      fail(told?.message ?? '친구 방에 연결할 수 없습니다. 초대 코드와 인터넷 연결을 확인하세요.');
    }
  }
  if (remote) return await send(a);
  if (room) return dispatch(0, a);
  fail('먼저 방을 만들거나 참가하세요.');
}
async function post(target, action, timeout = 8000) {
  if (target.relay) {
    const answer = await target.relay.call({ token: target.token, id: target.id, action }, timeout);
    if (!answer.ok) {
      // The relay's own words mean the host is not there; the room's are the room's.
      const lost = answer.error === 'HOST_OFFLINE' || answer.error === 'LINK_LOST';
      const error = /** @type {Error & {fromRoom?: boolean}} */ (new Error(answer.error === 'LINK_LOST' ? LINK_DROPPED
        : lost ? '친구 방에 연결할 수 없습니다. 초대 코드와 인터넷 연결을 확인하세요.' : answer.error || '연결 오류'));
      error.fromRoom = !lost;
      throw error;
    }
    return answer.value;
  }
  const response = await fetch(target.url, { method: 'POST',
    headers: { authorization: 'Bearer ' + target.token, 'content-type': 'application/json' },
    body: JSON.stringify({ id: target.id, action }), signal: AbortSignal.timeout(timeout) });
  const data = await response.json();
  if (!data.ok) {
    const error = /** @type {Error & {fromRoom?: boolean}} */ (new Error(data.error || '연결 오류'));
    error.fromRoom = true;
    throw error;
  }
  return data.value;
}
async function send(action) {
  const r = remote;
  return checkedView(await post(r, action), r);
}
/**
 * The host's answer, checked before this window acts on it: every Pokémon and
 * item it is offered or handed must be one the game could have made.
 */
function checkedView(result, r) {
  if (result?.offers && (!Array.isArray(result.offers) || result.offers.length !== 2 ||
      !result.offers.every(validTradeOffer))) fail('거래 아이템이나 수량이 올바르지 않습니다.');
  if (result?.result) {
    const received = result.result.received;
    if (!Array.isArray(received) || received.length !== 2 || !received.every(validTradeOffer)
        || JSON.stringify(received[0]) !== JSON.stringify(result.offers?.[1])
        || JSON.stringify(received[1]) !== JSON.stringify(result.offers?.[0]))
      fail('거래 아이템이나 수량이 올바르지 않습니다.');
  }
  if (result?.battle && (!Array.isArray(result.battle.teams) || result.battle.teams.length !== 2 ||
      result.battle.teams.some(team => !team.length || !validTeam(team, BATTLE_TEAM_MAX))))
    fail('대전 포켓몬 정보 오류');
  if (Array.isArray(result?.preview) && result.preview.some(team => team && !validTeam(team, BATTLE_TEAM_MAX)))
    fail('대전 포켓몬 정보 오류');
  if (result?.result && remote === r) remoteResult = result.result;
  return result;
}
