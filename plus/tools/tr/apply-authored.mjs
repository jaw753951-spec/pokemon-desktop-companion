import { readFileSync, writeFileSync } from 'node:fs';
import { PEOPLE, CLASSES } from './authored.mjs';
const [dir, backup] = process.argv.slice(2);
const q = s => JSON.stringify(s);
const missing = [];
// leaders.json and trainer-classes.json: one-line name objects, kept as written.
for (const [file, lookup] of [['leaders.json', (en) => PEOPLE[en]], ['trainer-classes.json', null]]) {
  let text = readFileSync(backup + '/' + file, 'utf8');
  const classes = file === 'trainer-classes.json' ? JSON.parse(text).classes : null;
  const byEn = classes ? Object.fromEntries(classes.map(c => [c.name.en, CLASSES[c.id]])) : null;
  let n = 0;
  text = text.replace(/"name": \{ "ko": ("(?:[^"\\]|\\.)*"), "en": ("(?:[^"\\]|\\.)*") \}/g, (all, ko, en) => {
    const name = JSON.parse(en);
    const pair = lookup ? lookup(name) : byEn[name];
    if (!pair) { missing.push(file + ': ' + name); return all; }
    n++;
    return `"name": { "ko": ${ko}, "en": ${en}, "ja": ${q(pair[0])}, "es": ${q(pair[1])} }`;
  });
  JSON.parse(text);
  writeFileSync(dir + '/' + file, text);
  console.log(file, n);
}
// leagues.json: ordinary indented JSON.
const raw = readFileSync(backup + '/leagues.json', 'utf8');
const leagues = JSON.parse(raw);
let n = 0;
(function walk(o) {
  if (!o || typeof o !== 'object') return;
  if (typeof o.ko === 'string' && typeof o.en === 'string') {
    const pair = PEOPLE[o.en];
    if (pair) { o.ja = pair[0]; o.es = pair[1]; n++; } else missing.push('leagues: ' + o.en);
    return;
  }
  for (const v of Object.values(o)) walk(v);
})(leagues);
writeFileSync(dir + '/leagues.json', JSON.stringify(leagues, null, 2) + (raw.endsWith('\n') ? '\n' : ''));
console.log('leagues.json', n);
console.log('missing:', missing.join(' | '));
