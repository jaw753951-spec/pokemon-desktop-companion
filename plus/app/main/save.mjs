import { safeStorage } from 'electron';
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { mkdir, readFile, readdir, rename, stat, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { LEGACY_SAVE_DIR, SAVE_DIR } from './paths.mjs';
import { validSave, validAcquisition, validLineage } from './validation.mjs';

const SLOT_COUNT=3;
const SAVE_VERSION=1;
const MAX_SAVE_BYTES=24*1024*1024;
const keyFile=join(SAVE_DIR,'.protection.key');
const slotFile=slot=>join(SAVE_DIR,`slot${slot}.json`);
const guardFile=slot=>join(SAVE_DIR,`slot${slot}.guard`);
const backupFile=slot=>join(SAVE_DIR,`slot${slot}.backup`);
const skipLegacyFile=slot=>join(SAVE_DIR,'slot'+slot+'.skip-legacy');
const isValidSlot=slot=>Number.isInteger(slot)&&slot>=0&&slot<SLOT_COUNT;
const queues=new Map();
let cachedKey;
function inSlot(slot,work) {
  const last=queues.get(slot)??Promise.resolve();
  const next=last.catch(()=>{}).then(work);
  queues.set(slot,next);
  return next.finally(()=>{if(queues.get(slot)===next)queues.delete(slot);});
}
async function boundedRead(file) {
  try {
    if((await stat(file)).size>MAX_SAVE_BYTES) return '';
    return await readFile(file,'utf8');
  } catch(error) {
    if(error.code==='ENOENT') return null;
    throw error;
  }
}
async function atomic(file,body,options) {
  const temp=file+'.tmp';
  await writeFile(temp,body,options);
  await rename(temp,file);
}
/**
 * The key's file is encrypted by the system's password store. A Linux desktop
 * may have none (a bare window manager, or GNOME without its keyring), and
 * Electron then refuses to encrypt at all. The key is kept as it is there, for
 * the player's own account to read: the saves are no better protected than the
 * files around them, but the game can be played. It is still read once a store
 * turns up. Windows and macOS always have one, and take no such file.
 */
const PLAIN_KEY='plain:';
function protectKey(key) {
  if(process.platform==='linux' && !safeStorage.isEncryptionAvailable())return Buffer.from(PLAIN_KEY+key);
  return safeStorage.encryptString(key);
}
function readKey(stored) {
  if(process.platform==='linux' && stored.toString('latin1',0,PLAIN_KEY.length)===PLAIN_KEY)
    return stored.toString('latin1',PLAIN_KEY.length);
  return safeStorage.decryptString(stored);
}
function localKey(allowCreate) {
  if(cachedKey)return cachedKey;
  const loading=(async()=>{
    let encrypted;
    try { encrypted=await readFile(keyFile); }
    catch(error){
      if(error.code!=='ENOENT'||!allowCreate)throw error;
      await mkdir(SAVE_DIR,{recursive:true});
      const key=randomBytes(32).toString('hex');
      await atomic(keyFile,protectKey(key),{mode:0o600});
      return Buffer.from(key,'hex');
    }
    const key=readKey(encrypted);
    if(!/^[a-f0-9]{64}$/.test(key))throw Error('Invalid save protection key.');
    return Buffer.from(key,'hex');
  })();
  cachedKey=loading;
  loading.catch(()=>{if(cachedKey===loading)cachedKey=null;});
  return loading;
}
function mac(key,kind,slot,value) {
  return createHmac('sha256',key).update(kind+':'+slot+'\n').update(JSON.stringify(value)).digest('hex');
}
function equalMac(actual,expected) {
  return typeof actual==='string' && /^[a-f0-9]{64}$/.test(actual)
    && timingSafeEqual(Buffer.from(actual,'hex'),Buffer.from(expected,'hex'));
}
function decode(raw) {
  try { return JSON.parse(raw); } catch {return null;}
}
function readProtected(raw,key,slot,expected) {
  const decoded=decode(raw);
  if(!decoded?.save || !equalMac(decoded.signature,mac(key,'save',slot,decoded.save))
    || (expected && decoded.signature!==expected) || !validSave(decoded.save))return null;
  return decoded;
}
function roster(party) {
  const pending=[party.active,...(party.box??[])].filter(Boolean);
  const seen=new Set();
  for(const pokemon of pending) {
    if(seen.has(pokemon))throw Error('Duplicate Pokémon reference.');
    seen.add(pokemon);
    if(pokemon.rider)pending.push(pokemon.rider);
  }
  return pending;
}
function receipt(slot,key,pokemon,origin,reference) {
  const immutable={species:pokemon.speciesId,caughtAt:pokemon.caughtAt??null,shiny:!!pokemon.shiny};
  const id=reference ? mac(key,'acquisition-id',slot,{origin,reference,immutable}).slice(0,32) : randomBytes(16).toString('hex');
  const proof={id,origin,...immutable};
  return {...proof,signature:mac(key,'pokemon',slot,proof)};
}
function validOwnership(slot,key,pokemon,ids) {
  const {ownership}=pokemon;
  if(!ownership || typeof ownership!=='object')return false;
  const {signature,...proof}=ownership;
  if(!/^[a-f0-9]{32}$/.test(proof.id??'') || ids.has(proof.id) ||
    !equalMac(signature,mac(key,'pokemon',slot,proof)) ||
    (pokemon.caughtAt??null)!==proof.caughtAt || Boolean(pokemon.shiny)!==proof.shiny ||
    !validLineage(proof.species,pokemon.speciesId))return false;
  ids.add(proof.id);
  return true;
}
function registerLegacy(slot,key,save) {
  for(const pokemon of roster(save.party))pokemon.ownership=receipt(slot,key,pokemon,'legacy');
  save.ownershipVersion=1;
  return save;
}
export async function issueOwnership(slot,pokemon,origin,reference) {
  if(!isValidSlot(slot) || !validAcquisition(pokemon,origin))throw Error('획득 기록을 확인할 수 없는 포켓몬이 있습니다.');
  const key=await localKey(true);
  if(origin==='capture')reference=String(pokemon.caughtAt)+':'+pokemon.ball;
  return receipt(slot,key,pokemon,origin,reference);
}
export async function verifyOwnedTeam(slot,team) {
  if(!isValidSlot(slot)||!Array.isArray(team))return false;
  const key=await localKey(false);
  const saved=await readSlot(slot);
  if(!saved)return false;
  const retired=new Set(saved.retiredOwnership??[]);
  const ids=new Set();
  return roster({active:null,box:team}).every(pokemon=>
    !retired.has(pokemon.ownership?.id) && validOwnership(slot,key,pokemon,ids));
}
async function ownershipStatus(slot,key,primary,recovered=false) {
  if(primary.save.ownershipVersion===1)return {primary,recovered};
  const old=JSON.parse(JSON.stringify(primary));
  const migrated=registerLegacy(slot,key,primary.save);
  await seal(slot,migrated,key,old);
  return {primary:{save:migrated,signature:mac(key,'save',slot,migrated)},recovered};
}
async function seal(slot,save,key,previous=null) {
  const signature=mac(key,'save',slot,save);
  const body=JSON.stringify({save,signature});
  if(Buffer.byteLength(body)>MAX_SAVE_BYTES)throw Error('Save is too large.');
  const marker={latest:signature,previous:previous?.signature??null};
  const wrapped=JSON.stringify({marker,signature:mac(key,'guard',slot,marker)});
  if(previous){
    await atomic(backupFile(slot),JSON.stringify(previous));
    // Publishing the guard before the new primary enables recovery after an interrupted write.
    await atomic(guardFile(slot),wrapped);
    await atomic(slotFile(slot),body);
  } else {
    await atomic(slotFile(slot),body);
    await atomic(backupFile(slot),body);
    await atomic(guardFile(slot),wrapped);
  }
}
async function readState(slot) {
  const [raw,guard,backup]=await Promise.all([
    boundedRead(slotFile(slot)),boundedRead(guardFile(slot)),boundedRead(backupFile(slot)),
  ]);
  if(raw===null && guard===null && backup===null) {
    if(await boundedRead(skipLegacyFile(slot))!==null)return {empty:true};
    const original=decode(await boundedRead(join(LEGACY_SAVE_DIR,"slot"+slot+".json")));
    if(original?.signature || !validSave(original))return {empty:true};
    return registerUnsignedSave(slot,original);
  }
  const decoded=decode(raw);
  if(guard!==null || backup!==null || decoded?.signature){
    const key=await localKey(false);
    const checked=decode(guard);
    if(guard!==null && (!checked?.marker || !equalMac(checked.signature,mac(key,'guard',slot,checked.marker))))return {blocked:true};
    const marker=checked?.marker;
    const primary=readProtected(raw,key,slot,marker?.latest);
    if(primary){
      if(guard===null) {
        const mark={latest:primary.signature,previous:null};
        await atomic(guardFile(slot),JSON.stringify({marker:mark,signature:mac(key,'guard',slot,mark)}));
      }
      return ownershipStatus(slot,key,primary);
    }
    // The first backup is an exact copy of the current save. A later save
    // normally keeps the previous revision, including interrupted writes.
    const prior=marker
      ? readProtected(backup,key,slot,marker.latest) ??
        (marker.previous && readProtected(backup,key,slot,marker.previous))
      : readProtected(backup,key,slot);
    return prior ? ownershipStatus(slot,key,prior,true) : {blocked:true};
  }
  if(!validSave(decoded)) return {blocked:true};
  return registerUnsignedSave(slot,decoded,raw);
}
async function registerUnsignedSave(slot,decoded,raw=JSON.stringify(decoded)) {
  // Preserve an untouched copy of every legacy save before signing it.
  const key=await localKey(true);
  await writeFile(slotFile(slot)+'.legacy',raw,{flag:'wx'}).catch(error=>{if(error.code!=='EEXIST')throw error;});
  const migrated=registerLegacy(slot,key,{...decoded,version:decoded.version??SAVE_VERSION});
  await seal(slot,migrated,key);
  return {primary:{save:migrated,signature:mac(key,'save',slot,migrated)}};
}
async function safeState(slot) {
  try {return await readState(slot);}
  catch {return {blocked:true};}
}
export async function listSlots() {
  const slots=[];
  for(let slot=0;slot<SLOT_COUNT;slot++) {
    const status=await inSlot(slot,()=>safeState(slot));
    const save=status.primary?.save;
    const active=save?.party?.active;
    slots.push(save?{slot,empty:false,recovered:!!status.recovered,summary:{
      speciesId:active.speciesId,
      nickname:active.nickname??null,
      shiny:Boolean(active.shiny),
      experience:active.experience??0,
      badges:(active.badges??save.progress?.badges)?.length??0,
      playtime:save.progress?.playtime??0,
      savedAt:save.savedAt??null,
      areaId:save.progress?.areaId??null,
      champion:Boolean(active.champion??save.progress?.champion),
    }}:{slot,empty:!!status.empty,blocked:!!status.blocked,summary:null});
  }
  return slots;
}
/** Whether a slot's saved bag holds an item. */
export async function slotHasItem(slot,item) {
  const saved=await readSlot(slot);
  return Number(saved?.bag?.[item]??0)>0;
}
export async function readSlot(slot) {
  if(!isValidSlot(slot))return null;
  return inSlot(slot,async()=> (await safeState(slot)).primary?.save??null);
}
export async function writeSlot(slot,save) {
  if(!isValidSlot(slot)||!validSave(save))throw Error('Invalid save data.');
  return inSlot(slot,async()=>{
    const status=await readState(slot);
    if(status.blocked)throw Error('The save failed its integrity check.');
    await mkdir(SAVE_DIR,{recursive:true});
    const key=await localKey(true);
    const payload={...save,version:SAVE_VERSION,ownershipVersion:1,savedAt:Date.now()};
    const ids=new Set();
    const prior=status.primary?.save;
    const retired=new Set(prior?.retiredOwnership??[]);
    // One already traded away has no more of a record than one never caught.
    if(!roster(payload.party).every(pokemon=>validOwnership(slot,key,pokemon,ids))||[...ids].some(id=>retired.has(id)))
      throw Error('획득 기록을 확인할 수 없는 포켓몬이 있습니다.');
    if(prior) {
      for(const previous of roster(prior.party)) {
        const id=previous.ownership?.id;
        if(id && !ids.has(id))retired.add(id);
      }
    }
    payload.retiredOwnership=[...retired];
    await seal(slot,payload,key,status.primary);
    return true;
  });
}
export async function deleteSlot(slot) {
  if(!isValidSlot(slot))return false;
  return inSlot(slot,async()=>{
    // Keep an explicitly deleted slot empty even if its original still exists.
    await atomic(skipLegacyFile(slot),'1');
    const files=[slotFile(slot),guardFile(slot),backupFile(slot)];
    let removed=false;
    for(const file of files) {
      try {await unlink(file);removed=true;}
      catch(error){if(error.code!=='ENOENT')return false;}
    }
    return removed;
  });
}
export async function prepareSaveDirectory() {
  await mkdir(SAVE_DIR, { recursive: true });
}
export async function cleanTemporaryFiles() {
  const entries=await readdir(SAVE_DIR).catch(()=>[]);
  await Promise.allSettled(entries.filter(name=>name.endsWith('.tmp')).map(name=>unlink(join(SAVE_DIR,name))));
}



