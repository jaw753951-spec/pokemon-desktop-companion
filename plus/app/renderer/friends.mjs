import { url } from './core/bridge.mjs';
import { el, button as uiButton, setChildren } from './core/dom.mjs';
import { fullyHeal, levelOf, matchesName, maxHp, maxPp, statsOf } from './engine/pokemon.mjs';
import { experienceForLevel } from './engine/stats.mjs';
import { FRIENDLY_MOVE } from './engine/battle.mjs';
import { standingTypes } from './engine/forms.mjs';
import { oneAtATime } from './engine/shop.mjs';
import { artPath, itemOf, speciesOf, moveOf } from './core/data.mjs';
import { name as localized, language, t } from './core/i18n.mjs';
import { boxTab } from './ui/boxtab.mjs';
import { FIELD_ZOOM, VIEW_WIDTH } from '../shared/constants.mjs';
import { COMPANION_X } from './render/field.mjs';
import { itemsTab } from './ui/itemstab.mjs';
import { typeChip } from './ui/typechip.mjs';
import { moveCard } from './ui/movecard.mjs';
import { battleScene } from './scenes/battle.mjs';
import { Rng } from './core/rng.mjs';
import { normalizeAutoBattle } from './engine/session.mjs';
import { backdropForArea } from './render/backdrop.mjs';

// Electron wraps a main-process error as "Error invoking remote method '…': Error: …";
// the player sees only the room's own words.
const plainError = (text) => String(text)
  .replace(/^Error invoking remote method '[^']*':\s*/, '').replace(/^(?:Error:\s*)+/, '').replace(/^friends:command:\s*/, '');
const cmd = async x => { try { return await globalThis.pdc.friends.command(x); } catch(e) { throw Error(translateError(plainError(e.message || String(e)))); } };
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
  if(key && code!=='en') {
    const translated=t(key);
    if(translated!==key) return translated;
  }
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
/** How long a dropped line may take to come back before the room counts the friend as gone. */
const LINK_GRACE_MS = 20000;
/** Whether an error is the line between the two games rather than the room saying no. */
function linkLost(error) {
  const text = String(error?.message ?? error);
  return [tr('연결이 잠시 끊겼습니다. 다시 연결하는 중입니다.'), tr('친구 방에 연결할 수 없습니다. 초대 코드와 인터넷 연결을 확인하세요.'), tr('연결 오류')].includes(text)
    || /fetch failed|timed? ?out|abort|ECONN|network/i.test(text);
}
function node(tag, text, cls) {
  const n = document.createElement(tag);
  if (text != null) n.textContent = text;
  if (cls) n.className = cls;
  return n;
}
// New strings for the friend room. English here; Japanese and Spanish in the
// language sheets under the friends.text.N keys listed below.
const ROOM_STRINGS = [
  ['멀티플레이어', 'Multiplayer'],
  ['친구 방', 'Friend Room'],
  ['초대 코드', 'Invite code'],
  ['복사', 'Copy'],
  ['포켓몬 배틀', 'Pokémon Battle'],
  ['무엇을 할까요?', 'What would you like to do?'],
  ['친구가 들어오면 교환이나 배틀을 고를 수 있어요.', 'Once your friend joins, pick a trade or a battle.'],
  ['친구 방으로', 'Back to Room'],
  ['항목 추가', 'Add'],
  ['메시지 입력', 'Type a message'],
  ['보내기', 'Send'],
  ['나', 'Me'],
  ['친구', 'Friend'],
  ['친구가 들어왔습니다.', 'Your friend joined.'],
  ['교환 화면을 열었습니다.', 'Trade screen opened.'],
  ['배틀 준비를 열었습니다.', 'Battle setup opened.'],
  ['친구 방으로 돌아왔습니다.', 'Back in the room.'],
  ['교환이 완료되었습니다.', 'Trade complete.'],
  ['대전 결과', 'Battle result'],
  ['친구가 대전을 마무리하는 중…', 'Waiting for your friend to finish the battle…'],
  ['친구 화면을 기다리는 중…', 'Waiting for your friend’s screen…'],
  ['양쪽 모두 최신 버전으로 실행해야 합니다.', 'Both players need the latest version.'],
  ['친구 방에 연결할 수 없습니다. 초대 코드와 인터넷 연결을 확인하세요.', 'Could not reach the room. Check the invite code and your internet connection.'],
  ['친구 연결 대기 중 · 같은 네트워크에서만 참가 가능', 'Waiting for friend · same network only'],
  ['연결이 잠시 끊겼습니다. 다시 연결하는 중입니다.', 'The connection dropped for a moment. Reconnecting…'],
  ['메시지를 입력하세요.', 'Type a message first.'],
  ['조금 천천히 보내 주세요.', 'Slow down a little.'],
  ['다른 화면으로 바뀌었습니다. 다시 시도하세요.', 'The room changed screens. Try again.'],
  ['친구가 다른 활동을 열었습니다.', 'Your friend opened something else.'],
  ['거래가 마무리되는 중입니다.', 'The trade is finishing.'],
  ['대전 중에는 친구 방으로 돌아갈 수 없습니다.', 'You cannot go back during a battle.'],
  ['더 올릴 수 없습니다.', 'The offer is full.'],
  ['교환할 항목 고르기', 'Choose what to offer'],
  ['배틀 룰', 'Battle rules'],
  ['대전 형식', 'Format'],
  ['싱글 (1 대 1)', 'Single (1 vs 1)'],
  ['총 출전 수', 'Team size'],
  ['엔트리 수', 'Battle entries'],
  ['레벨', 'Level'],
  ['그대로', 'As is'],
  ['모두 Lv.50', 'All Lv. 50'],
  ['모두 Lv.100', 'All Lv. 100'],
  ['행동 대기 시간', 'Time per turn'],
  ['전투 준비 시간', 'Team preview time'],
  ['{seconds}초', '{seconds}s'],
  ['지닌 도구', 'Held items'],
  ['같은 포켓몬 중복', 'Duplicate Pokémon'],
  ['허용', 'Allowed'],
  ['금지', 'Banned'],
  ['규칙 제안', 'Propose rules'],
  ['이 규칙에 동의', 'Agree to these rules'],
  ['규칙을 정해 제안하세요. 둘 다 동의하면 포켓몬을 등록합니다.', 'Set the rules and propose them. Once both agree, register your Pokémon.'],
  ['호스트가 규칙을 제안했습니다. 확인하고 동의하세요.', 'The host proposed these rules. Check them and agree.'],
  ['호스트가 규칙을 정하고 있습니다.', 'The host is setting the rules.'],
  ['규칙은 호스트만 정할 수 있습니다.', 'Only the host can set the rules.'],
  ['친구의 동의를 기다립니다.', 'Waiting for your friend to agree.'],
  ['출전할 포켓몬 등록', 'Register your team'],
  ['포켓몬 {count}마리를 고르세요. ({chosen}/{count})', 'Pick {count} Pokémon. ({chosen}/{count})'],
  ['등록', 'Register'],
  ['친구의 등록을 기다립니다.', 'Waiting for your friend to register.'],
  ['팀 미리보기', 'Team preview'],
  ['친구의 팀', 'Your friend’s team'],
  ['내 팀', 'Your team'],
  ['싸울 포켓몬 {count}마리를 순서대로 고르세요. 첫 번째가 선두입니다.', 'Pick {count} to battle, in order. The first one leads.'],
  ['엔트리 확정', 'Confirm entries'],
  ['친구의 선택을 기다립니다.', 'Waiting for your friend to choose.'],
  ['남은 시간 {seconds}초 · 시간이 지나면 등록한 순서대로 나갑니다.', '{seconds}s left · If time runs out, your team goes in the order registered.'],
  ['같은 포켓몬은 한 마리만 낼 수 있습니다.', 'Only one of each Pokémon may be registered.'],
  ['대전 규칙 오류', 'Invalid battle rules.'],
  ['엔트리 오류', 'Invalid entries.'],
  ['다시 고르기', 'Choose again'],
  ['기술 선택', 'Moves'],
  ['직접 선택', 'Pick by hand'],
  ['자동 선택', 'Automatic'],
  ['{count}마리', '{count} Pokémon'],
  ['내 소지금 {money}', 'Your money: {money}'],
  ['멀티플레이어 방', 'Multiplayer Room'],
  ['상태 확인', 'Status'],
  ['교체', 'Switch'],
  ['기술 확인', 'Moves'],
  ['후퇴', 'Retreat'],
  ['날씨', 'Weather'],
  ['필드', 'Terrain'],
  ['없음', 'None'],
  ['상대', 'Opponent'],
  ['남은 {turns}턴', '{turns} turns left'],
  ['교환', 'Trade'],
  ['배틀', 'Battle'],
  ['대전에서 승리했습니다.', 'You won the battle.'],
  ['대전에서 패배했습니다.', 'You lost the battle.'],
  ['대전이 무승부로 끝났습니다.', 'The battle ended in a draw.'],
  ['필드로 나가기', 'Go to Field'],
  ['방으로 돌아가기', 'Back to Room'],
  ['친구 화면', "Friend's screen"],
  ['친구가 필드에 나가 있어요.', 'Your friend is out on the field.'],
  ['같은 네트워크로 연결된 경우에만 필드로 나갈 수 있습니다.', 'You can go to the field only when connected on the same network.'],
];
ROOM_STRINGS.forEach(([ko, en], index) => {
  translations[ko] = en;
  friendKeys[ko] = 'friends.text.' + (90 + index);
});
/** An amount of money as the rest of the game writes it. */
function money(amount) {
  return t('money.label', { amount: Math.abs(amount).toLocaleString(language()) });
}
/** A room string with its {placeholders} filled in. */
function fill(ko, values) {
  return tr(ko).replace(/\{(\w+)\}/g, (whole, key) => (key in values ? String(values[key]) : whole));
}

/** What each battle rule may be set to, in the order its stepper walks them. */
const RULE_FIELDS = [
  ['format', '대전 형식', ['single'], () => tr('싱글 (1 대 1)')],
  ['teamSize', '총 출전 수', [1, 2, 3, 4, 5, 6], v => fill('{count}마리', { count: v })],
  ['entrySize', '엔트리 수', [1, 2, 3, 4, 5, 6], v => fill('{count}마리', { count: v })],
  ['moveChoice', '기술 선택', ['manual', 'auto'], v => tr(v === 'manual' ? '직접 선택' : '자동 선택')],
  ['level', '레벨', [0, 50, 100], v => tr(v === 0 ? '그대로' : v === 50 ? '모두 Lv.50' : '모두 Lv.100')],
  ['turnSeconds', '행동 대기 시간', [5, 10, 15, 20, 30, 45, 60], v => fill('{seconds}초', { seconds: v })],
  ['prepSeconds', '전투 준비 시간', [30, 60, 90, 120, 180], v => fill('{seconds}초', { seconds: v })],
  ['heldItems', '지닌 도구', [true, false], v => tr(v ? '허용' : '금지')],
  ['speciesClause', '같은 포켓몬 중복', [false, true], v => tr(v ? '금지' : '허용')],
  ['stake', '1인당 판돈', [0, 100, 500, 1000, 2000, 5000, 10000, 20000, 50000, 100000, 200000, 500000, 1000000],
    v => money(v)],
];

/**
 * A Pokémon as the rules have it fight: at the level they set, without its
 * held item if they ban them, fully healed. Both windows make the same copy.
 */
function underRules(pokemon, rules) {
  const p = structuredClone(pokemon);
  if (rules?.level) {
    const species = speciesOf(p.speciesId);
    if (species) p.experience = experienceForLevel(species.growthRate, rules.level);
  }
  if (rules && !rules.heldItems) p.heldItem = null;
  fullyHeal(p);
  return p;
}

const PROTOCOL = 10;
/** What one side may put up in a trade: two rows of five. */
const TRADE_SLOTS = 10;

export function installFriends(app) {
  const stage = document.getElementById('stage');
  let panel = null, layer = null, state = null, code = null, timer = null, busy = false;
  let offered = [], topKey = '', lastChatId = 0, doneBattleId = null;
  let room = null;              // the room panel's parts, once it is open
  let bag = null;               // the trade bag scene, while it is open
  let lastBeat = null, completedTrade = null, inspection = null, countdownClock = null, tradeAttemptAt = 0;
  let actionVersion = 0;
  let playing = false, friendlyView = null, battleAbort = null;
  let field = null, payout = null, battleResult = null;
  let openPicker = null, registerQuery = '';
  // Out on the field with the room left open, and each other's screen meanwhile.
  let away = false, sharing = false, screenTimer = null, placedKey = '', hudBack = null;
  let ruleDraft = null, ruleDraftRevision = -1, registering = [], entryPick = [], prepClock = null;
  const frameScroll = new Map();
  const scrollRegions = ['.friend-pokemon-grid', '.trade-offers'];

  function resetTradeDraft() {
    lastBeat = null; completedTrade = null; inspection = null; countdownClock = null;
  }
  function button(parent, labelText, fn, cls = '') {
    const b = node('button', labelText, 'btn small friend-btn' + (cls ? ' ' + cls : ''));
    b.type = 'button';
    b.onclick = () => run(fn);
    parent.append(b);
    return b;
  }
  function pokemonGrid(parent, entries, chosen, onPick, subtitle) {
    const grid = node('div', null, 'friend-pokemon-grid');
    for (const [index, p] of entries.entries()) {
      if (!p) continue;
      const card = node('button', null, 'friend-pokemon-card');
      card.type = 'button';
      card.classList.toggle('selected', chosen(p, index));
      card.setAttribute('aria-pressed', String(chosen(p, index)));
      const path = artPath(p);
      if (path) {
        const img = node('img'); img.src = url('assets', path); img.alt = ''; img.loading = 'lazy';
        card.append(img);
      }
      card.append(node('span', label(p)), node('small', subtitle(p, index)));
      card.onclick = () => onPick(p, index, card);
      grid.append(card);
    }
    parent.append(grid);
    return grid;
  }
  function message(s) {
    if (bag) { if (s) app.toast(s, 2600); return; }
    const n = panel?.querySelector('.friend-msg');
    if (n) n.textContent = s;
  }
  async function run(fn) {
    if (busy) return;
    busy = true;
    actionVersion++;
    message('');
    try { await fn(); } catch (e) { message(e.message || String(e)); }
    finally { busy = false; }
  }
  function label(p) {
    if (!p) return tr('미선택');
    const species = localized(speciesOf(p.speciesId)?.name, '#' + p.speciesId);
    const nickname = typeof p.nickname === 'string'
      ? p.nickname.replace(/[\u0000-\u001f\u007f‪-‮⁦-⁩]/g, '').trim().slice(0, 40)
      : '';
    return nickname && nickname !== species ? nickname + ' (' + species + ')' : species;
  }
  function details(parent, p) {
    if (!p) return;
    parent.append(node('p', label(p) + ' · ' + t('slot.level', { level: levelOf(p) }) + (p.shiny ? ' ✨' : '')));
    const types = node('div', null, 'pokemon-types');
    for (const type of standingTypes(p)) types.append(typeChip(type, true));
    parent.append(types);
    parent.append(node('p', (p.moves ?? []).map(m => localized(moveOf(m.move)?.name, m.move)).join(' · ')));
  }
  function inspectOffer(parent, entry) {
    if (entry.pokemon) {
      const p = entry.pokemon;
      details(parent, p);
      parent.append(node('p', t('pokemon.hp') + ' ' + Math.max(0, Math.round(p.hp)) + '/' + maxHp(p)));
      const stats = statsOf(p);
      parent.append(node('p', ['atk', 'def', 'spa', 'spd', 'spe'].map(key => t('stat.' + key) + ' ' + stats[key]).join(' · ')));
    } else {
      const item = itemOf(entry.slug);
      parent.append(node('strong', localized(item?.name, entry.slug) + ' × ' + entry.count));
      const move = item?.pocket === 'machines' && item.move ? moveOf(item.move) : null;
      if (move) parent.append(node('p', localized(move.name, item.move) + ' · ' + t('move.power') + ' ' + (move.power ?? '—')));
      const description = localized(move?.text ?? item?.text, '');
      if (description) parent.append(node('p', description));
    }
  }

  // -------------------------------------------------------------------------
  // Opening, closing, leaving
  // -------------------------------------------------------------------------
  function home() {
    panel.className = 'friend-panel';
    panel.replaceChildren(node('h3', tr('멀티플레이어')));
    const body = node('div', null, 'friend-body');
    panel.append(body, node('div', '', 'friend-msg'));
    body.append(node('p', tr('한 명이 방을 만들고 친구에게 초대 코드를 보내세요.')));
    button(body, tr('방 만들기'), async () => {
      const r = await cmd({ type: 'host' });
      code = r.code; state = r.state;
      openRoom(); pollStart();
    });
    const input = node('input');
    input.placeholder = tr('친구의 초대 코드');
    input.spellcheck = false;
    input.onkeydown = (event) => { if (event.key === 'Enter') joinButton.click(); };
    body.append(input);
    const joinButton = button(body, tr('참가'), async () => {
      state = await cmd({ type: 'join', code: input.value });
      code = null;
      openRoom(); pollStart();
    });
    button(body, tr('닫기'), close);
    input.focus({ preventScroll: true });
  }
  function close() {
    away = false;
    stopScreens();
    battleAbort?.abort();
    closeBag();
    if (friendlyView && app.scene === friendlyView) {
      app.pop();
      app.audio.playMusic(app.session.area?.music ?? null);
    }
    friendlyView = null; battleAbort = null;
    field?.setFriendMenu(false); field = null; payout = null;
    clearInterval(timer); timer = null;
    frameScroll.clear();
    layer?.remove(); layer = null; panel = null; state = null; code = null; offered = []; room = null;
    topKey = ''; lastChatId = 0; doneBattleId = null; battleResult = null;
    resetTradeDraft(); tradeAttemptAt = 0; playing = false; registering = []; entryPick = []; ruleDraftRevision = -1;
  }
  async function leave() {
    if (payout) await savePayout();
    if (state?.connected) state = await cmd({ type: 'leave' });
    if (state?.result && !state.result.done[state.side]) await applyTrade();
    await cmd({ type: 'stop' });
    close();
  }

  // -------------------------------------------------------------------------
  // The room: what to do on top, the chat underneath
  // -------------------------------------------------------------------------
  function openRoom() {
    panel.className = 'friend-panel friend-room';
    const head = node('div', null, 'friend-room-head');
    head.append(node('h3', tr('멀티플레이어 방')));
    // Only with a friend on this network or this computer: the screens never go through the relay.
    const toField = button(head, tr('필드로 나가기'), goField, 'friend-leave friend-to-field');
    toField.hidden = true;
    button(head, tr('방 나가기'), leave, 'friend-leave');
    const info = node('div', null, 'friend-room-info');
    const top = node('div', null, 'friend-body friend-room-top');
    const chat = node('section', null, 'friend-chat');
    const log = node('div', null, 'friend-chat-log');
    log.setAttribute('role', 'log');
    const form = node('div', null, 'friend-chat-form');
    const input = node('input');
    input.placeholder = tr('메시지 입력');
    input.maxLength = 120;
    input.onkeydown = (event) => {
      if (event.key === 'Enter' && !event.isComposing) { event.preventDefault(); void sendChat(); }
    };
    const send = node('button', tr('보내기'), 'btn small friend-btn');
    send.type = 'button';
    send.onclick = () => void sendChat();
    form.append(input, send);
    chat.append(log, form);
    panel.replaceChildren(head, info, top, chat, node('div', '', 'friend-msg'));
    room = { info, top, log, input, chat, toField, infoKey: '' };
    lastChatId = 0;
    topKey = '';
    drawRoom();
  }
  let sending = false;
  async function sendChat() {
    if (!room || sending) return;
    const text = room.input.value.trim();
    if (!text) return;
    sending = true;
    try {
      state = await cmd({ type: 'chat', text });
      room.input.value = '';
      drawChat();
    } catch (e) { message(e.message || String(e)); }
    finally { sending = false; room?.input.focus({ preventScroll: true }); }
  }
  function drawInfo() {
    if (!room) return;
    room.toField.hidden = !(state.connected && !state.left && state.via === 'direct' && !state.activity
      && state.protocol === PROTOCOL);
    // Trading has the whole panel to itself: no code, no chat under it.
    // Before a choice is made, and in a trade, the chat has the room below
    // the buttons.
    panel.classList.toggle('chat-fill', !state.activity || state.activity === 'trade');
    if (!room.chat.hidden && room.chatBehind) scrollChatDown();
    const showCode = code && !state.activity;
    const key = [showCode, state.activity, state.left, state.connected, state.online].join('|');
    if (key === room.infoKey) return;
    room.infoKey = key;
    room.info.replaceChildren();
    room.info.hidden = !!state.activity && !state.left;
    if (showCode) {
      room.info.append(node('span', tr('초대 코드'), 'friend-code-label'));
      const c = node('span', code, 'friend-code');
      room.info.append(c);
      button(room.info, tr('복사'), async () => {
        await globalThis.pdc.friends.copy(code);
        message(tr('초대 코드를 복사했습니다.'));
      });
    }
    // Without the relay the room can still be joined, but only from this network.
    const waiting = state.online === false ? '친구 연결 대기 중 · 같은 네트워크에서만 참가 가능' : '친구 연결 대기 중';
    room.info.append(node('span', state.left ? tr('친구가 방에서 나갔습니다.') : state.connected ? tr('친구 연결됨') : tr(waiting),
      'friend-status' + (state.connected ? ' on' : '')));
  }
  function chatLine(cls, who, text) {
    const line = node('div', null, 'friend-chat-line ' + cls);
    if (who) line.append(node('b', who));
    line.append(node('span', text));
    return line;
  }
  function systemText(entry) {
    switch (entry.system) {
      case 'joined': return tr('친구가 들어왔습니다.');
      case 'left': return entry.side === state.side ? null : tr('친구가 방에서 나갔습니다.');
      case 'tradeOpened': return tr('교환 화면을 열었습니다.');
      case 'battleOpened': return tr('배틀 준비를 열었습니다.');
      case 'backToRoom': return tr('친구 방으로 돌아왔습니다.');
      case 'tradeDone': return tr('교환이 완료되었습니다.');
      default: return null;
    }
  }
  /**
   * A new line in the chat. The room's own news and what you sent yourself
   * always bring the log to its end; a friend's message does too unless you
   * have scrolled up to read something older.
   */
  function appendChat(line) {
    const log = room.log;
    const atBottom = log.clientHeight === 0 || log.scrollHeight - log.scrollTop - log.clientHeight < 8;
    log.append(line);
    while (log.childElementCount > 80) log.firstElementChild.remove();
    if (atBottom || !line.classList.contains('theirs')) scrollChatDown();
  }
  function scrollChatDown() {
    if (!room) return;
    room.log.scrollTop = room.log.scrollHeight;
    // A log hidden behind the trade has no height to scroll; it is brought
    // to its end again when it shows.
    room.chatBehind = room.log.clientHeight === 0;
  }
  function drawChat() {
    if (!room || !state?.chat) return;
    for (const entry of state.chat) {
      if (entry.id <= lastChatId) continue;
      lastChatId = entry.id;
      if (entry.system) {
        const text = systemText(entry);
        if (text) appendChat(chatLine('system', null, text));
      } else {
        const mine = entry.side === state.side;
        appendChat(chatLine(mine ? 'mine' : 'theirs', mine ? tr('나') : tr('친구'), entry.text));
      }
    }
  }
  /** Everything but the chat and the clock: what the top half is drawn from. */
  function keyOf(s) {
    const { remainingMs, prepRemainingMs, chat, ...stable } = s;
    return JSON.stringify(stable) + '|' + (bag ? 'bag' : '') + '|' + doneBattleId + '|' + playing;
  }
  function drawRoom() {
    if (!room || !state) return;
    drawInfo();
    drawChat();
    topKey = keyOf(state);
    drawTop();
  }
  function rememberScroll(body) {
    frameScroll.set(body.dataset.view, body.scrollTop);
    for (const selector of scrollRegions) {
      const region = body.querySelector(selector);
      if (region) frameScroll.set(body.dataset.view + selector, region.scrollTop);
    }
  }
  function restoreScroll(body) {
    body.scrollTop = frameScroll.get(body.dataset.view) ?? 0;
    for (const selector of scrollRegions) {
      const region = body.querySelector(selector);
      if (region) region.scrollTop = frameScroll.get(body.dataset.view + selector) ?? 0;
    }
  }
  function drawTop() {
    if (!room || !state || playing) return;
    const top = room.top;
    if (top.dataset.view) rememberScroll(top);
    const view = state.activity ?? 'room';
    top.dataset.view = view;
    top.replaceChildren();
    // A list dropped from the rules floats on the panel; drawn again only if still open.
    panel.querySelector(':scope > .friend-picker')?.remove();
    panel.querySelector(':scope > .trade-detail-cover')?.remove();
    if (state.protocol !== PROTOCOL) {
      top.append(node('p', tr('양쪽 모두 최신 버전으로 실행해야 합니다.')));
    } else if (state.activity === 'trade') drawTrade(top);
    else if (state.activity === 'battle') drawBattle(top);
    else drawChoices(top);
    panel.classList.toggle('peer-view', !!top.querySelector('.friend-peer-room'));
    restoreScroll(top);
    refreshCountdown();
  }
  function drawChoices(top) {
    if (state.connected && state.away?.[1 - state.side]) {
      top.append(node('p', tr('친구가 필드에 나가 있어요.'), 'friend-room-hint'));
      // Only the place: the picture itself is laid over it from outside the page.
      top.append(node('div', null, 'friend-peer-room'));
      return;
    }
    top.append(node('p', state.connected ? tr('무엇을 할까요?') : tr('친구가 들어오면 교환이나 배틀을 고를 수 있어요.'), 'friend-room-hint'));
    const choices = node('div', null, 'friend-activity-choices');
    for (const [activity, text, icon] of [['trade', tr('교환'), '⇄'], ['battle', tr('배틀'), '⚔']]) {
      const b = node('button', null, 'btn friend-activity');
      b.type = 'button';
      b.append(node('span', icon, 'friend-activity-icon'), node('span', text));
      b.disabled = !state.connected;
      b.onclick = () => run(async () => {
        app.audio.blip('confirm');
        state = await cmd({ type: 'activity', activity });
        drawRoom();
      });
      choices.append(b);
    }
    top.append(choices);
  }
  // -------------------------------------------------------------------------
  // Out on the field, the room open behind
  // -------------------------------------------------------------------------
  async function goField() {
    if (!state?.connected || state.via !== 'direct') return;
    state = await cmd({ type: 'away', on: true });
    away = true;
    app.audio.blip('select');
    if (layer) layer.style.display = 'none';
    field?.setFriendMenu(false);
    syncScreens();
  }
  async function returnToRoom() {
    if (!away || !app.scene?.friendField) return;
    await app.session.save();
    away = false;
    field = app.scene;
    field.setFriendMenu(true);
    if (layer) layer.style.display = '';
    app.audio.blip('select');
    try { state = await cmd({ type: 'away', on: false }); } catch (e) { message(e.message || String(e)); }
    syncScreens();
    drawRoom();
  }
  /** Trade pictures while either of you is out on the field, and only then. */
  function syncScreens() {
    const on = !!(state?.connected && !state.left && state.via === 'direct' && state.away?.some(Boolean));
    if (on !== sharing) {
      sharing = on;
      globalThis.pdc.friends.share(on).catch(() => {});
    }
    if (on && !screenTimer) screenTimer = setInterval(placePeer, 200);
    if (!on && screenTimer) { clearInterval(screenTimer); screenTimer = null; }
    placePeer();
  }
  function stopScreens() {
    if (sharing) globalThis.pdc.friends.share(false).catch(() => {});
    sharing = false;
    clearInterval(screenTimer); screenTimer = null;
    placedKey = '';
    globalThis.pdc.friends.place(null).catch(() => {});
    hudBack?.remove(); hudBack = null;
  }
  /**
   * Where the friend's screen goes: out on the field, against the badge case
   * in the gap between it and the status window, as large as fits without
   * reaching the companion's column (its widest sprite, 96 pixels, centred on
   * it); in the room, where the trade and battle buttons were.
   */
  function peerRect() {
    if (!sharing) return null;
    if (away) {
      const hud = app.scene?.friendField ? stage.querySelector('.hud') : null;
      const status = hud?.querySelector(':scope > .hud-window');
      const purse = hud?.querySelector('.hud-purse');
      if (!status || !purse) return null;
      const a = status.getBoundingClientRect(), b = purse.getBoundingClientRect();
      const box = stage.getBoundingClientRect();
      const zoom = box.width / VIEW_WIDTH;
      const gap = 4 * zoom;
      const companionEdge = box.left + (COMPANION_X * FIELD_ZOOM + 48 + 6) * zoom;
      const right = b.left - gap;
      const left = Math.max(a.right + gap, companionEdge);
      let width = right - left, height = width * 9 / 16;
      const tallest = a.height * 1.6;
      if (height > tallest) { height = tallest; width = height * 16 / 9; }
      if (width < 40 * zoom) return null;
      return { x: right - width, y: a.top, width, height };
    }
    if (!layer || layer.style.display === 'none') return null;
    const place = room?.top.querySelector('.friend-peer-room');
    if (!place) return null;
    const r = place.getBoundingClientRect();
    return r.width > 0 && r.height > 0 ? { x: r.left, y: r.top, width: r.width, height: r.height } : null;
  }
  function placePeer() {
    const rect = peerRect();
    const key = rect ? [rect.x, rect.y, rect.width, rect.height].map(Math.round).join(',') : '';
    if (key !== placedKey) {
      placedKey = key;
      globalThis.pdc.friends.place(rect).catch(() => {});
    }
    placeHudBack();
  }
  /** "Back to Room" beside the field's Friends button while out on the field. */
  function placeHudBack() {
    const hud = away && app.scene?.friendField ? stage.querySelector('.hud') : null;
    const friends = hud && [...hud.querySelectorAll('button')].find(b => b.textContent === t('friends.hud'));
    if (!friends) { hudBack?.remove(); hudBack = null; return; }
    if (hudBack && hudBack.previousElementSibling === friends) return;
    hudBack?.remove();
    hudBack = node('button', tr('방으로 돌아가기'), 'btn small friend-back-hud');
    hudBack.type = 'button';
    hudBack.onclick = () => run(returnToRoom);
    friends.after(hudBack);
  }
  function backToRoomButton(parent) {
    return button(parent, tr('돌아가기'), async () => {
      state = await cmd({ type: 'activity', activity: null });
      app.audio.blip('cancel');
      drawRoom();
    }, 'friend-back');
  }

  // -------------------------------------------------------------------------
  // Trade
  // -------------------------------------------------------------------------
  async function publishTrade(pokemon, items) {
    const next = await cmd({ type: 'tradeOffer', pokemon, items });
    offered = pokemon;
    state = next;
  }
  async function rejectTrade() {
    try {
      state = await cmd({ type: 'tradeReject' });
      offered = [];
      resetTradeDraft();
    } catch (error) {
      state = await cmd({ type: 'state' });
      if (!state.result) throw error;
    }
    drawRoom();
  }
  function offerGrid(parent, offer, own, editable, confirmed) {
    const column = node('section', null, 'trade-offer');
    const title = node('div', null, 'trade-grid-heading');
    title.append(node('strong', tr(own ? '내가 줄 물품' : '친구가 줄 물품')),
      node('span', tr(confirmed ? '확정됨' : '확정 대기'), confirmed ? 'trade-confirmed-badge' : 'trade-pending'));
    const grid = node('div', null, 'trade-grid');
    const entries = [...offer.pokemon.map((pokemon, index) => ({ pokemon, index })), ...offer.items];
    for (let index = 0; index < TRADE_SLOTS; index++) {
      const entry = entries[index];
      const cell = node('div', null, 'trade-cell' + (entry ? ' filled' : ''));
      if (entry?.pokemon) {
        const p = entry.pokemon;
        const path = artPath(p);
        if (path) {
          const img = node('img'); img.src = url('assets', path); img.alt = ''; cell.append(img);
        }
        cell.append(node('span', label(p) + (p.shiny ? ' ✨' : ''), 'trade-cell-label'));
        cell.title = label(p) + ' · ' + t('slot.level', { level: levelOf(p) });
        if (own && editable) addRemove(cell, async () => publishTrade(offered.filter((_, i) => i !== entry.index), offer.items));
      } else if (entry) {
        const item = itemOf(entry.slug);
        const name = localized(item?.name, entry.slug);
        cell.title = name;
        const img = node('img'); img.src = url('assets', 'items/' + entry.slug + '.png'); img.alt = '';
        img.onerror = () => img.remove();
        // The count in the corner across from the remove button, as the bag
        // writes it, so it never sits on top of the name.
        cell.append(img, node('span', name, 'trade-cell-label'), node('span', '×' + entry.count, 'item-count trade-count'));
        cell.title = name + ' ×' + entry.count;
        if (own && editable) addRemove(cell, async () => publishTrade(offered, offer.items.filter(item => item.slug !== entry.slug)));
      }
      if (!own && entry) {
        const hit = button(cell, '', () => {
          inspection = inspection?.revision === state.revision && inspection.index === index ? null : { revision: state.revision, index };
          app.audio.blip('select');
          drawTop();
        });
        hit.classList.add('trade-inspect-hit');
        hit.setAttribute('aria-label', tr('세부 정보') + ' · ' + cell.title);
        const active = inspection?.revision === state.revision && inspection.index === index;
        hit.setAttribute('aria-pressed', String(active));
        cell.classList.toggle('inspected', active);
      }
      grid.append(cell);
    }
    column.append(title, grid);
    parent.append(column);
  }
  function addRemove(cell, change) {
    const remove = button(cell, '×', async () => {
      await change();
      app.audio.blip('cancel');
      drawRoom();
    });
    remove.classList.add('trade-remove');
    remove.setAttribute('aria-label', tr('빼기'));
  }
  function validateExchange(outgoing, incoming) {
    const session = app.session;
    for (const item of outgoing.items) {
      if (!tradeItem(item.slug) || !Number.isSafeInteger(item.count) || item.count < 1 || session.countOf(item.slug) < item.count)
        throw Error(tr('보유 수량을 확인하세요.'));
    }
    if (outgoing.pokemon.length !== offered.length || new Set(offered).size !== offered.length ||
        offered.some(pokemon => !session.box.includes(pokemon) || pokemon.rider))
      throw Error(tr('원래 제안한 포켓몬을 찾을 수 없습니다.'));
    for (const item of incoming.items) {
      if (!tradeItem(item.slug) || !Number.isSafeInteger(item.count) || item.count < 1)
        throw Error(tr('상대가 보낸 아이템 정보가 올바르지 않습니다.'));
      const sent = outgoing.items.find(entry => entry.slug === item.slug)?.count ?? 0;
      const next = session.countOf(item.slug) - sent + item.count;
      if (!Number.isSafeInteger(next) || (oneAtATime(item.slug) && next > 1))
        throw Error(tr('이미 가진 기술머신이나 도구가 포함되어 있습니다.'));
    }
    if (incoming.pokemon.some(p => !speciesOf(p.speciesId) || !Array.isArray(p.moves) ||
        !p.ivs || !Number.isInteger(p.experience) || p.rider))
      throw Error(tr('받은 포켓몬 정보 오류. 저장하지 않았습니다.'));
  }
  function drawTrade(top) {
    const me = state.side, other = 1 - me;
    const own = state.offers[me], theirs = state.offers[other];
    const editable = !state.result && !state.deadline && !state.confirmed[me];

    // Where the trade stands, first, so the countdown is never scrolled away.
    const status = node('div', null, 'trade-status');
    status.setAttribute('role', 'status');
    if (state.result) {
      const saved = state.result.done[me];
      const complete = state.result.done.every(Boolean);
      status.append(node('span', tr(complete ? '거래 완료' : saved ? '상대방 저장을 기다리는 중…' : '거래 저장 중…'), complete ? 'trade-ready' : 'trade-pending'));
      if (complete && completedTrade !== state.result.id) {
        completedTrade = state.result.id;
        status.classList.add('trade-complete');
        app.audio.blip('confirm');
      }
      if (!saved) button(status, tr('다시 저장'), applyTrade);
    } else if (state.deadline) {
      status.append(node('span', null, 'trade-countdown'));
    } else if (state.rejected) {
      status.append(node('span', tr('거래가 거절되었습니다.'), 'trade-pending'));
    } else {
      if (state.confirmed[me]) status.append(node('span', tr('친구의 확인을 기다립니다.'), 'trade-pending'));
    }
    if (status.childElementCount) top.append(status);

    const offers = node('div', null, 'trade-offers');
    offerGrid(offers, own, true, editable, state.confirmed[me]);
    offerGrid(offers, theirs, false, false, state.confirmed[other]);
    top.append(offers);
    const entries = [...theirs.pokemon.map((pokemon, index) => ({ pokemon, index })), ...theirs.items];
    const inspected = inspection?.revision === state.revision && entries[inspection.index];
    if (inspected) {
      const cover = node('div', null, 'trade-detail-cover');
      const sheet = node('section', null, 'trade-inspector trade-detail-sheet');
      sheet.setAttribute('role', 'dialog');
      sheet.setAttribute('aria-modal', 'true');
      sheet.setAttribute('aria-label', tr('세부 정보'));
      const data = node('div', null, 'trade-detail-content');
      inspectOffer(data, inspected);
      sheet.append(data);
      const hide = () => { inspection = null; app.audio.blip('cancel'); drawTop(); };
      const done = button(sheet, tr('닫기'), hide);
      cover.onclick = (event) => { if (event.target === cover) hide(); };
      cover.onkeydown = (event) => {
        if (event.key === 'Escape') { event.stopPropagation(); hide(); }
        if (event.key === 'Tab') { event.preventDefault(); done.focus({ preventScroll: true }); }
      };
      cover.append(sheet);
      panel.append(cover);
      queueMicrotask(() => { if (done.isConnected) done.focus({ preventScroll: true }); });
    }

    if (state.result) return;
    const actions = node('div', null, 'trade-actions friend-top-actions');
    const add = button(actions, tr('항목 추가'), () => { app.audio.blip('select'); openTradeBag(); }, 'trade-add');
    add.disabled = !editable || own.pokemon.length + own.items.length >= TRADE_SLOTS;
    const isConfirmed = state.confirmed[me];
    const yes = button(actions, tr(isConfirmed ? '확정 해제' : '확정'), async () => {
      if (isConfirmed) {
        state = await cmd({ type: 'unconfirm', revision: state.revision });
        app.audio.blip('cancel');
        drawRoom();
        return;
      }
      validateExchange(own, theirs);
      state = await cmd({ type: 'confirm', revision: state.revision });
      app.audio.blip('confirm');
      drawRoom();
    });
    yes.classList.add('trade-confirm');
    yes.setAttribute('aria-pressed', String(isConfirmed));
    yes.disabled = !isConfirmed && (!!state.deadline || !state.offers.some(offer => offer.pokemon.length || offer.items.length));
    const no = button(actions, tr('거절'), async () => { await rejectTrade(); app.audio.blip('cancel'); });
    no.classList.add('trade-reject');
    no.disabled = !!state.rejected;
    const back = backToRoomButton(actions);
    back.disabled = !!state.deadline;
    top.append(actions);
  }
  function refreshCountdown() {
    const countdown = panel?.querySelector('.trade-countdown');
    if (!countdown || !state?.deadline) { lastBeat = null; countdownClock = null; return; }
    if (countdownClock?.deadline !== state.deadline) {
      const milliseconds = Number.isFinite(state.remainingMs) ? state.remainingMs : state.deadline - Date.now();
      countdownClock = { deadline: state.deadline, ends: performance.now() + Math.max(0, milliseconds) };
    }
    const remaining = Math.max(0, Math.ceil((countdownClock.ends - performance.now()) / 1000));
    const beat = state.deadline + ':' + remaining;
    countdown.textContent = t('friends.counting', { seconds: remaining });
    if (lastBeat !== beat && remaining > 0) {
      lastBeat = beat;
      app.audio.blip('select');
      if (typeof countdown.animate === 'function' && !window.matchMedia('(prefers-reduced-motion: reduce)').matches)
        countdown.animate([{ opacity: .55, transform: 'scale(.96)' }, { opacity: 1, transform: 'scale(1)' }], { duration: 220 });
    }
  }

  /**
   * What to put up, in a screen laid out like the bag: its Items and Box tabs
   * and nothing else.
   */
  function openTradeBag() {
    if (bag || !state || state.activity !== 'trade') return;
    const session = app.session;
    const offer = () => state.offers[state.side];
    const full = () => offer().pokemon.length + offer().items.length >= TRADE_SLOTS;
    const bagState = {
      tab: 'items', pocket: TRADE_POCKETS[1], selected: null, boxQuery: '', moving: null,
      trade: {
        label: tr('올리기'),
        listed: new Set(offer().items.map(item => item.slug)),
        add: (slug, count = 1) => { void run(async () => {
          if (full()) throw Error(tr('더 올릴 수 없습니다.'));
          if (!Number.isSafeInteger(count) || count < 1 || session.countOf(slug) < count ||
              offer().items.some(item => item.slug === slug))
            throw Error(tr('보유 수량을 확인하세요.'));
          await publishTrade(offered, [...offer().items, { slug, count }]);
          app.audio.blip('confirm');
          closeBag();
          drawRoom();
        }); },
        blocked: pokemon => pokemon.rider ? tr('합체한 포켓몬은 교환할 수 없습니다.')
          : offered.includes(pokemon) ? tr('이미 올린 포켓몬입니다.')
          : full() ? tr('더 올릴 수 없습니다.') : null,
        addPokemon: pokemon => { void run(async () => {
          if (!session.box.includes(pokemon)) throw Error(tr('원래 제안한 포켓몬을 찾을 수 없습니다.'));
          if (full()) throw Error(tr('더 올릴 수 없습니다.'));
          await publishTrade([...offered, pokemon], offer().items);
          app.audio.blip('confirm');
          closeBag();
          drawRoom();
        }); },
      },
    };
    const scene = {
      keepBelow: true,
      keepBelowRunning: true,
      friendTradeBag: true,
      mount(appRef) {
        const tabs = el('div.tab-strip');
        const body = el('div.screen-body.tabbed');
        const rebuild = () => {
          setChildren(tabs, ['items', 'box'].map(name => el('button.tab', {
            type: 'button',
            text: t(`inventory.${name}`),
            'aria-pressed': String(bagState.tab === name),
            onClick: () => {
              if (bagState.tab === name) return;
              appRef.audio.blip('select');
              bagState.tab = name;
              rebuild();
            },
          })));
          body.replaceChildren(bagState.tab === 'box'
            ? boxTab(appRef, session, bagState)
            : itemsTab(appRef, session, rebuild, bagState));
        };
        rebuild();
        return el('div.screen.inventory-screen.friend-trade-bag', {}, [
          el('div.screen-header', {}, [
            tabs,
            el('span.friend-trade-bag-title', { text: tr('교환할 항목 고르기') }),
            el('span.spacer'),
            uiButton(tr('돌아가기'), () => { appRef.audio.blip('cancel'); closeBag(); drawRoom(); }, { className: 'small' }),
          ]),
          body,
        ]);
      },
      unmount() {},
    };
    bag = scene;
    if (layer) layer.hidden = true;
    app.push(scene);
  }
  function closeBag() {
    if (!bag) return;
    const scene = bag;
    bag = null;
    if (app.scene === scene) app.pop();
    if (layer && !playing) layer.hidden = false;
  }

  // -------------------------------------------------------------------------
  // Battle
  // -------------------------------------------------------------------------
  function sameRules(a, b) {
    return RULE_FIELDS.every(([key]) => a?.[key] === b?.[key]);
  }
  function drawBattle(top) {
    if (state.battle?.teams) {
      if (doneBattleId === state.battle.id) {
        top.append(node('p', tr('친구가 대전을 마무리하는 중…'), 'friend-room-hint'));
      } else if (!playing) {
        queueMicrotask(playFriendlyBattle);
      }
      return;
    }
    if (state.phase === 'rules') drawRules(top);
    else if (state.phase === 'register') drawRegister(top);
    else if (state.phase === 'preview') drawPreview(top);
  }
  /**
   * The rules. The host sets them, each row a stepper, a list or a number to
   * type, and proposes them; the guest sees nothing of them until then, and
   * after that sees them as they are and agrees.
   */
  function drawRules(top) {
    const me = state.side, host = me === 0;
    const proposed = !!state.rulesAccepted[0];
    if (ruleDraftRevision !== state.rulesRevision) {
      ruleDraft = { ...state.rules };
      ruleDraftRevision = state.rulesRevision;
    }
    const actions = node('div', null, 'friend-top-actions');
    const waiting = !host && !proposed;
    const changed = host && !sameRules(ruleDraft, state.rules);
    // A press anywhere but on an open list folds it away; nothing is redrawn,
    // so the press still lands on whatever it was meant for.
    const foldPicker = () => {
      openPicker = null;
      panel?.querySelector(':scope > .friend-picker')?.remove();
      top.querySelector('.friend-picker-toggle[aria-expanded="true"]')?.setAttribute('aria-expanded', 'false');
    };
    panel.onpointerdown = (event) => {
      if (!openPicker || event.target.closest?.('.friend-picker-host, .friend-picker')) return;
      foldPicker();
    };
    top.onscroll = () => { if (openPicker) foldPicker(); };
    top.append(node('h4', tr('배틀 룰'), 'friend-section-title'));
    const hint = waiting ? '호스트가 규칙을 정하고 있습니다.' : host
      ? (changed || !proposed ? '규칙을 정해 제안하세요. 둘 다 동의하면 포켓몬을 등록합니다.' : '친구의 동의를 기다립니다.')
      : (state.rulesAccepted[1] ? '친구의 동의를 기다립니다.' : '호스트가 규칙을 제안했습니다. 확인하고 동의하세요.');
    top.append(node('p', tr(hint), 'friend-room-hint'));
    const shown = host ? ruleDraft : state.rules;
    // While the host is still choosing, the table keeps its place but shows
    // nothing, so the buttons under it stand where they will be.
    const table = node('div', null, 'friend-rule-table' + (waiting ? ' waiting' : ''));
    if (waiting) table.setAttribute('aria-hidden', 'true');
    let primary = null;
    const refreshPrimary = () => {
      if (!primary) return;
      primary.disabled = sameRules(ruleDraft, state.rules) && proposed;
    };
    for (const [key, labelText, values, show] of RULE_FIELDS) {
      const row = node('div', null, 'friend-rule-row');
      row.append(node('span', tr(labelText), 'friend-rule-name'));
      const control = node('span', null, 'friend-rule-control');
      const edited = host && ruleDraft[key] !== state.rules[key];
      if (!host || values.length < 2) {
        control.append(node('span', show(shown[key]), 'friend-rule-value'));
      } else if (key === 'stake') {
        // Typed in, any whole amount up to a million.
        const input = node('input', null, 'friend-stake' + (edited ? ' edited' : ''));
        input.type = 'number'; input.min = '0'; input.max = '1000000'; input.step = '100';
        input.inputMode = 'numeric';
        input.value = String(ruleDraft.stake);
        input.setAttribute('aria-label', tr(labelText));
        input.oninput = () => {
          const amount = Number(input.value);
          ruleDraft = { ...ruleDraft, stake: Number.isSafeInteger(amount) && amount >= 0 && amount <= 1000000 ? amount : NaN };
          input.classList.toggle('edited', ruleDraft.stake !== state.rules.stake);
          refreshPrimary();
        };
        input.onkeydown = (event) => { if (event.key === 'Enter') input.blur(); };
        control.append(input);
      } else if (key === 'turnSeconds' || key === 'prepSeconds') {
        // A value with an arrow; the arrow drops a list of the choices under it.
        control.classList.add('friend-picker-host');
        const toggle = node('button', null, 'btn small friend-picker-toggle' + (edited ? ' edited' : ''));
        toggle.type = 'button';
        toggle.append(node('span', show(ruleDraft[key]), 'friend-rule-value'), node('span', '▼', 'friend-picker-arrow'));
        toggle.setAttribute('aria-expanded', String(openPicker === key));
        toggle.onclick = () => {
          openPicker = openPicker === key ? null : key;
          app.audio.blip('select');
          drawTop();
        };
        control.append(toggle);
        if (openPicker === key) {
          const list = node('div', null, 'friend-picker');
          list.setAttribute('role', 'listbox');
          for (const value of values) {
            const option = node('button', show(value), 'friend-picker-option');
            option.type = 'button';
            option.setAttribute('role', 'option');
            option.setAttribute('aria-selected', String(value === ruleDraft[key]));
            option.onclick = () => {
              ruleDraft = { ...ruleDraft, [key]: value };
              openPicker = null;
              app.audio.blip('select');
              drawTop();
            };
            list.append(option);
          }
          // Laid over the whole panel, under its arrow, so the scrolling
          // rules area does not cut it off.
          panel.append(list);
          requestAnimationFrame(() => {
            const outer = panel.getBoundingClientRect(), at = toggle.getBoundingClientRect();
            const k = panel.offsetWidth / (outer.width || 1);
            const below = (at.bottom - outer.top) * k + 2;
            list.style.left = (at.left - outer.left) * k + 'px';
            list.style.top = below + 'px';
            list.style.minWidth = at.width * k + 'px';
            list.style.maxHeight = Math.max(60, panel.offsetHeight - below - 4) + 'px';
            list.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
          });
        }
      } else {
        const allowed = key === 'entrySize' ? values.filter(v => v <= ruleDraft.teamSize) : values;
        const index = Math.max(0, allowed.indexOf(ruleDraft[key]));
        const step = (by) => {
          const next = allowed[index + by];
          if (next === undefined) return;
          ruleDraft = { ...ruleDraft, [key]: next };
          if (key === 'teamSize' && ruleDraft.entrySize > next) ruleDraft.entrySize = next;
          openPicker = null;
          app.audio.blip('select');
          drawTop();
        };
        const less = button(control, '◀', () => step(-1), 'friend-step');
        control.append(node('span', show(ruleDraft[key]), 'friend-rule-value' + (edited ? ' edited' : '')));
        const more = button(control, '▶', () => step(1), 'friend-step');
        less.disabled = index <= 0;
        more.disabled = index >= allowed.length - 1;
        less.setAttribute('aria-label', tr(labelText) + ' −');
        more.setAttribute('aria-label', tr(labelText) + ' +');
      }
      row.append(control);
      table.append(row);
    }
    top.append(table);
    top.append(node('p', fill('내 소지금 {money}', { money: money(app.session.money) }), 'friend-rule-balance'));
    if (host) {
      primary = button(actions, tr('규칙 제안'), async () => {
        openPicker = null;
        if (!Number.isSafeInteger(ruleDraft.stake)) throw Error(tr('판돈은 0~1,000,000원으로 입력하세요.'));
        if (ruleDraft.stake > app.session.money) throw Error(tr('소지금이 부족합니다.'));
        state = await cmd({ type: 'proposeRules', rules: ruleDraft });
        app.audio.blip('confirm');
        drawRoom();
      }, 'primary');
      refreshPrimary();
    } else {
      const agree = button(actions, tr('이 규칙에 동의'), async () => {
        if (state.rules.stake > app.session.money) throw Error(tr('소지금이 부족합니다.'));
        state = await cmd({ type: 'acceptRules', revision: state.rulesRevision });
        app.audio.blip('confirm');
        drawRoom();
      }, 'primary');
      agree.disabled = waiting || !!state.rulesAccepted[1];
    }
    backToRoomButton(actions);
    top.append(actions);
  }
  /**
   * The status check, as the battle menus lay it out: the weather and the
   * terrain on top with what covers the whole field, and underneath one
   * side's stat stages and what it has put up, the side picked by two buttons.
   */
  function statusView(status, sideKey, pick) {
    const box = node('div', null, 'friend-status');
    if (!status) return box;
    const turnsLeft = (turns) => Number.isFinite(turns) && turns > 0 ? ' · ' + fill('남은 {turns}턴', { turns }) : '';
    const moveName = (slug) => localized(moveOf(slug)?.name, slug);
    const fieldRows = node('div', null, 'friend-status-field');
    const weather = status.weather
      ? t('weather.' + status.weather + (status.primal ? '.primalName' : '.name')) + turnsLeft(status.weatherTurns)
      : tr('없음');
    const terrain = status.terrain ? t('terrain.' + status.terrain + '.name') + turnsLeft(status.terrainTurns) : tr('없음');
    for (const [label, value] of [[tr('날씨'), weather], [tr('필드'), terrain]]) {
      const row = node('div', null, 'friend-status-row');
      row.append(node('span', label, 'friend-status-label'), node('span', value, 'friend-status-value'));
      fieldRows.append(row);
    }
    const wide = [['trick-room', status.trickRoom], ['gravity', status.gravity], ['magic-room', status.magicRoom], ['wonder-room', status.wonderRoom]]
      .filter(([, turns]) => turns > 0).map(([slug, turns]) => moveName(slug) + turnsLeft(turns));
    if (wide.length) fieldRows.append(node('div', wide.join(' / '), 'friend-status-wide'));
    box.append(fieldRows);
    const switcher = node('div', null, 'friend-status-switch');
    for (const [key, label] of [['mine', tr('나')], ['theirs', tr('상대')]]) {
      const b = node('button', label, 'btn small friend-status-tab');
      b.type = 'button';
      b.setAttribute('aria-pressed', String(key === sideKey));
      b.onclick = () => { if (key !== sideKey) { app.audio.blip('select'); pick(key); } };
      switcher.append(b);
    }
    const side = status[sideKey];
    if (side?.pokemon) switcher.append(node('span', label(side.pokemon), 'friend-status-name'));
    box.append(switcher);
    const stages = node('div', null, 'friend-status-stages');
    for (const stat of ['atk', 'def', 'spa', 'spd', 'spe', 'acc', 'eva']) {
      const value = side?.stages?.[stat] ?? 0;
      const cell = node('span', null, 'friend-stage' + (value > 0 ? ' up' : value < 0 ? ' down' : ''));
      cell.append(node('span', t('stat.' + stat)), node('b', value > 0 ? '+' + value : value < 0 ? '−' + -value : '±0'));
      stages.append(cell);
    }
    box.append(stages);
    const effects = [];
    if (side) {
      if (side.screens.physical > 0) effects.push(moveName('reflect') + turnsLeft(side.screens.physical));
      if (side.screens.special > 0) effects.push(moveName('light-screen') + turnsLeft(side.screens.special));
      if (side.tailwind > 0) effects.push(moveName('tailwind') + turnsLeft(side.tailwind));
      if (side.guards.safeguard > 0) effects.push(moveName('safeguard') + turnsLeft(side.guards.safeguard));
      if (side.guards.mist > 0) effects.push(moveName('mist') + turnsLeft(side.guards.mist));
      if (side.guards.luckyChant > 0) effects.push(moveName('lucky-chant') + turnsLeft(side.guards.luckyChant));
      for (const [key, slug] of [['stealthRock', 'stealth-rock'], ['spikes', 'spikes'], ['toxicSpikes', 'toxic-spikes'], ['stickyWeb', 'sticky-web']]) {
        const layers = side.hazards[key] ?? 0;
        if (layers > 0) effects.push(moveName(slug) + (layers > 1 ? ' ×' + layers : ''));
      }
    }
    // Screens, winds and hazards, only when a side has any.
    if (effects.length) box.append(node('p', effects.join(' / '), 'friend-status-effects'));
    return box;
  }
  /** Every Pokémon the player has, the one out with them first. */
  function ownPokemon() {
    return [app.session.active, ...app.session.box].filter(p => p && !p.rider);
  }
  function drawRegister(top) {
    const me = state.side, rules = state.rules;
    top.append(node('h4', tr('출전할 포켓몬 등록'), 'friend-section-title'));
    if (state.registered[me]) {
      top.append(node('p', tr('친구의 등록을 기다립니다.'), 'friend-room-hint'));
      return;
    }
    const mine = ownPokemon();
    registering = registering.filter(p => mine.includes(p)).slice(0, rules.teamSize);
    const line = node('div', null, 'friend-register-line');
    line.append(node('p', fill('포켓몬 {count}마리를 고르세요. ({chosen}/{count})', { count: rules.teamSize, chosen: registering.length }), 'friend-room-hint'));
    const search = node('input', null, 'item-search friend-search');
    search.type = 'search';
    search.placeholder = t('box.search');
    search.setAttribute('aria-label', t('box.search'));
    search.value = registerQuery;
    line.append(search);
    top.append(line);
    const grid = pokemonGrid(top, mine, p => registering.includes(p), p => {
      if (registering.includes(p)) registering = registering.filter(x => x !== p);
      else if (registering.length < rules.teamSize) {
        if (rules.speciesClause && registering.some(x => x.speciesId === p.speciesId))
          { message(tr('같은 포켓몬은 한 마리만 낼 수 있습니다.')); return; }
        registering.push(p);
      } else { message(tr('선택 한도입니다. 선택한 포켓몬을 다시 눌러 해제하세요.')); return; }
      app.audio.blip('select');
      drawTop();
    }, p => {
      const order = registering.indexOf(p);
      return (order >= 0 ? '#' + (order + 1) + ' · ' : '') + t('slot.level', { level: levelOf(underRules(p, rules)) });
    });
    // Narrowing the grid hides cards in place, so the box keeps its focus.
    const narrow = () => {
      [...grid.children].forEach((card, index) => { card.hidden = !matchesName(mine[index], registerQuery); });
    };
    search.oninput = () => { registerQuery = search.value; narrow(); };
    narrow();
    const actions = node('div', null, 'friend-top-actions');
    const go = button(actions, tr('등록'), async () => {
      if (registering.length !== rules.teamSize) throw Error(tr('선택한 출전 수에 맞춰 포켓몬을 골라주세요.'));
      if (rules.stake > app.session.money) throw Error(tr('판돈을 낼 소지금이 부족합니다.'));
      state = await cmd({ type: 'registerTeam', team: registering });
      app.audio.blip('confirm');
      drawRoom();
    }, 'primary');
    go.disabled = registering.length !== rules.teamSize;
    backToRoomButton(actions);
    top.append(actions);
  }
  /** Both teams side by side; each picks who fights, in order, against the clock. */
  function drawPreview(top) {
    const me = state.side, rules = state.rules;
    const teams = state.preview.map(team => team.map(p => underRules(p, rules)));
    top.append(node('h4', tr('팀 미리보기'), 'friend-section-title'));
    top.append(node('p', '', 'friend-prep-clock'));
    top.append(node('strong', tr('친구의 팀'), 'friend-team-title'));
    const theirs = node('div', null, 'friend-preview-team');
    for (const p of teams[1 - me]) {
      const card = node('div', null, 'friend-preview-card');
      const path = artPath(p);
      if (path) { const img = node('img'); img.src = url('assets', path); img.alt = ''; card.append(img); }
      card.append(node('span', localized(speciesOf(p.speciesId)?.name, '#' + p.speciesId)),
        node('small', t('slot.level', { level: levelOf(p) })));
      const types = node('div', null, 'pokemon-types');
      for (const type of standingTypes(p)) types.append(typeChip(type, true));
      card.append(types);
      theirs.append(card);
    }
    top.append(theirs);
    top.append(node('strong', tr('내 팀'), 'friend-team-title'));
    if (state.entered[me]) {
      top.append(node('p', tr('친구의 선택을 기다립니다.'), 'friend-room-hint'));
      refreshPrepClock();
      return;
    }
    top.append(node('p', fill('싸울 포켓몬 {count}마리를 순서대로 고르세요. 첫 번째가 선두입니다.', { count: rules.entrySize }), 'friend-room-hint'));
    entryPick = entryPick.filter(index => index < teams[me].length).slice(0, rules.entrySize);
    pokemonGrid(top, teams[me], (p, index) => entryPick.includes(index), (p, index) => {
      if (entryPick.includes(index)) entryPick = entryPick.filter(x => x !== index);
      else if (entryPick.length < rules.entrySize) entryPick.push(index);
      else { message(tr('선택 한도입니다. 선택한 포켓몬을 다시 눌러 해제하세요.')); return; }
      app.audio.blip('select');
      drawTop();
    }, (p, index) => {
      const order = entryPick.indexOf(index);
      return (order >= 0 ? '#' + (order + 1) + ' · ' : '') + t('slot.level', { level: levelOf(p) });
    });
    const actions = node('div', null, 'friend-top-actions');
    const go = button(actions, tr('엔트리 확정'), async () => {
      if (entryPick.length !== rules.entrySize) throw Error(tr('엔트리 오류'));
      state = await cmd({ type: 'chooseEntry', order: entryPick });
      app.audio.blip('confirm');
      drawRoom();
    }, 'primary');
    go.disabled = entryPick.length !== rules.entrySize;
    top.append(actions);
    refreshPrepClock();
  }
  function refreshPrepClock() {
    const clock = panel?.querySelector('.friend-prep-clock');
    if (!clock || !Number.isFinite(state?.prepRemainingMs)) { prepClock = null; return; }
    const ends = performance.now() + state.prepRemainingMs;
    // Keep the earlier reading unless the room's is a good deal off from it.
    if (!prepClock || Math.abs(prepClock - ends) > 1500) prepClock = ends;
    const seconds = Math.max(0, Math.ceil((prepClock - performance.now()) / 1000));
    clock.textContent = fill('남은 시간 {seconds}초 · 시간이 지나면 등록한 순서대로 나갑니다.', { seconds });
  }
  function playFriendlyBattle() {
    if (playing || !state?.battle?.teams || doneBattleId === state.battle.id) return;
    if (bag || app.scene !== field) return;
    const rules = state.battle.rules ?? state.rules;
    const side = state.side;
    let teams;
    try { teams = state.battle.teams.map(team => team.map(p => underRules(p, rules))); }
    catch { teams = null; }
    if (!teams) teams = [[null], [null]];
    if (!teams.flat().every(p => p && speciesOf(p.speciesId) && p.ivs && Number.isFinite(p.experience))) {
      battleResult = tr('친구의 포켓몬 정보를 읽을 수 없습니다.');
      if (room) appendChat(chatLine('system result', null, battleResult));
      doneBattleId = state.battle.id;
      void cmd({ type: 'battleDone', id: state.battle.id }).catch(() => {});
      drawRoom();
      return;
    }
    const area = app.session.area;
    const battleId = state.battle.id;
    const stake = rules.stake ?? 0;
    const abort = new AbortController();
    battleAbort = abort;
    async function chooseTurn(turn, roster, out) {
      if (abort.signal.aborted) return [-1, -1];
      const controls = node('section', null, 'friend-panel friend-turn');
      // The four moves on top; under them a menu of four — switch, the moves'
      // descriptions, the status check, retreat — and in its place, once one
      // is picked, what that one shows.
      const body = node('div', null, 'friend-body');
      const lower = node('div', null, 'friend-turn-lower');
      lower.setAttribute('aria-live', 'polite');
      // The turn and its clock share the heading, to leave the room below for the choices.
      const countdown = node('span', '', 'friend-countdown');
      const heading = node('h3', null, 'friend-turn-head');
      heading.append(node('span', t('friends.turn', { number: turn + 1 })), countdown);
      controls.append(heading, body, lower);
      stage.append(controls);
      let submitted = false, response = null, failure = null;
      let deadline = null;
      /** When the line to the room dropped during this turn, or null. */
      let lostAt = null;
      const send = async (index) => {
        if (submitted || abort.signal.aborted) return;
        if (deadline !== null && performance.now() >= deadline) return;
        submitted = true;
        body.replaceChildren(node('p', tr('친구의 행동을 기다립니다.')));
        lower.remove();
        countdown.textContent = '';
        const until = performance.now() + LINK_GRACE_MS;
        for (;;) {
          try { response = await cmd({ type: 'turnChoice', id: battleId, turn, index }); break; }
          catch (e) {
            // The first try may have arrived even though its answer did not.
            if (e.message === tr('이미 행동을 선택했습니다.')) break;
            if (!linkLost(e) || performance.now() > until || abort.signal.aborted) { failure = e; break; }
            await new Promise(resolve => setTimeout(resolve, 500));
          }
        }
      };
      const status = out?.status ?? null;
      const living = roster.map((p, index) => ({ p, index })).filter(x => x.p.hp > 0 && x.p !== out?.pokemon);
      let lastMove = 0, statusSide = 'mine', showing = null;
      /** A picked part of the menu: its title, a way back, and what it shows. */
      const section = (titleText, content, back = true) => {
        const head = node('div', null, 'friend-lower-head');
        head.append(node('strong', titleText));
        if (back) {
          // A plain button: the room's busy guard must not swallow it while a poll runs.
          const b = node('button', tr('돌아가기'), 'btn small friend-btn friend-lower-back');
          b.type = 'button';
          b.onclick = () => { app.audio.blip('cancel'); showMenu(); };
          head.append(b);
        }
        lower.replaceChildren(head, content);
      };
      const showMenu = () => {
        showing = null;
        const menu = node('div', null, 'friend-turn-menu');
        const entries = [
          ['switch', tr('교체'), showSwitch, !living.length],
          ['moves', tr('기술 확인'), () => showMoves(lastMove), !out?.moves?.length],
          ['status', tr('상태 확인'), showStatus, !status],
          ['retreat', tr('후퇴'), askRetreat, false],
        ];
        for (const [key, text, open, off] of entries) {
          const b = node('button', text, 'btn friend-menu-button friend-menu-' + key);
          b.type = 'button';
          b.disabled = off;
          b.onclick = () => { app.audio.blip('select'); open(); };
          menu.append(b);
        }
        lower.replaceChildren(menu);
      };
      const showSwitch = () => {
        showing = 'switch';
        const holder = node('div', null, 'friend-lower-body');
        pokemonGrid(holder, living.map(x => x.p), () => false,
          (p, i) => send(living[i].index), p => t('pokemon.hp') + ' ' + Math.max(0, Math.round(p.hp)) + '/' + maxHp(p));
        section(tr('교체'), holder);
      };
      // The moves' descriptions: a tab for each, and pointing at a move above
      // turns to it as well.
      const showMoves = (slot) => {
        const slotOf = out?.moves?.[slot];
        if (!slotOf) return;
        showing = 'moves';
        lastMove = slot;
        const holder = node('div', null, 'friend-lower-body');
        const tabs = node('div', null, 'friend-move-tabs');
        for (const [index, { move }] of out.moves.entries()) {
          const tab = node('button', localized(moveOf(move)?.name, move), 'btn small friend-move-tab');
          tab.type = 'button';
          tab.setAttribute('aria-pressed', String(index === slot));
          tab.onclick = () => { if (index !== slot) { app.audio.blip('select'); showMoves(index); } };
          tabs.append(tab);
        }
        holder.append(tabs, moveCard(slotOf.move, { slot: slotOf }));
        section(tr('기술 확인'), holder);
      };
      const showStatus = () => {
        showing = 'status';
        const holder = node('div', null, 'friend-lower-body');
        holder.append(statusView(status, statusSide, (side) => { statusSide = side; showStatus(); }));
        section(tr('상태 확인'), holder);
      };
      // Retreating is asked about here, not in a window of the system's.
      function askRetreat() {
        showing = 'retreat';
        const ask = node('div', null, 'friend-ask');
        ask.setAttribute('role', 'alertdialog');
        ask.append(node('p', tr('후퇴하면 이번 대전에서 패배합니다. 후퇴할까요?')));
        const row = node('div', null, 'friend-ask-actions');
        const yes = node('button', t('common.yes'), 'btn small friend-btn primary');
        yes.type = 'button';
        yes.onclick = () => { app.audio.blip('confirm'); void send(-2); };
        const no = node('button', t('common.no'), 'btn small friend-btn');
        no.type = 'button';
        no.onclick = () => { app.audio.blip('cancel'); showMenu(); };
        row.append(yes, no);
        ask.append(row);
        section(tr('후퇴'), ask, false);
        no.focus({ preventScroll: true });
      }
      // The four moves of the one out, as the battle menu lays them out.
      const moves = node('div', null, 'friend-moves');
      for (const [slot, { move, pp, ppUp }] of (out?.moves ?? []).entries()) {
        const data = moveOf(move);
        const b = node('button', null, 'btn friend-move');
        b.type = 'button';
        b.append(node('span', localized(data?.name, move), 'friend-move-name'));
        const meta = node('span', null, 'friend-move-meta');
        if (data?.type) meta.append(typeChip(data.type, true));
        meta.append(node('span', 'PP ' + pp + '/' + maxPp({ move, pp, ppUp })));
        b.append(meta);
        b.disabled = pp <= 0 && !out.locked;
        b.onclick = () => send(FRIENDLY_MOVE + slot);
        // With the descriptions open, pointing at a move turns to it.
        b.onpointerenter = () => { if (showing === 'moves' && slot !== lastMove) showMoves(slot); };
        moves.append(b);
      }
      if (rules.moveChoice === 'auto') {
        const attack = node('button', tr('자동 공격'), 'btn friend-action friend-auto-attack');
        attack.type = 'button';
        attack.onclick = () => send(-1);
        body.append(attack);
      } else body.append(moves);
      showMenu();
      const updateCountdown = () => {
        if (submitted || lostAt !== null) return;
        // Until both windows are showing this turn the clock has not started.
        countdown.textContent = deadline === null
          ? tr('친구 화면을 기다리는 중…')
          : t('friends.countdown', { seconds: Math.max(0, Math.ceil((deadline - performance.now()) / 1000)) });
      };
      updateCountdown();
      const ticker = setInterval(updateCountdown, 100);
      const cleanup = () => { clearInterval(ticker); controls.remove(); };
      abort.signal.addEventListener('abort', cleanup, { once: true });
      try {
        while (!abort.signal.aborted) {
          if (failure) throw failure;
          if (response?.choices) return response.choices;
          let check;
          try {
            check = await cmd({ type: 'turnChoice', id: battleId, turn });
            if (lostAt !== null && submitted) countdown.textContent = '';
            lostAt = null;
          }
          catch (e) {
            lostAt ??= performance.now();
            if (!linkLost(e) || performance.now() - lostAt > LINK_GRACE_MS) throw e;
            countdown.textContent = tr('연결이 잠시 끊겼습니다. 다시 연결하는 중입니다.');
            await new Promise(resolve => setTimeout(resolve, 500));
            continue;
          }
          if (check.choices) return check.choices;
          if (Number.isFinite(check.remainingMs)) {
            deadline = performance.now() + check.remainingMs;
            updateCountdown();
          }
          await new Promise(resolve => setTimeout(resolve, 200));
        }
        return [-1, -1];
      } finally { abort.signal.removeEventListener('abort', cleanup); cleanup(); }
    }
    const battleView = battleScene({
      session: {
        active: teams[side][0], rng: new Rng(state.battle.seed), autoBattle: normalizeAutoBattle(),
        area: null, markSeen() {}, firstRun: false, comebackExperience: 1,
      },
      foes: teams[1 - side], friendly: true, friendlySide: side, friendlyTeams: teams,
      weather: null, backdrop: backdropForArea(area),
      chooseFriendlyTurn: chooseTurn,
      onFinish: ({ outcome }) => {
        if (abort.signal.aborted || app.scene !== battleView) return;
        friendlyView = null; battleAbort = null;
        abort.abort();
        app.pop();
        app.audio.playMusic(area?.music ?? null);
        // The outcome is the host's; whose win it is depends on this window's side.
        const winner = outcome === 'won' ? 0 : outcome === 'lost' ? 1 : -1;
        battleResult = tr(winner < 0 ? '대전이 무승부로 끝났습니다.' : winner === side ? '대전에서 승리했습니다.' : '대전에서 패배했습니다.');
        if (stake && winner >= 0) payout = { id: battleId, amount: winner === side ? stake : -stake };
        doneBattleId = battleId;
        registering = []; entryPick = [];
        playing = false;
        if (layer) layer.hidden = false;
        void run(async () => {
          if (payout) await savePayout();
          if (room) appendChat(chatLine('system result', null, battleResult));
          state = await cmd({ type: 'battleDone', id: battleId });
          drawRoom();
        });
        drawRoom();
      },
    });
    playing = true;
    friendlyView = battleView;
    if (layer) layer.hidden = true;
    app.push(battleView);
  }
  async function savePayout() {
    const session = app.session;
    const { id, amount } = payout;
    if (!session.friendReceipts.includes(id)) {
      session.money += amount;
      session.friendReceipts.push(id);
      try { await session.save(); }
      catch (error) {
        session.money -= amount;
        session.friendReceipts.pop();
        throw error;
      }
    }
    payout = null;
    battleResult += ` (${amount > 0 ? '+' : '−'}${money(amount)})`;
  }
  async function applyTrade() {
    const r = state.result, s = app.session, me = state.side;
    const incoming = r.received[me], outgoing = state.offers[me];
    if (!s.friendReceipts.includes(r.id)) {
      validateExchange(outgoing, incoming);
      const bagCopy = { ...s.bag };
      const box = s.box.slice();
      const marks = incoming.pokemon.map(p => [p.speciesId, s.seen.has(p.speciesId), s.caught.has(p.speciesId)]);
      for (const { slug, count } of outgoing.items) s.removeItem(slug, count);
      for (const { slug, count } of incoming.items) s.addItem(slug, count);
      for (const p of offered) s.box[s.box.indexOf(p)] = null;
      for (const p of incoming.pokemon) {
        const empty = s.box.findIndex(entry => !entry);
        if (empty < 0) s.box.push(p);
        else s.box[empty] = p;
        s.seen.add(p.speciesId); s.caught.add(p.speciesId);
      }
      s.friendReceipts.push(r.id);
      try {
        await s.save();
      } catch (error) {
        s.bag = bagCopy;
        s.box = box;
        s.friendReceipts.pop();
        for (const [species, seen, caught] of marks) {
          if (!seen) s.seen.delete(species);
          if (!caught) s.caught.delete(species);
        }
        throw error;
      }
    }
    if (state.connected || state.left) state = await cmd({ type: 'ack', id: r.id });
    drawRoom();
  }

  // -------------------------------------------------------------------------
  // Keeping up with the room
  // -------------------------------------------------------------------------
  function pollStart() {
    clearInterval(timer);
    let failures = 0, inFlight = false, lostSince = null;
    const interval = setInterval(async () => {
      if (inFlight || busy) return;
      const version = actionVersion;
      inFlight = true;
      let next;
      try {
        next = await cmd({ type: 'state' });
        if (failures >= 3) message('');
        failures = 0; lostSince = null;
      } catch (error) {
        if (timer !== interval || version !== actionVersion || busy) return;
        lostSince ??= Date.now();
        if (!state?.connected || state.side !== 1 || (state.result && !state.result.done[state.side])) {
          if (++failures >= 3) message(error.message ?? String(error));
          return;
        }
        // Over the internet a line can drop for a moment; the room stays
        // open while it comes back, and only a long silence ends it.
        if (++failures >= 3) message(error.message ?? String(error));
        if (Date.now() - lostSince < LINK_GRACE_MS) return;
        next = { ...state, connected: false, left: true };
      } finally { inFlight = false; }
      if (timer !== interval || version !== actionVersion || busy) return;
      await run(async () => {
        if (next.activity === 'trade' && next.result && !next.result.done[next.side]) {
          closeBag();
          if (Date.now() - tradeAttemptAt >= 2000) {
            tradeAttemptAt = Date.now();
            state = next;
            await applyTrade();
            next = state;
          }
        }
        if (next.left) {
          if (next.result && !next.result.done[next.side]) return;
          state = next;
          if (payout) await savePayout();
          await cmd({ type: 'stop' });
          close();
          app.toast(tr('친구가 방에서 나갔습니다.'));
          return;
        }
        const previous = state;
        state = next;
        // Leaving an activity, for either of you, clears what it was holding.
        if (previous?.activity !== next.activity) {
          if (previous?.activity === 'trade') { offered = []; resetTradeDraft(); closeBag(); }
          if (previous?.activity === 'battle') { registering = []; entryPick = []; ruleDraftRevision = -1; openPicker = null; registerQuery = ''; }
        }
        if (next.activity === 'trade' && next.rejected && (!previous?.rejected || next.revision !== previous.revision)) {
          app.audio.blip('cancel');
          offered = [];
        }
        if (next.activity === 'trade' && bag && (next.deadline || next.result || next.confirmed?.[next.side])) closeBag();
        if (next.activity !== 'battle' && !playing) doneBattleId = null;
        syncScreens();
        drawInfo();
        drawChat();
        const key = keyOf(next);
        // A number or message being typed in the top half is left alone until
        // the room moves on to something else.
        const typing = document.activeElement?.matches?.('input, select') && room?.top.contains(document.activeElement);
        if (key !== topKey && !(typing && previous?.activity === next.activity && !next.result && !next.deadline && !next.battle)) {
          topKey = key;
          drawTop();
        } else if (next.battle?.teams && !playing && doneBattleId !== next.battle.id) {
          playFriendlyBattle();
        }
        refreshCountdown();
        refreshPrepClock();
      });
    }, 500);
    timer = interval;
  }
  window.addEventListener('pdc-friends', () => run(async () => {
    if (away) { await returnToRoom(); return; }
    if (panel || !app.scene?.friendField || !app.session) return;
    await app.session.save();
    if (!app.scene?.friendField) return;
    field = app.scene;
    field.setFriendMenu(true);
    layer = node('div', null, 'friend-layer'); stage.append(layer);
    panel = node('section', null, 'friend-panel'); layer.append(panel); home();
  }));
}
