import http from 'node:http';
import os from 'node:os';
import { randomBytes } from 'node:crypto';

const BATTLE_TURN_MS = 5000;
const AUTO_ATTACK = -1;
const secret = () => randomBytes(18).toString('hex');
let server, room, remote;
const clone = x => JSON.parse(JSON.stringify(x));
const fail = msg => { throw new Error(msg); };
function advanceTrade() {
  if (!room.deadline || Date.now() < room.deadline) return;
  room.deadline = null;
  room.result = { id: secret(), received: [room.offers[1], room.offers[0]], done: [false, false] };
}
function view(side) {
  advanceTrade();
  return { side, mode: room.mode, connected: !!room.guest && !room.left, left: !!room.left, offers: room.offers,
    tradeVersion: 4, revision: room.revision, deadline: room.deadline, remainingMs: room.deadline===null ? null : Math.max(0,room.deadline-Date.now()), rejected: room.rejected, confirmed: room.confirmed, result: room.result, battle: room.battle, stake: room.stake, rematch: room.rematch,
    teamCount: room.teamCount, countApproved: room.countApproved };
}
function finishBattleTurn(lobby, choices) {
  if (!choices.every(choice=>choice!==null)) return;
  lobby.turn++;
  lobby.turnDeadline=null;
}
function expireBattleTurn(lobby, turn) {
  if (room!==lobby || lobby.left || turn!==lobby.turn || lobby.turnDeadline===null) return;
  if (performance.now()<lobby.turnDeadline) return;
  const choices=lobby.choices[turn];
  for (const side of [0,1]) {
    if (choices[side]===null) choices[side]=AUTO_ATTACK;
  }
  finishBattleTurn(lobby,choices);
}
function startBattleTurn(lobby, turn) {
  lobby.choices[turn]=[null,null];
  lobby.turnDeadline=performance.now()+BATTLE_TURN_MS;
  const expire=()=>{
    if(room!==lobby || lobby.left || lobby.turn!==turn || lobby.turnDeadline===null) return;
    const remaining=lobby.turnDeadline-performance.now();
    if(remaining>0) setTimeout(expire,Math.ceil(remaining)).unref();
    else expireBattleTurn(lobby,turn);
  };
  setTimeout(expire,BATTLE_TURN_MS).unref();
}
function dispatch(side, a) {
  if (!room) fail('방이 없습니다.');
  const other = 1-side;
  advanceTrade();
  if (a.type === 'join') return view(side);
  if (a.type === 'state') return view(side);
  if (a.type === 'leave') {
    room.deadline = null;
    room.left = true;
    if (side === 1) room.guestLeft = true;
    return view(side);
  }
  if (room.left && a.type !== 'ack') fail('친구가 방에서 나갔습니다.');
  if (a.type === 'turnChoice') {
    if (!room.battle || a.id !== room.battle.id || !Number.isInteger(a.turn) ||
        a.turn < 0 || a.turn > room.turn) fail('전투 턴 오류');
    if (a.turn===room.turn && !room.choices[a.turn]) startBattleTurn(room,a.turn);
    expireBattleTurn(room,a.turn);
    const choices=room.choices[a.turn];
    if (a.turn===room.turn && choices[side]===null && a.index!==undefined) {
      if (!Number.isInteger(a.index) || a.index < -2 || a.index >= room.battle.teams[side].length)
        fail('교체 포켓몬 오류');
      choices[side]=a.index;
      if (a.index===-2 && choices[other]===null) choices[other]=AUTO_ATTACK;
      finishBattleTurn(room,choices);
    }
    const complete=a.turn<room.turn;
    return {
      choices: complete ? choices : null,
      turn: room.turn,
      remainingMs: complete ? 0 : Math.max(0,room.turnDeadline-performance.now()),
      submitted: choices[side]!==null,
    };
  }
  if (a.type === 'rematch') {
    if (room.mode !== 'battle' || !room.battle || a.id !== room.battle.id) fail('재대전 요청 오류');
    room.rematch[side] = true;
    if (room.rematch.every(Boolean)) {
      room.battle = null;
      room.turn = 0;
      room.turnDeadline = null;
      room.choices = {};
      room.fighters = [null, null];
      room.rematch = [false, false];
      room.teamCount = null;
      room.countApproved = [false, false];
    }
    return view(side);
  }
  if (!room.guest) fail('친구가 아직 연결되지 않았습니다.');
  if (a.type === 'tradeOffer') {
    if (room.mode !== 'trade' || room.result || room.deadline || room.confirmed[side]) fail('거래 제안을 변경할 수 없습니다.');
    const { pokemon, items } = a;
    if (!Array.isArray(pokemon) || pokemon.length > 9 || pokemon.some(p => !p ||
        !Number.isInteger(p.speciesId) || p.speciesId < 1 || p.speciesId > 10000 || p.rider ||
        !Array.isArray(p.moves) || !p.ivs || !Number.isInteger(p.experience) || JSON.stringify(p).length > 12000)) {
      fail('포켓몬 정보가 올바르지 않습니다.');
    }
    if (!Array.isArray(items) || items.length + pokemon.length > 9 ||
        items.some(entry => !entry || typeof entry.slug !== 'string' || !/^[a-z0-9-]{1,80}$/.test(entry.slug) ||
          !Number.isSafeInteger(entry.count) || entry.count < 1 || entry.count > 999999) ||
        new Set(items.map(entry => entry.slug)).size !== items.length) fail('거래 아이템이나 수량이 올바르지 않습니다.');
    room.offers[side] = { pokemon: clone(pokemon), items: items.map(({ slug, count }) => ({ slug, count })) };
    room.confirmed = [false, false];
    room.rejected = false;
    room.revision++;
  } else if (a.type === 'confirm') {
    if (room.mode !== 'trade' || room.result || room.deadline || a.revision !== room.revision ||
        !room.offers.some(offer => offer.pokemon.length || offer.items.length)) fail('제안이 변경되었습니다. 거래 내용을 다시 확인하세요.');
    room.confirmed[side] = true;
    if (room.confirmed.every(Boolean)) room.deadline = Date.now() + 5000;
  } else if (a.type === 'unconfirm') {
    if (room.mode !== 'trade' || room.result || a.revision !== room.revision)
      fail('제안이 변경되었습니다. 거래 내용을 다시 확인하세요.');
    room.confirmed[side] = false;
    room.deadline = null;
  } else if (a.type === 'tradeReject') {
    if (room.mode !== 'trade' || room.result) fail('이미 완료 단계에 들어간 거래입니다.');
    room.offers = [{ pokemon: [], items: [] }, { pokemon: [], items: [] }];
    room.confirmed = [false, false];
    room.deadline = null;
    room.rejected = true;
    room.revision++;
  } else if (a.type === 'ack') {
    if (!room.result || a.id !== room.result.id) fail('교환 기록을 찾을 수 없습니다.');
    room.result.done[side] = true;
  } else if (a.type === 'proposeCount') {
    if (room.mode !== 'battle' || room.battle || room.fighters.some(Boolean) ||
        !Number.isInteger(a.count) || a.count < 1 || a.count > 4) fail('출전 수 오류');
    if (a.stake !== undefined && (!Number.isSafeInteger(a.stake) || a.stake < 0 || a.stake > 1000000))
      fail('판돈 오류');
    room.stake = a.stake ?? room.stake;
    room.teamCount = a.count;
    room.countApproved = [false, false];
    room.countApproved[side] = true;
  } else if (a.type === 'approveCount') {
    if (!room.teamCount || a.count !== room.teamCount || (a.stake ?? 0) !== room.stake) fail('대전 설정이 변경되었습니다.');
    room.countApproved[side] = true;
  } else if (a.type === 'battlePrepare') {
    if (room.mode !== 'battle' || room.battle) fail('대전을 시작할 수 없습니다.');
    if ((a.stake ?? 0) !== room.stake) fail('판돈이 일치하지 않습니다.');
    const team = a.team ?? [a.pokemon];
    if (!room.countApproved.every(Boolean) || team.length !== room.teamCount) fail('양쪽의 출전 수 동의가 필요합니다.');
    if (!Array.isArray(team) || team.length < 1 || team.length > 4 ||
        team.some(pokemon => !pokemon || !Number.isInteger(pokemon.speciesId) ||
          !Array.isArray(pokemon.moves) || !pokemon.ivs || JSON.stringify(pokemon).length > 16000)) {
      fail('대전 포켓몬 정보 오류');
    }
    room.fighters[side] = clone(team);
    if (room.fighters.every(Boolean)) {
      room.battle = { id: secret(), teams: room.fighters, seed: randomBytes(4).readUInt32LE() };
      room.turn = 0;
      room.turnDeadline = null;
      room.choices = {};
    }
  } else fail('알 수 없는 요청');
  return view(side);
}
function stop() {
  if (server) server.close();
  server = null; room = null; remote = null;
}
export async function friendCommand(a) {
  if (!a || typeof a.type !== 'string') fail('잘못된 요청');
  if (a.type === 'stop') {
    if (room) advanceTrade();
    if (remote) {
      try { await send({type:'leave'}); } catch { /* The room may already be closed. */ }
    }
    if (room?.guest && (!room.guestLeft || (room.result && !room.result.done[1]))) {
      // Keep the final room state reachable while the guest returns to the field.
      room.deadline = null;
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
    const stake = a.mode === 'battle' ? (a.stake ?? 0) : 0;
    if (!Number.isSafeInteger(stake) || stake < 0 || stake > 1000000) fail('판돈은 0~1,000,000원으로 입력하세요.');
    stop();
    const token = secret();
    room = { token, stake, mode: a.mode === 'battle' ? 'battle' : 'trade', guest: null,
      offers: [{ pokemon: [], items: [] }, { pokemon: [], items: [] }], revision: 0, deadline: null, rejected: false, confirmed: [false,false], result: null, battle: null, fighters: [null,null], rematch: [false,false],
      teamCount: null, countApproved: [false,false], turn: 0, turnDeadline: null, choices: {}, guestLeft: false };
    const srv = http.createServer(async (req,res) => {
      res.setHeader('content-type','application/json');
      try {
        if (req.method !== 'POST' || req.headers.authorization !== 'Bearer '+token) fail('접속 코드 오류');
        let body = '';
        for await (const chunk of req) { body += chunk; if (body.length > 250000) fail('요청 크기 초과'); }
        const msg = JSON.parse(body);
        if (typeof msg.id !== 'string' || !/^[a-f0-9]{36}$/.test(msg.id)) fail('접속 오류');
        if (!room.guest && msg.action.type === 'join') room.guest = msg.id;
        if (room.guest !== msg.id) fail('이미 사용 중인 방입니다.');
        res.end(JSON.stringify({ ok: true, value: dispatch(1,msg.action) }));
      } catch(e) { res.statusCode=400; res.end(JSON.stringify({ok:false,error:e.message})); }
    });
    await new Promise((resolve,reject)=>{ srv.once('error',reject); srv.listen(0,'0.0.0.0',resolve); });
    server = srv;
    const ips = ['127.0.0.1', ...Object.values(os.networkInterfaces()).flat().filter(x=>x && x.family==='IPv4' && !x.internal).map(x=>x.address)];
    return { codes: ips.map(ip=>ip+':'+srv.address().port+'/'+token), state: view(0) };
  }
  if (a.type === 'join') {
    stop();
    const code = String(a.code).trim();
    if (!/^\d{1,3}(\.\d{1,3}){3}:\d{1,5}\/[a-f0-9]{36}$/.test(code)) fail('초대 코드 형식 오류');
    remote = { url: 'http://'+code.split('/')[0]+'/', token: code.split('/')[1], id: secret() };
    return await send({type:'join'});
  }
  if (remote) return await send(a);
  if (room) return dispatch(0,a);
  fail('먼저 방을 만들거나 참가하세요.');
}
async function send(action) {
  const r = remote;
  const response = await fetch(r.url,{method:'POST',headers:{authorization:'Bearer '+r.token,'content-type':'application/json'},
    body:JSON.stringify({id:r.id,action}), signal:AbortSignal.timeout(8000)});
  const data = await response.json();
  if (!data.ok) fail(data.error || '연결 오류');
  return data.value;
}

