// node apply-fde.mjs <data dir> <friends.mjs>
import { readFileSync, writeFileSync } from 'node:fs';
const [data, friendsFile] = process.argv.slice(2);
const dir = new URL('./', import.meta.url);
const base = { ...(await import(new URL('fde1.mjs', dir))).default, ...(await import(new URL('fde2.mjs', dir))).default, ...(await import(new URL('fde3.mjs', dir))).default };
const friends = (await import(new URL('fde-friends.mjs', dir))).default;
const A = await import(new URL('fde-authored.mjs', dir));
const CODES = ['fr', 'de', 'it'];
const read = f => JSON.parse(readFileSync(f, 'utf8'));
const write = (f, o) => writeFileSync(f, JSON.stringify(o, null, 2) + '\n');
const holes = s => (String(s).match(/\{[a-z]+\}/gi) ?? []).sort().join(',');
const problems = [];
const I = data + '/authored/i18n/';
const en = read(I + 'en.json');
const src = readFileSync(friendsFile, 'utf8');
const grab = n => { const i = src.indexOf('const ' + n); const a = src.indexOf(n === 'ROOM_STRINGS' ? '[' : '{', i); let d = 0, j = a; for (; j < src.length; j++) { const c = src[j]; if (c === '[' || c === '{') d++; else if (c === ']' || c === '}') { d--; if (!d) break; } } return eval('(' + src.slice(a, j + 1) + ')'); };
const room = grab('ROOM_STRINGS'), keys = grab('friendKeys');
const koOf = {}; for (const [ko, k] of Object.entries(keys)) koOf[k] = ko; room.forEach((r, i) => koOf['friends.text.' + (90 + i)] = r[0]);
for (const [ci, code] of CODES.entries()) {
  const sheet = read(I + code + '.json');
  let added = 0;
  for (const key of Object.keys(en)) {
    if (key.startsWith('_') || key in sheet) continue;
    const t = base[key];
    if (!t) { problems.push(code + ' missing ' + key); continue; }
    if (holes(t[ci]) !== holes(en[key])) problems.push(code + ' holes ' + key + ': ' + t[ci]);
    sheet[key] = t[ci]; added++;
  }
  for (const [n, t] of Object.entries(friends)) {
    const key = 'friends.text.' + n;
    if (+n < 90 && key in sheet) continue;
    if (!koOf[key]) { problems.push('no source ' + key); continue; }
    if (holes(t[ci]) !== holes(koOf[key])) problems.push(code + ' holes ' + key);
    sheet[key] = t[ci]; added++;
  }
  for (const k of Object.keys(koOf)) if (!(k in sheet)) problems.push(code + ' friends missing ' + k);
  write(I + code + '.json', sheet);
  console.log(code, 'added', added, 'total', Object.keys(sheet).length);
}
// Authored people, leagues, classes and item texts.
const P = Object.fromEntries(CODES.map(c => [c, read(new URL('../prl/' + c + '-trainer-names.json', dir))]));
const PC = Object.fromEntries(CODES.map(c => [c, read(new URL('../prl/' + c + '-trainer-classes.json', dir))]));
const enNames = read(new URL('../prl/en-trainer-names.json', dir));
const person = name => { if (A.PEOPLE[name]) return A.PEOPLE[name]; const k = Object.keys(enNames).find(k => enNames[k] === name); return k ? CODES.map(c => P[c][k]) : null; };
const set = (bundle, vals, what) => { if (!vals) { problems.push('no names for ' + what); return; } CODES.forEach((c, i) => bundle[c] = vals[i]); };
const leaders = read(data + '/authored/leaders.json');
for (const l of leaders.leaders) set(l.name, person(l.name.en), l.name.en);
write(data + '/authored/leaders.json', leaders);
const leagues = read(data + '/authored/leagues.json');
for (const lg of leagues.leagues) {
  set(lg.name, A.LEAGUES[lg.name.en], lg.name.en);
  for (const p of [...(lg.eliteFour ?? []), ...(lg.alternates ?? []), ...(lg.champion ? [lg.champion] : [])]) set(p.name, person(p.name.en), p.name.en);
}
write(data + '/authored/leagues.json', leagues);
const classes = read(data + '/authored/trainer-classes.json');
for (const c of classes.classes) {
  const m = A.CLASSES[c.name.en];
  set(c.name, Array.isArray(m) ? m : m ? CODES.map(code => PC[code][m]) : null, c.name.en);
}
write(data + '/authored/trainer-classes.json', classes);
const texts = read(data + '/authored/item-texts.json');
for (const [slug, t] of Object.entries(A.ITEMS)) { const it = texts.items[slug]; if (!it?.text) { problems.push('no item ' + slug); continue; } set(it.text, t, slug); }
set(texts.items['roseli-berry'].name, ['Baie Selro', 'Hibisbeere', 'Baccarcadè'], 'roseli name');
write(data + '/authored/item-texts.json', texts);
console.log(problems.length ? problems.join('\n') : 'no problems');
