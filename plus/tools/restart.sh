S="C:/Users/FORYOUCOM/AppData/Local/Temp/claude/s/819855543714/scratchpad"; A="D:/Downloads/pokemon-desktop-companion-1.0.5-plus-src"; E="C:/pokemon-destop-companion/node_modules/electron/dist/electron.exe"
node d.mjs 9301 quit >/dev/null 2>&1; node d.mjs 9302 quit >/dev/null 2>&1; sleep 2
rm -rf "$S/ud2"; mkdir -p "$S/ud2/host" "$S/ud2/guest/test-profile-2"; echo "{\"language\":\"${HOSTLANG:-ko}\"}" > "$S/ud2/host/settings.json"; echo "{\"language\":\"${GUESTLANG:-ko}\"}" > "$S/ud2/guest/test-profile-2/settings.json"
("$E" agent.mjs --app "$A" --user "$S/ud2/host" --port 9301 --x 0 --y 0 > "$S/host2.log" 2>&1 &)
("$E" agent.mjs --app "$A" --user "$S/ud2/guest" --port 9302 --x 960 --y 0 --pdc-profile=2 > "$S/guest2.log" 2>&1 &)
sleep 11
bash setup.sh
node d.mjs 9301 eval "window.dispatchEvent(new Event('pdc-friends')); await wait(700); document.querySelectorAll('.friend-body button')[0].click(); await wait(1200); return document.querySelector('.friend-code')?.textContent" > code.json
CODE=$(node -e 'console.log(JSON.parse(require("fs").readFileSync("code.json","utf8")).out)')
node d.mjs 9302 eval "window.dispatchEvent(new Event('pdc-friends')); await wait(700); typeInto('.friend-panel input','$CODE'); document.querySelectorAll('.friend-body button')[1].click(); await wait(1800); return document.querySelector('.friend-status')?.textContent"
