# Trade one item, then two battles back to back; prints errors at the end.
cd "$(dirname "$0")"
node d.mjs 9301 eval "document.querySelectorAll('.friend-activity')[0].click(); await wait(900); document.querySelector('.trade-add').click(); await wait(700); for (const t of document.querySelectorAll('.pocket-tabs button')){ t.click(); await wait(250); const row=[...document.querySelectorAll('.item-row')].find(r=>/×[3-9]/.test(r.textContent)); if(row){ row.click(); break; } } await wait(300); document.querySelectorAll('.shop-count-row button')[1].click(); await wait(100); [...document.querySelectorAll('.shop-footer button')].at(-1).click(); await wait(900); return 1" >/dev/null
sleep 1; bash pair.sh "$1-trade" >/dev/null
for p in 9301 9302; do node d.mjs $p eval "document.querySelector('.trade-confirm').click(); await wait(300); return 1" >/dev/null; done
sleep 10
battle() {
  node d.mjs 9301 eval "for(let i=0;i<20 && !document.querySelector('.friend-activity');i++) await wait(300); document.querySelectorAll('.friend-activity')[1].click(); await wait(1000); const f=(i)=>document.querySelectorAll('.friend-rule-row')[i]; f(1).querySelectorAll('button')[0].click(); await wait(150); f(5).querySelectorAll('button')[0].click(); await wait(150); [...document.querySelectorAll('.friend-top-actions button')][0].click(); await wait(800); return 1" >/dev/null
  sleep 1
  node d.mjs 9302 eval "[...document.querySelectorAll('.friend-top-actions button')][0].click(); await wait(900); return 1" >/dev/null
  for p in 9301 9302; do node d.mjs $p eval "for (let i=0;i<2;i++){ document.querySelectorAll('.friend-pokemon-card')[i].click(); await wait(150);} [...document.querySelectorAll('.friend-top-actions button')][0].click(); await wait(800); return 1" >/dev/null; done
  sleep 1
  for p in 9301 9302; do node d.mjs $p eval "for (let i=0;i<2;i++){ document.querySelectorAll('.friend-pokemon-card')[i].click(); await wait(150);} [...document.querySelectorAll('.friend-top-actions button')][0].click(); await wait(800); return 1" >/dev/null; done
  # play turns by picking the first move until one side retreats on turn 3
  for t in 1 2 3; do
    W="for(let i=0;i<160;i++){ if(document.querySelector('.friend-move') && !/기다리는/.test(document.querySelector('.friend-countdown')?.textContent)) break; await wait(150);} window.confirm=()=>true;"
    if [ $t = 3 ]; then node d.mjs 9302 eval "$W const r=[...document.querySelectorAll('.friend-turn button')].at(-1); r?.click(); return r?.textContent"; else
    node d.mjs 9301 eval "$W document.querySelectorAll('.friend-move')[0]?.click(); return document.querySelector('.friend-turn h3')?.textContent" & node d.mjs 9302 eval "$W document.querySelectorAll('.friend-move')[0]?.click(); return 1" >/dev/null; wait; fi
  done
  sleep 12
}
battle; battle
for p in 9301 9302; do node d.mjs $p eval "return [app().session.money, [...document.querySelectorAll('.friend-chat-line')].map(l=>l.textContent).slice(-4)]"; node d.mjs $p errors; done
