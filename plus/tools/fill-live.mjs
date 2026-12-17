// PDC_CACHE_DIR=<scratch cache> node fill-live.mjs <target generated dir>
// Second pass over what is still missing in Japanese or Spanish (or was filled
// with the English fallback), reading PokeAPI as it is today.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fetchJson } from './dev/tools/lib/http.mjs';
import { POKEAPI } from './dev/tools/sources.mjs';
import { latestFlavorText } from './dev/tools/lib/poke.mjs';

const target = process.argv[2];
const CODES = (process.env.ADD || 'ja,es').split(',');
const norm = t => String(t ?? '').replace(/[\n\f\r­]+/g, ' ').replace(/[‘’ʼ]/g, "'").replace(/[“”]/g, '"')
  .replace(/[—–]/g, '-').replace(/-\s+/g, '-').replace(/\s+/g, ' ').replace(/é/g, 'e').trim().toLowerCase();
const unwrap = t => t.replace(/[\n\f\r­]+/g, ' ').replace(/\s+/g, ' ').trim();
const halfWidth = s => s.replace(/[０-９Ａ-Ｚａ-ｚ]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xFEE0));
const gameOf = e => e.version_group?.name ?? e.version?.name ?? '';
const gap = (bundle, code) => bundle && bundle.en && (!bundle[code] || bundle[code] === bundle.en);

const FILES = {
  'species.json': { path: 'pokemon-species', key: 'flavor_text', genus: true },
  'moves.json': { path: 'move', key: 'flavor_text' },
  'abilities.json': { path: 'ability', key: 'flavor_text' },
  'items.json': { path: 'item', key: 'text' },
};

for (const [file, kind] of Object.entries(FILES)) {
  const data = JSON.parse(readFileSync(join(target, file), 'utf8'));
  const records = Array.isArray(data) ? data : Object.values(data);
  const tally = { asked: 0, text: 0, genus: 0, still: 0 };
  const todo = records.filter(r => Number.isInteger(r?.id) &&
    (CODES.some(c => gap(r.text, c)) || (kind.genus && CODES.some(c => gap(r.genus, c)))));
  const one = async record => {
    tally.asked++;
    const raw = await fetchJson(`${POKEAPI}/${kind.path}/${record.id}/index.json`, { allowMissing: true }).catch(() => null);
    if (!raw) { tally.still++; return; }
    const entries = raw.flavor_text_entries ?? [];
    const games = new Set(entries.filter(e => e.language.name === 'en' && norm(e[kind.key]) === norm(record.text?.en)).map(gameOf));
    for (const code of CODES) {
      if (gap(record.text, code)) {
        const exact = entries.filter(e => e.language.name === code && games.has(gameOf(e))).at(-1);
        const text = exact ? unwrap(exact[kind.key]) : latestFlavorText(entries, code, kind.key);
        if (text) { record.text[code] = halfWidth(text); tally.text++; } else tally.still++;
      }
      if (kind.genus && gap(record.genus, code)) {
        const genus = raw.genera?.find(g => g.language.name === code)?.genus
          ?? (code === 'ja' ? raw.genera?.find(g => g.language.name === 'ja-Hrkt')?.genus : null);
        if (genus) { record.genus[code] = halfWidth(genus); tally.genus++; } else tally.still++;
      }
    }
  };
  for (let i = 0; i < todo.length; i += 12) await Promise.all(todo.slice(i, i + 12).map(one));
  writeFileSync(join(target, file), JSON.stringify(data));
  console.log(file, tally);
}
