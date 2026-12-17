// node d.mjs <port> eval '<js body>'   |   node d.mjs <port> shot <name>
import { readFileSync } from 'node:fs';
const [port, cmd, arg] = process.argv.slice(2);
const src = readFileSync('C:/pokemon-destop-companion/dev/tools/screenshot.mjs', 'utf8');
const HELPERS = src.slice(src.indexOf('const HELPERS = `') + 17, src.lastIndexOf('`;'));
const SHOTS = 'C:/Users/FORYOUCOM/AppData/Local/Temp/claude/s/819855543714/scratchpad/shots3';
let url = `http://127.0.0.1:${port}/`;
let body = '';
if (cmd === 'eval') { url += 'eval'; body = HELPERS + '\n' + arg; }
else if (cmd === 'shot') url += 'shot?file=' + encodeURIComponent(`${SHOTS}/${arg}.png`);
else url += cmd;
const r = await fetch(url, { method: 'POST', body });
console.log(await r.text());
