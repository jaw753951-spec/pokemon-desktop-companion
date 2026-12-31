// node apply.mjs <i18n dir> <friends.mjs>
import { readFileSync, writeFileSync } from 'node:fs';
const [dir, friendsFile] = process.argv.slice(2);
const parts = [...Object.entries((await import('./ui1.mjs')).default),
  ...Object.entries((await import('./ui2.mjs')).default), ...Object.entries((await import('./ui3.mjs')).default)];
const ui = new Map(parts);
const byKo = JSON.parse(readFileSync(new URL('./friends-ko.json', import.meta.url), 'utf8'));
const en = JSON.parse(readFileSync(dir + '/en.json', 'utf8'));
const src = readFileSync(friendsFile, 'utf8');
const grab = n => { const i = src.indexOf('const ' + n + ' = ['); const j = src.indexOf('\n];', i); return eval(src.slice(i + ('const ' + n + ' = ').length, j + 3)); };
const room = grab('ROOM_STRINGS');
const friends = room.map(([ko]) => { if (!byKo[ko]) throw Error('no ja/es for ' + ko); return byKo[ko]; });
const holes = s => (s.match(/\{[a-z]+\}/gi) ?? []).sort().join(',');
const problems = [];
for (const [index, code] of ['ja', 'es'].entries()) {
  const file = dir + '/' + code + '.json';
  const sheet = JSON.parse(readFileSync(file, 'utf8'));
  let added = 0;
  for (const key of Object.keys(en)) {
    if (key.startsWith('_') || key in sheet) continue;
    const pair = ui.get(key);
    if (!pair) { problems.push(code + ' missing ' + key); continue; }
    if (holes(pair[index]) !== holes(en[key])) problems.push(code + ' placeholders ' + key + ': ' + pair[index]);
    sheet[key] = pair[index]; added++;
  }
  for (const k of Object.keys(sheet)) if (/^friends\.text\.(\d+)$/.test(k) && +k.split('.')[2] >= 90) delete sheet[k];
  friends.forEach((pair, i) => {
    if (holes(pair[index]) !== holes(room[i][0])) problems.push(code + ' placeholders ' + room[i][0]);
    sheet['friends.text.' + (90 + i)] = pair[index];
  });
  writeFileSync(file, JSON.stringify(sheet, null, 2) + '\n');
  console.log(code, 'added', added, 'friends', friends.length, 'total', Object.keys(sheet).length);
}
console.log(problems.join('\n'));
