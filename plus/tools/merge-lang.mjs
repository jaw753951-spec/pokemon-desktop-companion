// node merge-lang.mjs <fresh generated dir> <target generated dir> <backup dir>
// Copies the ja/es side of every name/text bundle from a fresh pipeline build
// into the shipped data, only where the English side matches.
import { readFileSync, writeFileSync, readdirSync, mkdirSync, existsSync, copyFileSync } from 'node:fs';
import { join } from 'node:path';
import * as fs2 from 'node:fs';

const [fresh, target, backup] = process.argv.slice(2);
const ADD = ['ja', 'es'];
const isBundle = o => o && typeof o === 'object' && !Array.isArray(o) && typeof o.en === 'string' && typeof o.ko === 'string';
const norm = t => t.replace(/[\u2018\u2019\u02bc]/g, "'").replace(/[\u201c\u201d]/g, '"').replace(/\u2014|\u2013/g, '-').replace(/\s+/g, ' ').replace(/\u00e9/g, 'e').trim().toLowerCase();
const keyOf = o => o && typeof o === 'object' ? (o.id ?? o.slug ?? null) : null;

// Older cartridges spell digits and letters full-width; the rest of the game does not.
const halfWidth = s => s.replace(/[０-９Ａ-Ｚａ-ｚ]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xFEE0));

// Places PokeAPI has no Japanese or Spanish for.
const AREAS = {
  'viridian-forest': ['トキワのもり', 'Bosque Verde'],
  'mt-moon': ['おつきみやま', 'Mt. Moon'],
  'rock-tunnel': ['イワヤマトンネル', 'Túnel Roca'],
  'digletts-cave': ['ディグダのあな', 'Cueva Diglett'],
  'seafoam-islands': ['ふたごじま', 'Islas Espuma'],
  'kanto-victory-road': ['チャンピオンロード', 'Calle Victoria'],
  'cerulean-cave': ['ハナダのどうくつ', 'Cueva Celeste'],
};
for (const n of [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 22, 23, 24, 25])
  AREAS['kanto-route-' + n] = [n + 'ばんどうろ', 'Ruta ' + n];
const ITEMS = {
  'roseli-berry': ['ロゼルのみ', 'Baya Hibis'],
  'hm08': ['ひでんマシン08', 'MO08'],
};

const stats = { copied: 0, mismatched: 0, missing: 0, patched: 0 };
const mismatches = [];
function merge(p, f, path) {
  if (isBundle(p)) {
    if (!isBundle(f)) { stats.missing++; return; }
    if (norm(f.en) !== norm(p.en)) { stats.mismatched++; if (mismatches.length < 1e9) mismatches.push(path + ': ' + p.en + '\n      ' + f.en); return; }
    for (const code of ADD) if (f[code]) { p[code] = halfWidth(f[code]); stats.copied++; }
    return;
  }
  if (Array.isArray(p)) {
    if (!Array.isArray(f)) return;
    const byKey = new Map(f.map(x => [keyOf(x), x]).filter(([k]) => k !== null));
    p.forEach((x, i) => merge(x, keyOf(x) !== null ? byKey.get(keyOf(x)) : f[i], path + '[' + (keyOf(x) ?? i) + ']'));
    return;
  }
  if (p && typeof p === 'object') {
    if (!f || typeof f !== 'object') return;
    for (const key of Object.keys(p)) merge(p[key], f[key], path + '.' + key);
  }
}

mkdirSync(backup, { recursive: true });
for (const file of readdirSync(target).filter(name => name.endsWith('.json'))) {
  if (!existsSync(join(fresh, file))) continue;
  if (!existsSync(join(backup, file))) copyFileSync(join(target, file), join(backup, file));
  const p = JSON.parse(readFileSync(join(backup, file), 'utf8'));
  const f = JSON.parse(readFileSync(join(fresh, file), 'utf8'));
  const before = { ...stats };
  merge(p, f, file);
  if (file === 'areas.json') for (const area of Object.values(p)) {
    const fix = AREAS[area?.id]; if (!fix || !isBundle(area.name)) continue;
    [area.name.ja, area.name.es] = fix; stats.patched++;
  }
  if (file === 'items.json') for (const [slug, item] of Object.entries(p)) {
    const fix = ITEMS[slug]; if (!fix || !isBundle(item.name)) continue;
    [item.name.ja, item.name.es] = fix; stats.patched++;
  }
  const raw = readFileSync(join(backup, file), 'utf8');
  const pretty = raw.includes('\n  ') ? 2 : 0;
  writeFileSync(join(target, file), JSON.stringify(p, null, pretty) + (raw.endsWith('\n') ? '\n' : ''));
  console.log(file.padEnd(16), 'copied', stats.copied - before.copied, 'mismatched', stats.mismatched - before.mismatched, 'missing', stats.missing - before.missing);
}
console.log(stats);
fs2.writeFileSync('mismatches.txt', mismatches.join('\n'));
