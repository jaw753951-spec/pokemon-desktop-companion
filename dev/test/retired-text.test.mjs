/**
 * The line a game prints for a move it no longer lets anything use.
 *
 * Sword and Shield (and Scarlet and Violet after them) give every move they
 * dropped the same text, in every language. It is the newest text those moves
 * have, so unless it is recognised it replaces the move's real description.
 * The lines below are the games' own, as PokeAPI carries them.
 */
import test from 'node:test';
import assert from 'node:assert/strict';

import { isRetiredPlaceholder, latestFlavorText } from '../../dev/tools/lib/poke.mjs';

const RETIRED = {
  en: 'This move can’t be used.\nIt’s recommended that this move is forgotten.\nOnce forgotten, this move can’t be remembered.',
  ko: '사용할 수 없는 기술입니다.\n다시 배우게 할 수 없지만\n기술을 잊게 하는 것을 권장합니다.',
  ja: 'この技は　使えません\n思い出すことが　できなくなりますが\n技を　忘れることを　おすすめします',
  'ja-hrkt': 'このわざは　つかえません\nおもいだすことが　できなくなりますが\nわざを　わすれることを　おすすめします',
  'zh-hans': '无法使用这个招式。\n虽然忘记之后就再也想不起来了，\n但还是建议忘记这个招式。',
  'zh-hant': '無法使用此招式。\n雖然忘記後將無法再想起來，\n但還是建議忘記此招式。',
  fr: 'Cette capacité ne peut pas être utilisée.\nIl est recommandé de l’oublier, même s’il sera\nimpossible de la réapprendre.',
  de: 'Diese Attacke kann nicht eingesetzt werden. Du solltest\ndein Pokémon sie vergessen lassen.',
  es: 'Este movimiento no se puede usar, por lo que sería\nmejor olvidarlo, aunque eso implique que no se pueda recordar.',
  it: 'Questa mossa non può essere usata.\nÈ consigliabile farla dimenticare al Pokémon.',
};

test('the retired-move line is recognised in every language the games print it in', () => {
  for (const [language, line] of Object.entries(RETIRED)) {
    assert.ok(isRetiredPlaceholder(line), language);
  }
});

test('a real description that mentions using a move is not taken for it', () => {
  for (const line of [
    'この技を　使うと　次のターンは　動けなくなる。',
    'The user can’t use the same move twice in a row.',
    '같은 기술을 연속으로 사용할 수 없다.',
  ]) {
    assert.equal(isRetiredPlaceholder(line), false, line);
  }
});

test('the newest real text is used instead of the retired line', () => {
  const entries = [
    { language: { name: 'ja' }, version_group: { name: 'sword-shield' }, flavor_text: RETIRED.ja },
    { language: { name: 'ja' }, version_group: { name: 'ultra-sun-ultra-moon' }, flavor_text: '相手を　たたく。' },
  ];
  assert.equal(latestFlavorText(entries, 'ja'), '相手を たたく。');
});
