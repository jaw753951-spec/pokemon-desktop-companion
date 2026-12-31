import { readFileSync, writeFileSync } from 'node:fs';
import texts from './itemtexts.mjs';
const [dir, backup] = process.argv.slice(2);
const raw = readFileSync(backup + '/item-texts.json', 'utf8');
const file = JSON.parse(raw);
let n = 0;
for (const [slug, [ja, es]] of Object.entries(texts)) {
  const entry = file.items[slug];
  if (!entry?.text) { console.log('no entry', slug); continue; }
  entry.text.ja = ja; entry.text.es = es; n++;
}
// roseli-berry and hm08: names the generated data lacked in these languages too.
file.items['roseli-berry'].name = { ...file.items['roseli-berry'].name, ja: 'ロゼルのみ', es: 'Baya Hibis' };
file.items['hm08'].name = { ...file.items['hm08'].name, ja: 'ひでんマシン08', es: 'MO08' };
const out = JSON.stringify(file, null, 2) + (raw.endsWith('\n') ? '\n' : '');
writeFileSync(dir + '/item-texts.json', out);
console.log('texts', n, 'same layout as before:', JSON.stringify(JSON.parse(raw), null, 2) + (raw.endsWith('\n') ? '\n' : '') === raw.replace(/\r\n/g, '\n'));
