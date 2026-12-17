import { loadJson, url } from '../core/bridge.mjs';
import { FIELD_WIDTH, FIELD_HEIGHT } from '../../shared/constants.mjs';

const ROOT='move-animations/';
const CELL_SIZE=192;
const X_SCALE=FIELD_WIDTH/512;
const Y_SCALE=FIELD_HEIGHT/320;
let catalogue={};
const ready=loadJson('data','move-animations.json').then(data=>{catalogue=data;}).catch(()=>{});
const images=new Map();

function image(file) {
  if (!file) return null;
  if(!images.has(file)) {
    const resource=new Image();
    resource.src=url('assets',ROOT+file);
    if(images.size>=80)images.delete(images.keys().next().value);
    images.set(file,resource);
  }
  const resource=images.get(file);
  return resource.complete && resource.naturalWidth ? resource : null;
}
function warm(clip,audio) {
  if(!clip)return;
  image(clip.sheet);
  for(const event of clip.events) {
    if(event[1]===0)audio.preloadSample(ROOT+event[2]);
    else image(event[2]);
  }
}
export function preloadMoveAnimations(pokemon,audio) {
  void ready.then(()=>{
    for(const p of pokemon) {
      for(const {move} of p?.moves??[]) {
        for(const clip of Object.values(catalogue[move]??{}))warm(clip,audio);
      }
    }
  });
}
function origin(actor,fallback) {
  return actor ? {x:actor.x,y:actor.y-(actor.sprite?.height??0)*actor.scale*.47} : fallback;
}
function props(cel){return {x:cel[1],y:cel[2],focus:cel[10]};}

export class MoveAnimation {
  constructor(clip, first, second, firstFallback, secondFallback, audio) {
    this.clip=clip;
    this.first=first;
    this.second=second;
    this.user=origin(first,firstFallback);
    this.target=origin(second,secondFallback);
    this.direction=firstFallback.x>secondFallback.x?-1:1;
    this.frameMs=Math.min(50,3000/clip.frames.length);
    this.duration=clip.frames.length*this.frameMs;
    this.soundIndex=0;
    this.elapsed=0;
    this.active=true;
    this.audio=audio;
    this.layers=[{},{}];
    warm(clip,audio);
    this.update(0);
  }
  static start(move,side,charging,player,foe,playerSpot,foeSpot,audio,self=false) {
    const variants=catalogue[move];
    if(!variants)return null;
    const opp=side==='foe';
    const dedicated=opp && Boolean(charging?variants.chargeOpponent:variants.opponent);
    const clip=charging ? (dedicated?variants.chargeOpponent:variants.charge)
      : (dedicated?variants.opponent:variants.normal);
    if(!clip)return null;
    const reverse=opp&&!dedicated;
    const user=reverse?foe:player, target=reverse?player:foe;
    const us=reverse?foeSpot:playerSpot, them=reverse?playerSpot:foeSpot;
    if(self) {
      const actor=opp?foe:player, spot=opp?foeSpot:playerSpot;
      return new MoveAnimation(clip,actor,actor,spot,spot,audio);
    }
    return new MoveAnimation(clip,user,target,us,them,audio);
  }
  get frameNumber(){return Math.min(this.clip.frames.length-1,Math.floor(this.elapsed/this.frameMs));}
  get frame(){return this.clip.frames[this.frameNumber];}
  stop(){this.active=false;}
  update(delta) {
    if(!this.active)return;
    this.elapsed+=delta;
    if(this.elapsed>=this.duration){this.stop();return;}
    const events=this.clip.events;
    while(this.soundIndex<events.length && events[this.soundIndex][0]<=this.frameNumber) {
      const event=events[this.soundIndex++];
      if(event[1]===0) {
        this.audio.playSample(ROOT+event[2],null,null,{volume:event[3]/100,rate:event[4]/100,active:()=>this.active});
      } else this.updateLayer(event);
    }
  }
  updateLayer([frame,type,file,opacity,x,y,duration,red,green,blue,alpha]) {
    const index=type>=3?1:0;
    const previous=this.layers[index];
    const from=this.layerAt(previous,frame);
    if(type%2===1){
      this.layers[index]={file,from:{opacity:opacity??255,x:x??0,y:y??0,red:red??0,green:green??0,blue:blue??0,alpha:alpha??0}};
      return;
    }
    this.layers[index]={file:previous.file,frame,duration,from,to:{
      opacity:opacity??from.opacity,x:x??from.x,y:y??from.y,
      red:red??from.red,green:green??from.green,blue:blue??from.blue,alpha:alpha??from.alpha,
    }};
  }
  layerAt(layer,frame=this.frameNumber) {
    const from=layer.from??{opacity:0,x:0,y:0,red:0,green:0,blue:0,alpha:0};
    if(!layer.to)return from;
    const ratio=layer.duration?Math.max(0,Math.min(1,(frame-layer.frame)/layer.duration)):1;
    return Object.fromEntries(Object.keys(from).map(k=>[k,from[k]+(layer.to[k]-from[k])*ratio]));
  }
  drawLayer(ctx,index) {
    if(!this.active)return;
    const layer=this.layers[index];
    const state=this.layerAt(layer);
    const art=image(layer.file);
    ctx.save();
    if(art && state.opacity>0){
      ctx.globalAlpha=Math.min(1,state.opacity/255);
      const x=Math.round(state.x*X_SCALE),y=Math.round(state.y*Y_SCALE);
      ctx.drawImage(art,x,y,FIELD_WIDTH,FIELD_HEIGHT);
    }
    if(state.alpha>0) {
      ctx.globalAlpha=Math.min(1,state.alpha/255);
      ctx.fillStyle='rgb('+[state.red,state.green,state.blue].map(Math.round).join(',')+')';
      ctx.fillRect(0,0,FIELD_WIDTH,FIELD_HEIGHT);
    }
    ctx.restore();
  }
  point(cel) {
    const {x,y,focus}=props(cel);
    if(focus===1)return {x:this.target.x+(x-384)*X_SCALE*this.direction,y:this.target.y+(y-96)*Y_SCALE};
    if(focus===2)return {x:this.user.x+(x-128)*X_SCALE*this.direction,y:this.user.y+(y-224)*Y_SCALE};
    if(focus===3) {
      const t=(x-128)/256;
      return {x:this.user.x+(this.target.x-this.user.x)*t,
        y:this.user.y+(this.target.y-this.user.y)*t+(y-(224-128*t))*Y_SCALE};
    }
    return {x:(this.direction===1?x:512-x)*X_SCALE,y:y*Y_SCALE};
  }
  drawActor(ctx,actor) {
    if(!actor)return;
    if(!this.active || (actor!==this.first && actor!==this.second)){actor.draw(ctx);return;}
    const slot=actor===this.first?-1:-2;
    const cel=this.frame.find(c=>c[0]===slot);
    if(!cel){actor.draw(ctx);return;}
    const {x,y}=this.point(cel);
    const at=origin(actor,{x,y});
    ctx.save();
    ctx.globalAlpha=Math.max(0,Math.min(1,cel[7]/255));
    ctx.translate(x,y);
    ctx.rotate(-cel[5]*Math.PI/180);
    ctx.scale(cel[3]/100*(cel[6]?-1:1),cel[4]/100);
    ctx.translate(-at.x,-at.y);
    actor.draw(ctx);
    ctx.restore();
  }
  drawCells(ctx,behind) {
    if(!this.active)return;
    const sheet=image(this.clip.sheet);
    if(!sheet)return;
    for(const cel of this.frame){
      if(cel[0]<0 || (cel[9]===2)!==behind)continue;
      const [pattern,,,zx,zy,angle,flip,opacity,blend]=cel;
      const sx=(pattern%5)*CELL_SIZE,sy=Math.floor(pattern/5)*CELL_SIZE;
      if(sx+CELL_SIZE>sheet.naturalWidth||sy+CELL_SIZE>sheet.naturalHeight)continue;
      const {x,y}=this.point(cel);
      ctx.save();
      ctx.globalAlpha=Math.max(0,Math.min(1,opacity/255));
      ctx.globalCompositeOperation=blend===1?'lighter':blend===2?'multiply':'source-over';
      if(this.clip.hue)ctx.filter='hue-rotate('+this.clip.hue+'deg)';
      ctx.translate(Math.round(x),Math.round(y));
      ctx.rotate(-angle*Math.PI/180);
      const mirror=Boolean(flip)!==(this.direction<0&&cel[10]===3);
      ctx.scale(zx/100*X_SCALE*(mirror?-1:1),zy/100*X_SCALE);
      ctx.drawImage(sheet,sx,sy,CELL_SIZE,CELL_SIZE,-CELL_SIZE/2,-CELL_SIZE/2,CELL_SIZE,CELL_SIZE);
      ctx.restore();
    }
  }
}

