import { url } from './core/bridge.mjs';
import { fullyHeal, levelOf, maxHp, statsOf } from './engine/pokemon.mjs';
import { oneAtATime } from './engine/shop.mjs';
import { artPath, itemOf, speciesOf, moveOf, typeEffectiveness } from './core/data.mjs';
import { name as localized, language, t } from './core/i18n.mjs';
import { boxTab } from './ui/boxtab.mjs';
import { itemsTab } from './ui/itemstab.mjs';
import { battleScene } from './scenes/battle.mjs';
import { Rng } from './core/rng.mjs';
import { normalizeAutoBattle } from './engine/session.mjs';
import { backdropForArea } from './render/backdrop.mjs';

const cmd = async x => { try { return await globalThis.pdc.friends.command(x); } catch(e) { throw Error(translateError(e.message || String(e))); } };
const translations = {"친구 대전 · 교환 (같은 네트워크)":"Friend Battle & Trade (Same Network)","한 명이 방을 만들고 친구에게 초대 코드를 보내세요.":"Create a room and send the invite code to your friend.","포켓몬 교환":"Pokémon Trade","친구 대전":"Friend Battle","1인당 판돈 (게임 머니)":"Stake per player (in-game money)","방 만들기":"Create Room","소지금이 부족합니다.":"Not enough money.","친구의 초대 코드":"Friend's invite code","참가":"Join","닫기":"Close","미선택":"Not selected","가방 · 박스":"Bag · Box","교환할 포켓몬을 선택하세요.":"Choose a Pokémon to trade.","합체한 포켓몬은 교환할 수 없습니다.":"Fused Pokémon cannot be traded.","돌아가기":"Back","초대 코드 (친구에게 전달):":"Invite code (send to your friend):","초대 코드 복사":"Copy Invite Code","초대 코드를 복사했습니다.":"Invite code copied.","친구가 방에서 나갔습니다.":"Your friend left the room.","친구 연결됨":"Friend connected","친구 연결 대기 중":"Waiting for friend","가방 박스 열기":"Open Bag Box","선택한 포켓몬 · ":"Selected Pokémon · ","교환 제안":"Offer Trade","상자에서 포켓몬을 다시 선택하세요.":"Select a Pokémon from the box again.","내 제안: ":"Your offer: "," / 친구: ":" / Friend: ","내 포켓몬":"Your Pokémon","친구 포켓몬":"Friend's Pokémon","교환 저장 완료":"Trade saved","교환 확정됨":"Trade confirmed","교환 저장":"Save Trade","친구의 확인을 기다립니다.":"Waiting for your friend to confirm.","교환 확정":"Confirm Trade","친구의 재대전 확인을 기다립니다.":"Waiting for rematch confirmation.","재대전":"Rematch","필드로 돌아오면 자동으로 시작합니다.":"The battle starts when you return to the field.","제안된 출전 수 · ":"Proposed team size · ","마리 / 판돈 ":" Pokémon / Stake ","원":" coins","출전 수를 제안하세요.":"Propose a team size.","출전 수 동의":"Agree to Team Size","상대 동의 대기 중":"Waiting for agreement","마리":" Pokémon","1인당 판돈":"Stake per player","출전 수 제안":"Propose Team Size","양쪽 동의 완료 · ":"Both agreed · ","현재 포켓몬 포함 출전 수":"Team size including current Pokémon"," (현재 포켓몬)":" (Current Pokémon)","추가 선택 ":"Additional selected ","선택 한도입니다. 선택한 포켓몬을 다시 눌러 해제하세요.":"Team is full. Click a selected Pokémon to remove it.","대전 준비":"Ready for Battle","선택한 출전 수에 맞춰 포켓몬을 골라주세요.":"Choose the agreed number of Pokémon.","판돈을 낼 소지금이 부족합니다.":"Not enough money for the stake.","친구의 준비를 기다립니다.":"Waiting for your friend to get ready.","방 나가기":"Leave Room","친구의 포켓몬 정보를 읽을 수 없습니다.":"Could not read your friend’s Pokémon data.","턴 ":"Turn ","후퇴하면 이번 대전에서 패배합니다. 후퇴할까요?":"Retreating forfeits this battle. Retreat?","친구의 행동을 기다립니다.":"Waiting for your friend’s action.","행동을 한 번 눌러 확정하세요.":"Click an action to confirm it.","자동 공격":"Auto Attack","교체할 포켓몬":"Switch Pokémon","후퇴 (패배)":"Retreat (Forfeit)","무승부":"Draw","승리!":"Victory!","패배":"Defeat","받은 포켓몬 정보 오류. 저장하지 않았습니다.":"Invalid received Pokémon. Nothing was saved.","원래 제안한 포켓몬을 찾을 수 없습니다.":"Could not find the offered Pokémon.","방이 없습니다.":"Room not found.","전투 턴 오류":"Invalid battle turn.","이미 행동을 선택했습니다.":"Action already selected.","교체 포켓몬 오류":"Invalid Pokémon selection.","재대전 요청 오류":"Invalid rematch request.","친구가 아직 연결되지 않았습니다.":"Your friend is not connected yet.","이미 제안했습니다.":"Already offered.","포켓몬 정보가 올바르지 않습니다.":"Invalid Pokémon data.","교환 준비가 필요합니다.":"Trade preparation required.","교환 기록을 찾을 수 없습니다.":"Trade record not found.","출전 수 오류":"Invalid team size.","판돈 오류":"Invalid stake.","대전 설정이 변경되었습니다.":"Battle settings changed.","대전을 시작할 수 없습니다.":"Cannot start battle.","판돈이 일치하지 않습니다.":"Stake does not match.","양쪽의 출전 수 동의가 필요합니다.":"Both players must agree to the team size.","대전 포켓몬 정보 오류":"Invalid battle Pokémon data.","알 수 없는 요청":"Unknown request.","잘못된 요청":"Invalid request.","판돈은 0~1,000,000원으로 입력하세요.":"Enter a stake from 0 to 1,000,000.","접속 코드 오류":"Invalid connection code.","요청 크기 초과":"Request too large.","접속 오류":"Connection error.","이미 사용 중인 방입니다.":"Room is already in use.","초대 코드 형식 오류":"Invalid invite code format.","먼저 방을 만들거나 참가하세요.":"Create or join a room first.","연결 오류":"Connection error.","판돈 ":"Stake ","원 · 내 소지금 ":" coins · Your balance "};
Object.assign(translations, {
  '수량이 반영됐어요. 내용을 확인하고 다시 확정하세요.':'Quantities updated. Review the offer and confirm again.',
  '세부 정보':'Details', '확정 해제':'Undo confirmation', '선택한 포켓몬을 확인하고 올리기를 누르세요.':'Review your Pokémon, then select Add.',
  '아이템 거래':'Item trade', '거래할 수 있는 물품이 없습니다.':'No tradable items in your Bag.',
  '내가 줄 물품':'You offer', '친구가 줄 물품':'Friend offers', '아직 올린 물품 없음':'No items offered',
  '아이템 추가':'Add item', '물품 추가':'Add to offer', '이미 올린 포켓몬입니다.':'This Pokémon is already offered.', '수량 입력 후 Enter를 눌러 주세요.':'Press Enter after changing the quantity.', '포켓몬 추가':'Add Pokémon', '포켓몬 빼기':'Remove Pokémon', '빼기':'Remove', '수량':'Quantity',
  '올리기':'Add', '수량 변경':'Update quantity', '확정':'Confirm', '거절':'Reject', '확정됨':'Confirmed',
  '확정 대기':'Pending', '거래 완료':'Trade complete', '거래 저장 중…':'Saving trade…', '다시 저장':'Retry save',
  '상대방 저장을 기다리는 중…':'Waiting for your friend to save…',
  '거래가 거절되었습니다.':'Trade rejected.', '완료까지':'Completing in', '초':'s',
  '양쪽 모두 최신 거래 업데이트로 실행해야 합니다.':'Both players need this trade update.',
  '보유 수량을 확인하세요.':'Check the quantity in your Bag.',
  '상대가 보낸 아이템 정보가 올바르지 않습니다.':'The received item data is invalid.',
  '이미 가진 기술머신이나 도구가 포함되어 있습니다.':'The offer includes a machine or item you already own.',
});
const TRADE_POCKETS = ['pokeballs', 'medicine', 'misc', 'berries', 'machines'];
const tradeItem = slug => TRADE_POCKETS.includes(itemOf(slug)?.pocket);
const friendKeys={
  "친구 대전 · 교환 (같은 네트워크)": "friends.text.1",
  "한 명이 방을 만들고 친구에게 초대 코드를 보내세요.": "friends.text.2",
  "포켓몬 교환": "friends.text.3",
  "친구 대전": "friends.text.4",
  "1인당 판돈 (게임 머니)": "friends.text.5",
  "방 만들기": "friends.text.6",
  "소지금이 부족합니다.": "friends.text.7",
  "친구의 초대 코드": "friends.text.8",
  "참가": "friends.text.9",
  "닫기": "friends.text.10",
  "미선택": "friends.text.11",
  "가방 · 박스": "friends.text.12",
  "교환할 포켓몬을 선택하세요.": "friends.text.13",
  "합체한 포켓몬은 교환할 수 없습니다.": "friends.text.14",
  "돌아가기": "friends.text.15",
  "초대 코드 (친구에게 전달):": "friends.text.16",
  "초대 코드 복사": "friends.text.17",
  "초대 코드를 복사했습니다.": "friends.text.18",
  "친구가 방에서 나갔습니다.": "friends.text.19",
  "친구 연결됨": "friends.text.20",
  "친구 연결 대기 중": "friends.text.21",
  "방 나가기": "friends.text.22",
  "포켓몬 추가": "friends.text.23",
  "아이템 추가": "friends.text.24",
  "아이템 거래": "friends.text.25",
  "거래할 수 있는 물품이 없습니다.": "friends.text.26",
  "내가 줄 물품": "friends.text.27",
  "친구가 줄 물품": "friends.text.28",
  "아직 올린 물품 없음": "friends.text.29",
  "포켓몬 빼기": "friends.text.30",
  "빼기": "friends.text.31",
  "수량": "friends.text.32",
  "올리기": "friends.text.33",
  "수량 변경": "friends.text.34",
  "확정": "friends.text.35",
  "거절": "friends.text.36",
  "확정됨": "friends.text.37",
  "확정 해제": "friends.text.38",
  "확정 대기": "friends.text.39",
  "거래 완료": "friends.text.40",
  "거래 저장 중…": "friends.text.41",
  "다시 저장": "friends.text.42",
  "상대방 저장을 기다리는 중…": "friends.text.43",
  "거래가 거절되었습니다.": "friends.text.44",
  "완료까지": "friends.text.45",
  "초": "friends.text.46",
  "세부 정보": "friends.text.47",
  "선택한 포켓몬을 확인하고 올리기를 누르세요.": "friends.text.48",
  "이미 올린 포켓몬입니다.": "friends.text.49",
  "수량 입력 후 Enter를 눌러 주세요.": "friends.text.50",
  "수량이 반영됐어요. 내용을 확인하고 다시 확정하세요.": "friends.text.51",
  "보유 수량을 확인하세요.": "friends.text.52",
  "이미 가진 기술머신이나 도구가 포함되어 있습니다.": "friends.text.53",
  "상대가 보낸 아이템 정보가 올바르지 않습니다.": "friends.text.54",
  "받은 포켓몬 정보 오류. 저장하지 않았습니다.": "friends.text.55",
  "원래 제안한 포켓몬을 찾을 수 없습니다.": "friends.text.56",
  "양쪽 모두 최신 거래 업데이트로 실행해야 합니다.": "friends.text.57",
  "거래 제안을 변경할 수 없습니다.": "friends.text.58",
  "거래 아이템이나 수량이 올바르지 않습니다.": "friends.text.59",
  "제안이 변경되었습니다. 거래 내용을 다시 확인하세요.": "friends.text.60",
  "이미 완료 단계에 들어간 거래입니다.": "friends.text.61",
  "양쪽의 출전 수 동의가 필요합니다.": "friends.text.62",
  "대전을 시작할 수 없습니다.": "friends.text.63",
  "판돈이 일치하지 않습니다.": "friends.text.64",
  "친구가 아직 연결되지 않았습니다.": "friends.text.65",
  "방이 없습니다.": "friends.text.66",
  "연결 오류": "friends.text.67",
  "재대전": "friends.text.68",
  "친구의 재대전 확인을 기다립니다.": "friends.text.69",
  "필드로 돌아오면 자동으로 시작합니다.": "friends.text.70",
  "출전 수를 제안하세요.": "friends.text.71",
  "출전 수 동의": "friends.text.72",
  "상대 동의 대기 중": "friends.text.73",
  "1인당 판돈": "friends.text.74",
  "출전 수 제안": "friends.text.75",
  "현재 포켓몬 포함 출전 수": "friends.text.76",
  "대전 준비": "friends.text.77",
  "친구의 준비를 기다립니다.": "friends.text.78",
  "친구의 행동을 기다립니다.": "friends.text.79",
  "행동을 한 번 눌러 확정하세요.": "friends.text.80",
  "자동 공격": "friends.text.81",
  "교체할 포켓몬": "friends.text.82",
  "후퇴 (패배)": "friends.text.83",
  "후퇴하면 이번 대전에서 패배합니다. 후퇴할까요?": "friends.text.84",
  "무승부": "friends.text.85",
  "승리!": "friends.text.86",
  "패배": "friends.text.87",
  "전투 턴 오류": "friends.text.88",
  "교체 포켓몬 오류": "friends.text.89"
};
function tr(ko) {
  const code=language();
  if(code==='ko') return ko;
  const key=friendKeys[ko];
  if(key && (code==='ja' || code==='es')) return t(key);
  return translations[ko] ?? ko;
}
function translateError(message) {
  if(language()==='ko') return message;
  if(friendKeys[message] || translations[message]) return tr(message);
  for (const key of [...new Set([...Object.keys(friendKeys), ...Object.keys(translations)])].sort((a,b)=>b.length-a.length)) {
    if(message.startsWith(key)) return tr(key)+message.slice(key.length);
  }
  return message;
}
function node(tag, text, cls) {
  const n = document.createElement(tag);
  if (text != null) n.textContent = text;
  if (cls) n.className = cls;
  return n;
}
export function installFriends(app) {
  const stage = document.getElementById('stage');
  let panel=null, layer=null, state=null, codes=[], timer=null, busy=false, last='', offered=[], started=false;
  let picking=false, tradeAttemptAt=0, addMode=null, lastBeat=null, completedTrade=null, inspection=null;
  const pendingQuantities = new Map();
  let actionVersion=0, countdownClock=null;
  let tradeBagState = {};
  function resetTradeDraft() {
    addMode=null; lastBeat=null; completedTrade=null; inspection=null;
    pendingQuantities.clear();
    tradeBagState={};
  }
  let playing=false, battleResult=null, friendlyView=null, battleAbort=null;
  const frameScroll = new Map();
  const scrollRegions = ['.item-list', '.item-inspector', '.box-grid', '.friend-pokemon-grid'];
  let field=null, payout=null;
  let teammates=[], matchId=null, teamSize=1;
  function button(parent, label, fn) {
    const b=node('button',label,'btn small friend-btn'); b.type='button';
    b.onclick=()=>run(fn); parent.append(b); return b;
  }
  function pokemonGrid(parent, entries, chosen, onPick, subtitle) {
    const grid=node('div',null,'friend-pokemon-grid');
    for (const [index,p] of entries.entries()) {
      if (!p) continue;
      const card=node('button',null,'friend-pokemon-card');
      card.type='button';
      card.classList.toggle('selected',chosen(p,index));
      card.setAttribute('aria-pressed',String(chosen(p,index)));
      const path=artPath(p);
      if (path) {
        const img=node('img'); img.src=url('assets',path); img.alt=''; img.loading='lazy';
        card.append(img);
      }
      card.append(node('span',label(p)),node('small',subtitle(p,index)));
      card.onclick=()=>onPick(p,index,card);
      grid.append(card);
    }
    parent.append(grid);
    return grid;
  }
  function message(s) {
    const n=panel?.querySelector('.friend-msg'); if(n) n.textContent=s;
  }
  async function run(fn) {
    if(busy) return;
    busy=true;
    actionVersion++;
    try { await fn(); } catch(e) { message(e.message || String(e)); }
    finally { busy=false; }
  }
  function rememberScroll(body) {
    if (!body) return;
    frameScroll.set(body.dataset.view, body.scrollTop);
    const regionKey=body.dataset.scrollGroup ?? body.dataset.view;
    for (const selector of scrollRegions) {
      const region=body.querySelector(selector);
      if (region) frameScroll.set(regionKey+selector, region.scrollTop);
    }
  }
  function restoreScroll(body) {
    if (!body.isConnected) return;
    body.scrollTop=frameScroll.get(body.dataset.view) ?? 0;
    const regionKey=body.dataset.scrollGroup ?? body.dataset.view;
    for (const selector of scrollRegions) {
      const region=body.querySelector(selector);
      if (region) region.scrollTop=frameScroll.get(regionKey+selector) ?? 0;
    }
  }
  function frame(title) {
    rememberScroll(panel.querySelector('.friend-body'));
    panel.classList.toggle('friend-box-picker', picking);
    panel.classList.toggle('friend-trade', state?.mode === 'trade' && !picking && (state.connected || !!state.result));
    panel.replaceChildren();
    panel.append(node('h3',title));
    const body=node('div',null,'friend-body');
    body.dataset.view=title;
    panel.append(body);
    queueMicrotask(()=>restoreScroll(body));
    panel.append(node('div','','friend-msg'));
    return body;
  }
  function home() {
    const body=frame(tr("친구 대전 · 교환 (같은 네트워크)"));
    body.append(node('p',tr("한 명이 방을 만들고 친구에게 초대 코드를 보내세요.")));
    const mode=node('select');
    for(const [v,l] of [['trade',tr("포켓몬 교환")],['battle',tr("친구 대전")]]) {
      const o=node('option',l); o.value=v; mode.append(o);
    }
    body.append(mode);
    const stake=node('input');
    stake.type='number'; stake.min='0'; stake.max='1000000'; stake.value='0';
    const stakeLabel=node('label',tr("1인당 판돈 (게임 머니)"));
    stakeLabel.append(stake);
    stakeLabel.hidden=true;
    mode.onchange=()=>{ stakeLabel.hidden=mode.value!=='battle'; };
    body.append(stakeLabel);
    button(body,tr("방 만들기"),async()=>{
      const amount=mode.value==='battle'?Number(stake.value):0;
      if (amount>app.session.money) throw Error(tr("소지금이 부족합니다."));
      const r=await cmd({type:'host',mode:mode.value,stake:amount});
      codes=r.codes; state=r.state; draw(); pollStart();
    });
    const input=node('input'); input.placeholder=tr("친구의 초대 코드"); body.append(input);
    button(body,tr("참가"),async()=>{
      state=await cmd({type:'join',code:input.value}); codes=[]; draw(); pollStart();
    });
    button(body,tr("닫기"),close);
  }
  function close() {
    battleAbort?.abort();
    if (friendlyView && app.scene===friendlyView) {
      app.pop();
      app.audio.playMusic(app.session.area?.music ?? null);
    }
    friendlyView=null; battleAbort=null;
    field?.setFriendMenu(false); field=null; payout=null;
    clearInterval(timer); timer=null;
    frameScroll.clear();
    countdownClock=null;
    layer?.remove(); layer=null; panel=null; state=null; codes=[]; offered=[]; started=false; last='';
    picking=false; resetTradeDraft(); tradeAttemptAt=0; playing=false; battleResult=null;
    teammates=[]; matchId=null; teamSize=1;
  }
  async function leave() {
    if (payout) await savePayout();
    if (state?.connected) state=await cmd({type:'leave'});
    if(state?.result && !state.result.done[state.side]) await applyTrade();
    await cmd({type:'stop'}); close();
  }
  function label(p) {
    if (!p) return tr("미선택");
    const species = localized(speciesOf(p.speciesId)?.name, '#'+p.speciesId);
    const nickname = typeof p.nickname === 'string'
      ? p.nickname.replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, '').trim().slice(0, 40)
      : '';
    return nickname && nickname !== species ? nickname+' ('+species+')' : species;
  }
  function details(parent,p) {
    if (!p) return;
    parent.append(node('p',label(p)+' · Lv.'+levelOf(p)+(p.shiny?' ✨':'')));
    parent.append(node('p',(speciesOf(p.speciesId)?.types ?? []).join(' / ')));
    parent.append(node('p',(p.moves ?? []).map(m=>localized(moveOf(m.move)?.name,m.move)).join(' · ')));
  }
  function matchups(parent,attacker,defender) {
    parent.append(node('p',label(attacker)+' → '+label(defender)));
    const types=speciesOf(defender.speciesId)?.types ?? [];
    for (const slot of attacker.moves ?? []) {
      const move=moveOf(slot.move);
      if (!move) continue;
      const multiplier=move.damageClass==='status'?null:typeEffectiveness(move.type,types);
      parent.append(node('p',localized(move.name,slot.move)+(multiplier===null?'':` ×${multiplier}`)));
    }
  }
  function inspectOffer(parent, entry) {
    if(entry.pokemon) {
      const p=entry.pokemon;
      details(parent,p);
      parent.append(node('p',t('pokemon.hp')+' '+Math.max(0,Math.round(p.hp))+'/'+maxHp(p)));
      const stats=statsOf(p);
      parent.append(node('p',['atk','def','spa','spd','spe'].map(key=>t('stat.'+key)+' '+stats[key]).join(' · ')));
    } else {
      const item=itemOf(entry.slug);
      parent.append(node('strong',localized(item?.name,entry.slug)+' × '+entry.count));
      const move=item?.pocket==='machines' && item.move ? moveOf(item.move) : null;
      if(move) parent.append(node('p',localized(move.name,item.move)+' · '+t('move.power')+' '+(move.power??'—')));
      const description=localized(move?.text ?? item?.text,'');
      if(description) parent.append(node('p',description));
    }
  }
  function pickFromBox() {
    picking=true;
    const body=frame(tr("가방 · 박스"));
    const preview=node('section',null,'trade-inspector');
    preview.append(node('p',tr("교환할 포켓몬을 선택하세요.")));
    body.append(boxTab(app,app.session,{onPick(pokemon) {
      app.audio.blip('select');
      preview.replaceChildren();
      inspectOffer(preview,{pokemon});
      if(pokemon.rider || offered.includes(pokemon)) {
        preview.append(node('p',tr(pokemon.rider?'합체한 포켓몬은 교환할 수 없습니다.':'이미 올린 포켓몬입니다.')));
      } else {
        preview.append(node('p',tr('선택한 포켓몬을 확인하고 올리기를 누르세요.')));
        button(preview,tr('올리기'),async()=>{
          if(!app.session.box.includes(pokemon)) throw Error(tr('원래 제안한 포켓몬을 찾을 수 없습니다.'));
          await publishTrade([...offered,pokemon],state.offers[state.side].items);
          addMode=null;
          picking=false;
          app.audio.blip('confirm');
          draw();
        });
      }
    }}),preview);
    button(body,tr("돌아가기"),()=>{ picking=false; draw(); });
  }
  async function publishTrade(pokemon, items) {
    const next = await cmd({type:'tradeOffer',pokemon,items});
    offered = pokemon;
    state = next;
  }
  async function rejectTrade() {
    try {
      state = await cmd({type:'tradeReject'});
      offered = [];
      resetTradeDraft();
    } catch (error) {
      state = await cmd({type:'state'});
      if (!state.result) throw error;
    }
    draw();
  }
  function offerGrid(parent, offer, own, editable, confirmed) {
    const column=node('section',null,'trade-offer');
    const title=node('div',null,'trade-grid-heading');
    title.append(node('strong',tr(own?'내가 줄 물품':'친구가 줄 물품')),
      node('span',tr(confirmed?'확정됨':'확정 대기'),confirmed?'trade-confirmed-badge':'trade-pending'));
    const grid=node('div',null,'trade-grid');
    const entries=[...offer.pokemon.map((pokemon,index)=>({pokemon,index})),...offer.items];
    for(let index=0;index<9;index++) {
      const entry=entries[index];
      const cell=node('div',null,'trade-cell'+(entry?' filled':''));
      if (entry?.pokemon) {
        const p=entry.pokemon;
        const path=artPath(p);
        if(path) {
          const img=node('img'); img.src=url('assets',path); img.alt=''; cell.append(img);
        }
        cell.append(node('span',label(p)+(p.shiny?' ✨':''),'trade-cell-label'));
        cell.title=label(p)+' · Lv.'+levelOf(p);
        if(own && editable) addRemove(cell,async()=>publishTrade(offered.filter((_,i)=>i!==entry.index),offer.items));
      } else if (entry) {
        const item=itemOf(entry.slug);
        const name=localized(item?.name,entry.slug);
        cell.title=name;
        const img=node('img'); img.src=url('assets','items/'+entry.slug+'.png'); img.alt='';
        img.onerror=()=>img.remove();
        cell.append(img,node('span',name,'trade-cell-label'));
        if (own && editable) {
          const input=node('input',null,'trade-quantity');
          input.type='number'; input.min='1'; input.step='1';
          input.max=String(Math.min(999999,app.session.countOf(entry.slug)));
          input.value=pendingQuantities.get(entry.slug) ?? String(entry.count);
          input.setAttribute('aria-label',name+' '+tr('수량'));
          input.oninput=()=>{
            if(input.value===String(entry.count)) pendingQuantities.delete(entry.slug);
            else pendingQuantities.set(entry.slug,input.value);
          };
          input.onkeydown=(event)=>{
            if(event.key!=='Enter') return;
            event.preventDefault();
            if(!pendingQuantities.size) return;
            void run(async()=>{
              await publishQuantities(offer);
              app.audio.blip('select');
              draw();
            });
          };
          cell.append(input);
          addRemove(cell,async()=>{
            await publishTrade(offered,offer.items.filter(item=>item.slug!==entry.slug));
            pendingQuantities.delete(entry.slug);
          });
        } else cell.append(node('span','×'+entry.count,'trade-quantity'));
      }
      if(!own && entry) {
        const hit=button(cell,'',()=>{
          inspection=inspection?.revision===state.revision && inspection.index===index ? null : {revision:state.revision,index};
          app.audio.blip('select');
          draw();
        });
        hit.classList.add('trade-inspect-hit');
        hit.setAttribute('aria-label',tr('세부 정보')+' · '+cell.title);
        const active=inspection?.revision===state.revision && inspection.index===index;
        hit.setAttribute('aria-pressed',String(active));
        cell.classList.toggle('inspected',active);
      }
      grid.append(cell);
    }
    column.append(title,grid);
    const inspected=!own && inspection?.revision===state.revision && entries[inspection.index];
    if(inspected) {
      const preview=node('section',null,'trade-inspector');
      inspectOffer(preview,inspected);
      button(preview,tr('닫기'),()=>{ inspection=null; draw(); });
      column.append(preview);
    }
    parent.append(column);
  }
  function addRemove(cell,change) {
    const remove=button(cell,'×',async()=>{
      await change();
      app.audio.blip('cancel');
      draw();
    });
    remove.classList.add('trade-remove');
    remove.setAttribute('aria-label',tr('빼기'));
  }
  function openTradeBag() {
    picking=true;
    const body=frame(tr('아이템 추가'));
    const offer=state.offers[state.side];
    tradeBagState.trade={
      listed:new Set(offer.items.map(item=>item.slug)),
      label:tr('올리기'),
      add:slug=>{ void run(async()=>{
        if (!app.session.countOf(slug) || offer.items.some(item=>item.slug===slug))
          throw Error(tr('보유 수량을 확인하세요.'));
        await publishTrade(offered,[...offer.items,{slug,count:1}]);
        picking=false;
        tradeBagState.selected=null;
        app.audio.blip('confirm');
        draw();
        [...panel.querySelectorAll('.trade-quantity')].at(-1)?.focus({preventScroll:true});
      }); },
    };
    body.append(itemsTab(app,app.session,openTradeBag,tradeBagState));
    body.dataset.scrollGroup=body.dataset.view+':'+(tradeBagState.pocket ?? TRADE_POCKETS[1]);
    button(body,tr('돌아가기'),()=>{ picking=false; draw(); });
  }
  async function publishQuantities(offer) {
    const items=offer.items.map(item=>{
      if (!pendingQuantities.has(item.slug)) return item;
      const count=Number(pendingQuantities.get(item.slug));
      if(!Number.isSafeInteger(count)||count<1||count>Math.min(999999,app.session.countOf(item.slug)))
        throw Error(tr('보유 수량을 확인하세요.'));
      return {slug:item.slug,count};
    });
    await publishTrade(offered,items);
    pendingQuantities.clear();
  }
  function validateExchange(outgoing,incoming) {
    const session=app.session;
    for (const item of outgoing.items) {
      if (!tradeItem(item.slug) || !Number.isSafeInteger(item.count) || item.count<1 || session.countOf(item.slug)<item.count)
        throw Error(tr('보유 수량을 확인하세요.'));
    }
    if (outgoing.pokemon.length !== offered.length || new Set(offered).size !== offered.length ||
        offered.some(pokemon=>!session.box.includes(pokemon) || pokemon.rider))
      throw Error(tr('원래 제안한 포켓몬을 찾을 수 없습니다.'));
    for (const item of incoming.items) {
      if (!tradeItem(item.slug) || !Number.isSafeInteger(item.count) || item.count<1)
        throw Error(tr('상대가 보낸 아이템 정보가 올바르지 않습니다.'));
      const sent=outgoing.items.find(entry=>entry.slug===item.slug)?.count ?? 0;
      const next=session.countOf(item.slug)-sent+item.count;
      if (!Number.isSafeInteger(next) || (oneAtATime(item.slug) && next>1))
        throw Error(tr('이미 가진 기술머신이나 도구가 포함되어 있습니다.'));
    }
    if (incoming.pokemon.some(p=>!speciesOf(p.speciesId) || !Array.isArray(p.moves) ||
        !p.ivs || !Number.isInteger(p.experience) || p.rider))
      throw Error(tr('받은 포켓몬 정보 오류. 저장하지 않았습니다.'));
  }
  function drawTrade(body) {
    if (state.tradeVersion !== 4) { body.append(node('p',tr('양쪽 모두 최신 거래 업데이트로 실행해야 합니다.'))); return; }
    const me=state.side, other=1-me;
    const own=state.offers[me], theirs=state.offers[other];
    const editable=!state.result && !state.deadline && !state.confirmed[me];
    const offers=node('div',null,'trade-offers');
    offerGrid(offers,own,true,editable,state.confirmed[me]);
    offerGrid(offers,theirs,false,false,state.confirmed[other]);
    body.append(offers);
    if (state.result) {
      const saved=state.result.done[me];
      const complete=state.result.done.every(Boolean);
      body.append(node('p',tr(complete?'거래 완료':saved?'상대방 저장을 기다리는 중…':'거래 저장 중…'),complete?'trade-ready':'trade-pending'));
      if (complete && completedTrade!==state.result.id) {
        completedTrade=state.result.id;
        body.classList.add('trade-complete');
        app.audio.blip('confirm');
      }
      if (!saved) button(body,tr('다시 저장'),applyTrade);
      return;
    }
    const addActions=node('div',null,'trade-add-actions');
    const addPokemon=button(addActions,tr('포켓몬 추가'),()=>{ app.audio.blip('select'); pickFromBox(); });
    const addItem=button(addActions,tr('아이템 추가'),()=>{ app.audio.blip('select'); openTradeBag(); });
    const canAdd=editable && own.pokemon.length+own.items.length<9;
    addPokemon.disabled=!canAdd;
    addItem.disabled=!canAdd;
    body.append(addActions);
    if (state.rejected) body.append(node('p',tr('거래가 거절되었습니다.'),'trade-pending'));
    if (state.deadline) {
      const countdown=node('p',null,'trade-countdown');
      countdown.setAttribute('role','status');
      body.append(countdown);
    }
    const actions=node('div',null,'trade-actions');
    const isConfirmed=state.confirmed[me];
    const yes=button(actions,tr(isConfirmed?'확정 해제':'확정'),async()=>{
      if(isConfirmed) {
        state=await cmd({type:'unconfirm',revision:state.revision});
        app.audio.blip('cancel');
        draw();
        return;
      }
      if(pendingQuantities.size) {
        await publishQuantities(own);
        app.audio.blip('select');
        draw();
        message(tr('수량이 반영됐어요. 내용을 확인하고 다시 확정하세요.'));
        return;
      }
      validateExchange(own,theirs);
      state=await cmd({type:'confirm',revision:state.revision});
      app.audio.blip('confirm');
      draw();
    });
    yes.classList.add('trade-confirm');
    yes.setAttribute('aria-pressed',String(isConfirmed));
    yes.disabled = !isConfirmed && (!!state.deadline || !state.offers.some(offer=>offer.pokemon.length || offer.items.length));
    const no=button(actions,tr('거절'),async()=>{ await rejectTrade(); app.audio.blip('cancel'); });
    no.classList.add('trade-reject');
    no.disabled=!!state.rejected;
    body.append(actions);
    refreshCountdown();
  }
  function refreshCountdown() {
    const countdown=panel?.querySelector('.trade-countdown');
    if (!countdown || !state?.deadline) { lastBeat=null; countdownClock=null; return; }
    if(countdownClock?.deadline!==state.deadline) {
      const milliseconds=Number.isFinite(state.remainingMs)?state.remainingMs:state.deadline-Date.now();
      countdownClock={deadline:state.deadline,ends:performance.now()+Math.max(0,milliseconds)};
    }
    const remaining=Math.max(0,Math.ceil((countdownClock.ends-performance.now())/1000));
    const beat=state.deadline+':'+remaining;
    countdown.textContent=t('friends.counting',{seconds:remaining});
    if(lastBeat!==beat && remaining>0) {
      lastBeat=beat;
      app.audio.blip('select');
      if(typeof countdown.animate==='function' && !window.matchMedia('(prefers-reduced-motion: reduce)').matches)
        countdown.animate([{opacity:.55,transform:'scale(.96)'},{opacity:1,transform:'scale(1)'}],{duration:220});
    }
  }
  function draw() {
    if(!panel || !state || playing) return;
    const body=frame(state.mode==='trade'?tr("포켓몬 교환"):tr("친구 대전"));
    if(codes.length) {
      body.append(node('p',tr("초대 코드 (친구에게 전달):")));
      const c=node('select'); for(const code of codes) { const o=node('option',code); o.value=code; c.append(o); }
      body.append(c);
      button(body,tr("초대 코드 복사"),async()=>{
        await globalThis.pdc.friends.copy(c.value);
        message(tr("초대 코드를 복사했습니다."));
      });
    }
    body.append(node('p',state.left?tr("친구가 방에서 나갔습니다."):state.connected?tr("친구 연결됨"):tr("친구 연결 대기 중")));
    if ((state.connected || state.result) && state.mode==='trade') drawTrade(body);
    if(state.mode==='battle') {
      const stake=state.stake ?? 0;
      body.append(node('p',t('friends.balance',{stake:stake.toLocaleString(language()),balance:app.session.money.toLocaleString(language())})));
      if (battleResult) {
        body.append(node('p',battleResult));
        if (state.rematch?.[state.side]) body.append(node('p',tr("친구의 재대전 확인을 기다립니다.")));
        else button(body,tr("재대전"),async()=>{
          state=await cmd({type:'rematch',id:matchId});
          if (!state.battle) { battleResult=null; matchId=null; started=false; teammates=[]; }
          draw();
        });
      }
      else if (state.battle?.teams) {
        const teams=state.battle.teams;
        matchups(body,teams[state.side][0],teams[1-state.side][0]);
        matchups(body,teams[1-state.side][0],teams[state.side][0]);
        if (app.scene===field) playFriendlyBattle();
        else body.append(node('p',tr("필드로 돌아오면 자동으로 시작합니다.")));
      } else if(state.connected && !started) {
        if (!state.countApproved?.every(Boolean)) {
          body.append(node('p',state.teamCount ? t('friends.proposedTeam',{count:state.teamCount,stake:stake.toLocaleString(language())}) : tr("출전 수를 제안하세요.")));
          if (state.teamCount && !state.countApproved[state.side]) {
            button(body,tr("출전 수 동의"),async()=>{
              if (stake>app.session.money) throw Error(tr("소지금이 부족합니다."));
              state=await cmd({type:'approveCount',count:state.teamCount,stake});
              draw();
            });
          } else if (state.teamCount) body.append(node('p',tr("상대 동의 대기 중")));
          const proposal=node('select');
          for (let size=1;size<=4;size++) {
            const option=node('option',size+tr("마리"));
            option.value=String(size);
            proposal.append(option);
          }
          proposal.value=String(state.teamCount ?? teamSize);
          body.append(proposal);
          const wager=node('input');
          wager.type='number'; wager.min='0'; wager.max='1000000'; wager.value=String(stake);
          body.append(node('p',tr("1인당 판돈")),wager);
          button(body,tr("출전 수 제안"),async()=>{
            const amount=Number(wager.value);
            if (amount>app.session.money) throw Error(tr("소지금이 부족합니다."));
            state=await cmd({type:'proposeCount',count:Number(proposal.value),stake:amount});
            draw();
          });
        } else {
        teamSize=state.teamCount;
        body.append(node('p',tr("양쪽 동의 완료 · ")+teamSize+tr("마리")));
        body.append(node('p',tr("현재 포켓몬 포함 출전 수")));
        const count=node('select');
        for (let size=1;size<=4;size++) {
          const option=node('option',size+tr("마리"));
          option.value=String(size);
          count.append(option);
        }
        count.value=String(teamSize);
        count.onchange=()=>{
          teamSize=Number(count.value);
          teammates=teammates.slice(0,teamSize-1);
          draw();
        };
        body.append(count,node('p','1. '+label(app.session.active)+' '+t('friends.current')));
        body.append(node('p',tr("추가 선택 ")+teammates.length+' / '+(teamSize-1)));
        if (teamSize>1) pokemonGrid(body,app.session.box.filter(Boolean),
          p=>teammates.includes(p),
          p=>{
            if(teammates.includes(p)) teammates=teammates.filter(x=>x!==p);
            else if(teammates.length<teamSize-1) teammates.push(p);
            else { message(tr("선택 한도입니다. 선택한 포켓몬을 다시 눌러 해제하세요.")); return; }
            draw();
          },
          p=>'Lv.'+levelOf(p)+' · HP '+p.hp);
        button(body,tr("대전 준비"),async()=>{
        if (teammates.length!==teamSize-1) throw Error(tr("선택한 출전 수에 맞춰 포켓몬을 골라주세요."));
        if (stake>app.session.money) throw Error(tr("판돈을 낼 소지금이 부족합니다."));
        state=await cmd({type:'battlePrepare',stake,team:[app.session.active,...teammates]});
        started=true; draw();
        });
        }
      }
      else if (state.connected && started) body.append(node('p',tr("친구의 준비를 기다립니다.")));
    }
    button(body,tr("방 나가기"),leave);
  }
  function playFriendlyBattle() {
    if (playing || app.scene!==field) return;
    const teams=structuredClone(state.battle.teams);
    const side=state.side;
    if (!teams.flat().every(p=>p && speciesOf(p.speciesId) && p.ivs && Number.isFinite(p.experience))) {
      battleResult=tr("친구의 포켓몬 정보를 읽을 수 없습니다.");
      draw();
      return;
    }
    for (const p of teams.flat()) fullyHeal(p);
    matchId=state.battle.id;
    const area=app.session.area;
    const pokemon=[teams[0][0],teams[1][0]];
    const battleId=state.battle.id;
    const abort=new AbortController();
    battleAbort=abort;
    async function chooseTurn(turn, roster) {
      if (abort.signal.aborted) return [-1,-1];
      const controls=node('section',null,'friend-panel friend-turn');
      const body=node('div',null,'friend-body');
      controls.append(node('h3',t('friends.turn',{number:turn+1})),body);
      stage.append(controls);
      let submitted=false, response=null, failure=null;
      let deadline=null;
      const countdown=node('p','','friend-countdown');
      const send=async(index)=>{
        if(submitted || abort.signal.aborted) return;
        if(deadline!==null && performance.now()>=deadline) return;
        if(index===-2 && !confirm(tr("후퇴하면 이번 대전에서 패배합니다. 후퇴할까요?"))) return;
        if(deadline!==null && performance.now()>=deadline) return;
        submitted=true;
        body.replaceChildren(node('p',tr("친구의 행동을 기다립니다.")));
        try { response=await cmd({type:'turnChoice',id:battleId,turn,index}); }
        catch(e) { failure=e; }
      };
      body.append(countdown,node('p',tr("행동을 한 번 눌러 확정하세요.")));
      const attack=node('button',tr("자동 공격"),'btn small friend-action');
      attack.onclick=()=>send(-1);
      body.append(attack,node('p',tr("교체할 포켓몬")));
      const living=roster.map((p,index)=>({p,index})).filter(x=>x.p.hp>0);
      pokemonGrid(body,living.map(x=>x.p),()=>false,
        (p,i)=>send(living[i].index),p=>'HP '+p.hp);
      const retreat=node('button',tr("후퇴 (패배)"),'btn small friend-action');
      retreat.onclick=()=>send(-2);
      body.append(retreat);
      const updateCountdown=()=>{
        if(submitted) return;
        const remaining=deadline===null ? '…' : Math.max(0,Math.ceil((deadline-performance.now())/1000));
        countdown.textContent=t('friends.countdown',{seconds:remaining});
      };
      updateCountdown();
      const timer=setInterval(updateCountdown,100);
      const cleanup=()=>{ clearInterval(timer); controls.remove(); };
      abort.signal.addEventListener('abort',cleanup,{once:true});
      try {
        while(!abort.signal.aborted) {
          if(failure) throw failure;
          if(response?.choices) return response.choices;
          const check=await cmd({type:'turnChoice',id:battleId,turn});
          if(check.choices) return check.choices;
          if(Number.isFinite(check.remainingMs)) {
            deadline=performance.now()+check.remainingMs;
            updateCountdown();
          }
          await new Promise(resolve=>setTimeout(resolve,200));
        }
        return [-1,-1];
      } finally { abort.signal.removeEventListener('abort',cleanup); cleanup(); }
    }
    const battleView=battleScene({
      session: {
        active:pokemon[0], rng:new Rng(state.battle.seed), autoBattle:normalizeAutoBattle(),
        area:null, markSeen() {}, firstRun:false, comebackExperience:1,
      },
      foes:teams[1], friendly:true, friendlySide:side, weather:null, backdrop:backdropForArea(area),
      friendlyBench:teams[0].slice(1),
      chooseFriendlyTurn:chooseTurn,
      onFinish:({outcome})=>{
        if(abort.signal.aborted || app.scene!==battleView) return;
        friendlyView=null; battleAbort=null;
        abort.abort();
        app.pop();
        app.audio.playMusic(area?.music ?? null);
        const winner=outcome==='won'?0:outcome==='lost'?1:-1;
        battleResult=winner<0?tr("무승부"):winner===side?tr("승리!"):tr("패배");
        const stake=state.stake ?? 0;
        if (stake && winner>=0) {
          payout={id:state.battle.id, amount:winner===side?stake:-stake};
          void run(savePayout);
        }
        playing=false;
        layer.hidden=false;
        draw();
      },
    });
    playing=true;
    friendlyView=battleView;
    layer.hidden=true;
    app.push(battleView);
  }
  async function savePayout() {
    const session=app.session;
    const {id,amount}=payout;
    if (!session.friendReceipts.includes(id)) {
      session.money+=amount;
      session.friendReceipts.push(id);
      try { await session.save(); }
      catch (error) {
        session.money-=amount;
        session.friendReceipts.pop();
        throw error;
      }
    }
    payout=null;
    battleResult+=` · ${amount>0?'+':''}${amount.toLocaleString()} ${tr('원')}`;
    draw();
  }
  async function applyTrade() {
    const r=state.result, s=app.session, me=state.side;
    const incoming=r.received[me], outgoing=state.offers[me];
    if (!s.friendReceipts.includes(r.id)) {
      validateExchange(outgoing,incoming);
      const bag={...s.bag};
      const box=s.box.slice();
      const marks=incoming.pokemon.map(p=>[p.speciesId,s.seen.has(p.speciesId),s.caught.has(p.speciesId)]);
      for (const {slug,count} of outgoing.items) s.removeItem(slug,count);
      for (const {slug,count} of incoming.items) s.addItem(slug,count);
      for(const p of offered) s.box[s.box.indexOf(p)]=null;
      for(const p of incoming.pokemon) {
        const empty=s.box.findIndex(entry=>!entry);
        if (empty<0) s.box.push(p);
        else s.box[empty]=p;
        s.seen.add(p.speciesId); s.caught.add(p.speciesId);
      }
      s.friendReceipts.push(r.id);
      try {
        await s.save();
      } catch (error) {
        s.bag=bag;
        s.box=box;
        s.friendReceipts.pop();
        for (const [species,seen,caught] of marks) {
          if (!seen) s.seen.delete(species);
          if (!caught) s.caught.delete(species);
        }
        throw error;
      }
    }
    if (state.connected || state.left) state=await cmd({type:'ack',id:r.id});
    draw();
  }
  function pollStart() {
    clearInterval(timer);
    let failures=0, inFlight=false;
    const interval=setInterval(async()=>{
      if(inFlight || busy) return;
      const version=actionVersion;
      inFlight=true;
      let next;
      try {
        next=await cmd({type:'state'});
        failures=0;
      } catch (error) {
        if (timer!==interval || version!==actionVersion || busy) return;
        if (!state?.connected || state.side!==1 || (state.result && !state.result.done[state.side])) {
          if (++failures>=3) message(error.message ?? String(error));
          return;
        }
        if (++failures<3) return;
        next={...state, connected:false, left:true};
      } finally { inFlight=false; }
      if (timer!==interval || version!==actionVersion || busy) return;
      if (!next.left && !next.result && !next.deadline &&
          document.activeElement?.matches('input.trade-quantity') && panel?.contains(document.activeElement)) return;
      await run(async()=>{

        if (next.mode==='trade' && next.result && !next.result.done[next.side]) {
          picking=false;
          if (Date.now()-tradeAttemptAt>=2000) {
            tradeAttemptAt=Date.now();
            state=next;
            await applyTrade();
            next=state;
          }
        }
        if(next.left) {
          if(next.result && !next.result.done[next.side]) return;
          state=next;
          if (payout) await savePayout();
          await cmd({type:'stop'});
          close();
          app.toast(tr("친구가 방에서 나갔습니다."));
          return;
        }
        const {remainingMs,...stable}=next;
        const key=JSON.stringify(stable);
        if (battleResult && !next.battle && next.connected) {
          battleResult=null; matchId=null; started=false; teammates=[];
        }
        if(key!==last || (next.battle?.teams && !playing && !battleResult && app.scene===field)) {
          const rejected=next.rejected && (!state?.rejected || next.revision!==state.revision);
          if(rejected) app.audio.blip('cancel');
          last=key; state=next;
          if (rejected || next.result) {
            picking=false;
            addMode=null;
            pendingQuantities.clear();
            if(rejected) offered=[];
          }
          if(!picking) draw();
        }
        refreshCountdown();
      });
    },500);
    timer=interval;
  }
  window.addEventListener('pdc-friends',()=>run(async()=>{
    if(panel || !app.scene?.friendField || !app.session) return;
    await app.session.save();
    if(!app.scene?.friendField) return;
    field=app.scene;
    field.setFriendMenu(true);
    layer=node('div',null,'friend-layer'); stage.append(layer);
    panel=node('section',null,'friend-panel'); layer.append(panel); home();
  }));
}

