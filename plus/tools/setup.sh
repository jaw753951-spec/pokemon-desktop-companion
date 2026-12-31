for pair in "9301 파이리 6 25,133,448,130" "9302 꼬부기 9 143,94,149,38"; do set -- $pair; node d.mjs $1 eval "clickText('button',['새 게임','はじめから','Nueva partida','Nouvelle partie','Neues Spiel','Nuova partita']); await wait(600); clickText('button',['1.']); await wait(800); clickImageAlt(['$2','ヒトカゲ','Charmander','ゼニガメ','Squirtle','Salamèche','Glumanda','Carapuce','Schiggy']); await wait(800); clickText('button',['예','はい','Sí','Oui','Ja','Sì']); await wait(2500);
const { createPokemon, fullyHeal } = await import('./engine/pokemon.mjs');
const s = app().session;
const lead = createPokemon(s.rng, $3, 42); s.active = lead; fullyHeal(lead);
for (const id of [$4]) { const p = createPokemon(s.rng, id, 38 + Math.floor(Math.random()*6)); fullyHeal(p); s.storeInBox(p); s.caught.add(id); s.seen.add(id); }
s.caught.add(lead.speciesId); seedBag(); s.addItem('rare-candy', 3); s.addItem('ultra-ball', 5); s.money = 52000; s.eventTimer = 1e9;
closeAll(); await wait(500); return [s.active.speciesId, s.box.filter(Boolean).length]"; done
