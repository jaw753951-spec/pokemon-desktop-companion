// species.json gains bodyShape, in the place and format dex.mjs would write it.
import fs from 'node:fs'; import {createHash} from 'node:crypto'; import {join} from 'node:path';
const [,,file,cache]=process.argv; const raw=fs.readFileSync(file,'utf8'); const all=JSON.parse(raw);
if(JSON.stringify(all,null,2)+'\n'!==raw) throw Error('format differs');
const shape=new Map(); for(const s of Object.values(all)) if(!s.dex){const x=createHash('sha256').update(`https://raw.githubusercontent.com/PokeAPI/api-data/master/data/api/v2/pokemon-species/${s.id}/index.json`).digest('hex');
 const j=JSON.parse(fs.readFileSync(join(cache,x.slice(0,2),x.slice(2)))); if(j.id!==s.id) throw Error('id '+s.id); shape.set(s.id,j.shape?.name??null);}
const out={}; let n=0; for(const [k,s] of Object.entries(all)){const o={}; const after=s.dex?'dex':'habitat';
 for(const [f,v] of Object.entries(s)){o[f]=v; if(f===after){o.bodyShape=shape.get(s.dex??s.id);n++;}} if(!o.bodyShape) throw Error('none '+k); out[k]=o;}
const check=structuredClone(out); for(const s of Object.values(check)) delete s.bodyShape; if(JSON.stringify(check)!==JSON.stringify(all)) throw Error('changed more');
fs.writeFileSync(file,JSON.stringify(out,null,2)+'\n'); console.log(n,'species');
