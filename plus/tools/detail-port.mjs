// The new plus build's trade detail: clicking a friend's offer opens it in a
// sheet over the room instead of under the grid. Also lets any language with
// room strings read them (not just ja/es).
// node detail-port.mjs <renderer/friends.mjs> <renderer/friends.css>
import { readFileSync, writeFileSync } from 'node:fs';
const [jsFile, cssFile] = process.argv.slice(2);
let s = readFileSync(jsFile, 'utf8');
const rep = (a, b) => {
  const n = s.split(a).length - 1;
  if (n !== 1) throw Error(`expected one match (${n}): ${a.slice(0, 80)}`);
  s = s.replace(a, b);
};

rep(`  if(key && (code==='ja' || code==='es')) return t(key);`, `  if(key && code!=='en') {
    const translated=t(key);
    if(translated!==key) return translated;
  }`);

// The grid no longer opens the detail under itself.
rep(`    column.append(title, grid);
    const inspected = !own && inspection?.revision === state.revision && entries[inspection.index];
    if (inspected) {
      const preview = node('section', null, 'trade-inspector');
      inspectOffer(preview, inspected);
      button(preview, tr('닫기'), () => { inspection = null; drawTop(); });
      column.append(preview);
    }
    parent.append(column);`, `    column.append(title, grid);
    parent.append(column);`);

// A sheet over the room; Escape or the button closes it, and Tab stays on it.
rep(`    offerGrid(offers, theirs, false, false, state.confirmed[other]);
    top.append(offers);`, `    offerGrid(offers, theirs, false, false, state.confirmed[other]);
    top.append(offers);
    const entries = [...theirs.pokemon.map((pokemon, index) => ({ pokemon, index })), ...theirs.items];
    const inspected = inspection?.revision === state.revision && entries[inspection.index];
    if (inspected) {
      const cover = node('div', null, 'trade-detail-cover');
      const sheet = node('section', null, 'trade-inspector trade-detail-sheet');
      sheet.setAttribute('role', 'dialog');
      sheet.setAttribute('aria-modal', 'true');
      sheet.setAttribute('aria-label', tr('세부 정보'));
      const data = node('div', null, 'trade-detail-content');
      inspectOffer(data, inspected);
      sheet.append(data);
      const hide = () => { inspection = null; app.audio.blip('cancel'); drawTop(); };
      const done = button(sheet, tr('닫기'), hide);
      cover.onclick = (event) => { if (event.target === cover) hide(); };
      cover.onkeydown = (event) => {
        if (event.key === 'Escape') { event.stopPropagation(); hide(); }
        if (event.key === 'Tab') { event.preventDefault(); done.focus({ preventScroll: true }); }
      };
      cover.append(sheet);
      panel.append(cover);
      queueMicrotask(() => { if (done.isConnected) done.focus({ preventScroll: true }); });
    }`);

rep(`    panel.querySelector(':scope > .friend-picker')?.remove();`, `    panel.querySelector(':scope > .friend-picker')?.remove();
    panel.querySelector(':scope > .trade-detail-cover')?.remove();`);
writeFileSync(jsFile, s);

const css = readFileSync(cssFile, 'utf8');
writeFileSync(cssFile, css.replace(/\s*$/, '\n') + `
/* ---- Trade: a friend's offer in detail, over the room -------------------- */
.trade-detail-cover {
  position: absolute; inset: 0; z-index: 3; display: grid; place-items: center;
  background: rgba(22, 36, 29, .48);
}
.trade-detail-sheet {
  width: min(275px, 88%); min-height: 70px; max-height: 85%;
  display: flex; flex-direction: column; gap: 4px;
  background: var(--paper); border: 2px solid var(--frame); border-radius: 6px;
  padding: 9px; animation: friend-dialog-in 150ms ease-out;
}
.trade-detail-content { min-height: 0; overflow: auto; display: grid; gap: 3px; }
.trade-detail-content p { margin: 0; }
@keyframes friend-dialog-in { from { opacity: 0; transform: translateY(5px) scale(.97); } to { opacity: 1; transform: none; } }
@media (prefers-reduced-motion: reduce) { .trade-detail-sheet { animation: none; } }
`);
console.log('ported');
