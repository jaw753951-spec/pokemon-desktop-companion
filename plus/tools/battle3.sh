# Starts a 3-vs-3 manual battle in the two hidden windows and waits for turn 1.
node d.mjs 9301 eval "document.querySelectorAll('.friend-activity')[1].click(); await wait(1000); [...document.querySelectorAll('.friend-top-actions button')][0].click(); await wait(900); return 1" >/dev/null; sleep 1
node d.mjs 9302 eval "[...document.querySelectorAll('.friend-top-actions button')][0].click(); await wait(900); return 1" >/dev/null; sleep 1
for p in 9301 9302; do node d.mjs $p eval "for(const i of [0,1,2]){document.querySelectorAll('.friend-pokemon-card')[i].click(); await wait(150);} [...document.querySelectorAll('.friend-top-actions button')][0].click(); await wait(800); return 1" >/dev/null; done; sleep 1.5
for p in 9301 9302; do node d.mjs $p eval "for(const i of [0,1,2]){document.querySelectorAll('.friend-pokemon-card')[i].click(); await wait(150);} [...document.querySelectorAll('.friend-top-actions button')][0].click(); await wait(700); return 1" >/dev/null; done
