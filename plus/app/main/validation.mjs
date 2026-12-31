import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { experienceForLevel, HIDDEN_POWER_TYPES } from '../renderer/engine/stats.mjs';
import { LEVEL_MOVES } from '../shared/constants.mjs';
import { TRADE_POCKETS, TRADE_SLOTS } from '../shared/friendly.mjs';
import { DATA_DIR } from './paths.mjs';

const STATS = ['hp','atk','def','spa','spd','spe'];
/** A friend battle registers at most six. */
export const BATTLE_TEAM_MAX = 6;
const safeCount = x => Number.isSafeInteger(x) && x >= 0;
const record = x => x && typeof x === 'object' && !Array.isArray(x);
const inTable = (table,key) => typeof key === 'string' && Object.hasOwn(table,key);
let tables;
/** The game's own data, read once: what a save or a friend's offer is checked against. */
function data() {
  if (!tables) tables=Object.fromEntries(['species','moves','items','natures','abilities'].map(key=>[
    key,JSON.parse(readFileSync(join(DATA_DIR,key+'.json'),'utf8')),
  ]));
  return tables;
}
function speciesId(id) {
  return Number.isSafeInteger(id) && Object.hasOwn(data().species,String(id));
}
function statBlock(stats,max,total) {
  return record(stats) && STATS.every(key=>safeCount(stats[key]) && stats[key]<=max)
    && STATS.reduce((sum,key)=>sum+stats[key],0)<=total;
}
const validPpUp = ups => Number.isFinite(ups) && ups>=0 && ups<=.600001;
function validMove(slot) {
  const {moves}=data();
  if (!record(slot) || !inTable(moves,slot.move) || !safeCount(slot.pp)) return false;
  const ups=slot.ppUp??0;
  if (!validPpUp(ups)) return false;
  const base=moves[slot.move].pp??slot.pp;
  return slot.pp<=base+Math.floor(base*ups);
}
function familyRules(id) {
  const {species}=data();
  const seen=new Set();
  const moves=new Set(['tackle']);
  const abilities=new Set();
  function visit(key) {
    if(key==null || seen.has(key))return;
    seen.add(key);
    const entry=species[key];
    if(!entry)return;
    for(const form of [entry,...(entry.forms??[])]) {
      for(const ability of form.abilities??[])abilities.add(ability.name);
      for(const [,move] of form.learnset?.level??[])moves.add(move);
      for(const move of form.learnset?.machine??[])moves.add(move);
      for(const move of form.learnset?.tutor??[])moves.add(move);
    }
    visit(entry.evolvesFrom);
    visit(entry.dex);
  }
  visit(id);
  // The renderer patches these onto the dex; this file reads it unpatched.
  for(const [,move] of LEVEL_MOVES[species[id].slug]??[])moves.add(move);
  return {moves,abilities};
}
function rosterIdentity(pokemon) {
  if(Number.isSafeInteger(pokemon.caughtAt)) {
    return JSON.stringify([pokemon.speciesId,pokemon.caughtAt,pokemon.nature,...STATS.map(stat=>pokemon.ivs[stat])]);
  }
  return JSON.stringify([pokemon.speciesId,pokemon.experience,pokemon.nature,
    pokemon.ability,pokemon.gender,pokemon.shiny,pokemon.nickname,
    ...STATS.map(stat=>pokemon.ivs[stat]),pokemon.moves.map(slot=>slot.move)]);
}
function remotePokemon(pokemon) {
  if (!record(pokemon) || !speciesId(pokemon.speciesId) || JSON.stringify(pokemon).length>12000) return false;
  const {species,items,natures,abilities}=data();
  const base=species[pokemon.speciesId];
  if (!safeCount(pokemon.experience) || pokemon.experience>experienceForLevel(base.growthRate,100)) return false;
  if (!Number.isFinite(pokemon.hp) || pokemon.hp<0 || pokemon.hp>1500) return false;
  if (!statBlock(pokemon.ivs,31,186) || (pokemon.evs!=null && !statBlock(pokemon.evs,252,510))) return false;
  if (!Array.isArray(pokemon.moves) || pokemon.moves.length>4 || !pokemon.moves.every(validMove)) return false;
  if (new Set(pokemon.moves.map(slot=>slot.move)).size!==pokemon.moves.length) return false;
  if (pokemon.ppUps!=null && !(record(pokemon.ppUps)
      && Object.entries(pokemon.ppUps).every(([move,ups])=>inTable(data().moves,move)&&validPpUp(ups)))) return false;
  if ((LEVEL_MOVES[base.slug]??[]).some(([level,move])=>pokemon.experience<experienceForLevel(base.growthRate,level)
      && pokemon.moves.some(slot=>slot.move===move))) return false;
  if (pokemon.hiddenPower!=null && !HIDDEN_POWER_TYPES.includes(pokemon.hiddenPower)) return false;
  if (pokemon.heldItem!=null && !inTable(items,pokemon.heldItem)) return false;
  if (pokemon.nature!=null && !inTable(natures,pokemon.nature)) return false;
  const rules=familyRules(pokemon.speciesId);
  if (pokemon.ability!=null && (!inTable(abilities,pokemon.ability)||!rules.abilities.has(pokemon.ability))) return false;
  if (!rules.moves.has('sketch') && !pokemon.moves.every(slot=>rules.moves.has(slot.move))) return false;
  if (pokemon.shiny!=null && typeof pokemon.shiny!=='boolean') return false;
  if (pokemon.megaRing!=null && typeof pokemon.megaRing!=='boolean') return false;
  if (pokemon.nickname!=null && (typeof pokemon.nickname!=='string' || pokemon.nickname.length>48)) return false;
  // One with a rider is two Pokémon in one: neither traded nor sent to battle.
  return !pokemon.rider;
}
export function validTeam(team,max) {
  if (!Array.isArray(team) || team.length>max || !team.every(remotePokemon)) return false;
  // Exact copies of the same record should not occupy multiple team slots.
  return new Set(team.map(rosterIdentity)).size===team.length;
}
export function validTradeItems(items,pokemonCount) {
  if (!Array.isArray(items) || items.length+pokemonCount>TRADE_SLOTS) return false;
  const names=new Set();
  for(const entry of items) {
    if(!record(entry)||!inTable(data().items,entry.slug)||!TRADE_POCKETS.includes(data().items[entry.slug].pocket)
      || !safeCount(entry.count)||entry.count<1||entry.count>999999||names.has(entry.slug))return false;
    const pocket=data().items[entry.slug].pocket;
    if ((pocket==='misc'||pocket==='machines')&&entry.count>1)return false;
    names.add(entry.slug);
  }
  return true;
}
export function validTradeOffer(offer) {
  return Boolean(record(offer)&&validTeam(offer.pokemon,TRADE_SLOTS)&&validTradeItems(offer.items,offer.pokemon.length));
}
function storedPokemon(pokemon) {
  // Older builds did not persist all of the current optional Pokémon fields.
  if (!record(pokemon)||!speciesId(pokemon.speciesId))return false;
  const {species}=data();
  if(pokemon.experience!=null && (!safeCount(pokemon.experience)||
    pokemon.experience>experienceForLevel(species[pokemon.speciesId].growthRate,100)))return false;
  if(pokemon.hp!=null && (!Number.isFinite(pokemon.hp)||pokemon.hp<0||pokemon.hp>1500))return false;
  if(pokemon.ivs!=null && !statBlock(pokemon.ivs,31,186))return false;
  if(pokemon.evs!=null && !statBlock(pokemon.evs,252,510))return false;
  if(pokemon.moves!=null && (!Array.isArray(pokemon.moves)||pokemon.moves.length>4))return false;
  return true;
}
export function validSave(save) {
  if(!record(save)||!record(save.party)||!storedPokemon(save.party.active))return false;
  if(save.party.box!=null &&
     (!Array.isArray(save.party.box)||!save.party.box.every(p=>p===null||storedPokemon(p))))return false;
  if(save.bag!=null && (!record(save.bag)||Object.entries(save.bag).some(([key,count])=>
    ['__proto__','constructor','prototype'].includes(key)||!safeCount(Number(count)))))return false;
  if(save.progress?.money!=null && !safeCount(save.progress.money))return false;
  if(save.dex!=null) {
    for(const field of ['seen','caught','champions']) {
      const ids=save.dex[field];
      // Retain old or retired form IDs in a migrated Pokédex.
      if(ids!=null && (!Array.isArray(ids)||ids.some(id=>!safeCount(id)||id===0)))return false;
    }
  }
  return true;
}

export function validAcquisition(pokemon,origin) {
  if(!storedPokemon(pokemon))return false;
  if(origin==='trade')return remotePokemon(pokemon);
  const {species,items}=data();
  const base=species[pokemon.speciesId];
  if(origin==='shed')return base.slug==='shedinja' && pokemon.ball==='poke-ball';
  const levelFive=pokemon.experience===experienceForLevel(base.growthRate,5);
  if(origin==='starter')return [1,4,7].includes(pokemon.speciesId)&&levelFive;
  const capturedLevels = Array.from({length:10}, (_, index) => experienceForLevel(base.growthRate,index+1));
  return origin==='capture' && capturedLevels.includes(pokemon.experience) && inTable(items,pokemon.ball) && items[pokemon.ball].pocket==='pokeballs' &&
    Number.isSafeInteger(pokemon.caughtAt) && Math.abs(Date.now()-pokemon.caughtAt)<120000;
}

let lineage;
function buildLineage(){
  const edges=new Map();
  const append=(id,to)=>{if(!edges.has(id))edges.set(id,new Set());edges.get(id).add(to);};
  for(const entry of Object.values(data().species)){
    if(speciesId(entry.dex)){append(entry.id,entry.dex);append(entry.dex,entry.id);}
    if(speciesId(entry.evolvesFrom))append(entry.evolvesFrom,entry.id);
    for(const evolution of entry.evolutions??[]){
      if(speciesId(evolution.to))append(entry.id,evolution.to);
    }
  }
  return edges;
}
export function validLineage(initial,current) {
  if(!speciesId(initial)||!speciesId(current))return false;
  if(initial===current)return true;
  lineage??=buildLineage();
  const pending=[initial],seen=new Set();
  for(const id of pending){
    if(id===current)return true;
    if(seen.has(id))continue;
    seen.add(id);
    pending.push(...(lineage.get(id)??[]));
  }
  return false;
}
