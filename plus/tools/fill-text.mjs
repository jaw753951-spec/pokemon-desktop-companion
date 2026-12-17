// node fill-text.mjs <target generated dir>
// For every description that still has no Japanese or Spanish, read the same
// PokeAPI record the pipeline did, find the English entry the shipped text
// came from, and take the Japanese and Spanish of that same game.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fetchJson } from './dev/tools/lib/http.mjs';
import { POKEAPI } from './dev/tools/sources.mjs';
import { latestFlavorText } from './dev/tools/lib/poke.mjs';

const target = process.argv[2];
const CODES = (process.env.ADD || 'ja,es').split(',');
const KINDS = {
  'species.json': { path: 'pokemon-species', key: 'flavor_text' },
  'moves.json': { path: 'move', key: 'flavor_text' },
  'abilities.json': { path: 'ability', key: 'flavor_text' },
  'items.json': { path: 'item', key: 'text' },
};
const norm = t => String(t ?? '').replace(/[\n\f\r­]+/g, ' ').replace(/[‘’ʼ]/g, "'").replace(/[“”]/g, '"')
  .replace(/[—–]/g, '-').replace(/-\s+/g, '-').replace(/\s+/g, ' ').replace(/é/g, 'e').trim().toLowerCase();
const unwrap = t => t.replace(/[\n\f\r­]+/g, ' ').replace(/\s+/g, ' ').trim();
const halfWidth = s => s.replace(/[０-９Ａ-Ｚａ-ｚ]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xFEE0));
const gameOf = e => e.version_group?.name ?? e.version?.name ?? '';

for (const [file, kind] of Object.entries(KINDS)) {
  const data = JSON.parse(readFileSync(join(target, file), 'utf8'));
  const records = Array.isArray(data) ? data : Object.values(data);
  let same = 0, other = 0, none = 0;
  for (const record of records) {
    const text = record?.text;
    if (!text || typeof text.en !== 'string' || CODES.every(c => text[c])) continue;
    const id = record.id;
    if (!Number.isInteger(id)) { none++; continue; }
    const raw = await fetchJson(`${POKEAPI}/${kind.path}/${id}/index.json`, { allowMissing: true }).catch(() => null);
    const entries = raw?.flavor_text_entries ?? [];
    const english = entries.filter(e => e.language.name === 'en' && norm(e[kind.key]) === norm(text.en));
    const games = new Set(english.map(gameOf));
    let filled = false, matched = false;
    for (const code of CODES) {
      if (text[code]) continue;
      const candidates = entries.filter(e => e.language.name === code);
      const exact = candidates.filter(e => games.has(gameOf(e)));
      const pick = exact.at(-1) ?? null;
      if (pick) { text[code] = halfWidth(unwrap(pick[kind.key])); filled = true; matched = true; continue; }
      // The shipped English is from a game this record has no Japanese or
      // Spanish for: the newest official line in that language instead.
      const latest = latestFlavorText(entries, code, kind.key);
      if (latest) { text[code] = halfWidth(latest); filled = true; other++; }
    }
    if (matched) same++; else if (!filled) none++;
  }
  writeFileSync(join(target, file), JSON.stringify(data));
  console.log(file, 'same game', same, 'left', none, other);
}
