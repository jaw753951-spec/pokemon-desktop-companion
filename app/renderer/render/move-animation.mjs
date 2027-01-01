import { loadJson, url } from '../core/bridge.mjs';
import { FIELD_WIDTH, FIELD_HEIGHT } from '../../shared/constants.mjs';

const ROOT='move-animations/';
const CELL_SIZE=192;
/** How long a sound may ring past the end of its animation. */
const RING_S=0.5;
const X_SCALE=FIELD_WIDTH/512;
const Y_SCALE=FIELD_HEIGHT/320;
let catalogue={};
const ready=loadJson('data','move-animations.json').then(data=>{
  catalogue=data;
  for(const move of LEFT_AWAY)for(const clip of Object.values(catalogue[move]??{}))walkHome(clip);
  for(const clip of Object.values(catalogue.substitute??{}))makeRoom(clip);
  for(const move of WHOLE_SCREEN)for(const clip of Object.values(catalogue[move]??{}))fillScreen(clip);
}).catch(()=>{});
const images=new Map();
/**
 * Moves the animations were never made for, played with the nearest one
 * that was: the same kind of blow, in the same colour.
 */
const BORROWED={
  'court-change':'skill-swap',
  'grassy-glide':'leaf-blade',
  'tera-blast':'hyper-beam',
  'hard-press':'heavy-slam',
  'ivy-cudgel':'wood-hammer',
  'nihil-light':'dazzling-gleam',
  'secret-power':'tri-attack',
};
/**
 * The rooms' own pictures, which stay up as the battle's ground once the move
 * is over (see `battleground.mjs`): the animation opens on the same ones, so
 * the one runs into the other.
 */
const ROOMS={
  'g920.png':'battle/room-trick.png',
  'g1037.png':'battle/room-magic.png',
  'g1123.png':'battle/room-wonder.png',
};
/**
 * Clips made for the far side that colour the wrong Pokémon: the glow of the
 * one using the move was left on the companion's side, so a foe's Sacred Fire
 * lit up its target. The ordinary clip is played from the foe's side instead,
 * as it is for every move with no clip of the foe's own.
 */
const WRONG_SIDE=new Set(['sacred-fire opponent','magnetic-flux opponent']);
/**
 * Moves whose clips end with their user still away from its place, so that it
 * was back there between one frame and the next: these are given a way home.
 */
const LEFT_AWAY=['body-press','behemoth-blade'];
/** How many frames the way home takes: as many as a Flying Press's own. */
const STEPS_HOME=5;
/** Where the clips' two battlers stand, by their slots: the near side and the far. */
const HOMES={'-1':[128,224],'-2':[384,96]};
/**
 * Lead a clip's battlers from where its last frames leave them to their own
 * places and shapes, a step a frame. A clip that already ends on them standing
 * there keeps that frame as the last; the pictures of the move itself end
 * where they always did.
 *
 * @param {any} clip changed in place
 */
export function walkHome(clip) {
  const battlers=(frame)=>frame.filter((cel)=>cel[0]<0);
  const stands=(cel)=>cel[1]===HOMES[cel[0]][0]&&cel[2]===HOMES[cel[0]][1]&&cel[3]===100&&cel[4]===100;
  const frames=clip.frames,last=frames[frames.length-1];
  if(battlers(last).every(stands))frames.pop();
  const from=battlers(frames[frames.length-1]);
  for(let step=1;step<=STEPS_HOME+1;step++){
    const part=step/(STEPS_HOME+1);
    frames.push(from.map((cel)=>{
      const [x,y]=HOMES[cel[0]];
      const to=[cel[0],x,y,100,100];
      return cel.map((value,index)=>index>0&&index<5?Math.round(value+(to[index]-value)*part):value);
    }));
  }
}
/** How many of a Substitute's frames its user takes to shrink out of sight. */
const MAKES_ROOM=4;
/**
 * Keep of a Substitute's clip only its user going out of sight. The rest of it
 * drops a doll and takes it away again; here the doll that lands stays, so it
 * is the battler's to show (see `Battler.raiseDoll`).
 *
 * @param {any} clip changed in place
 */
function makeRoom(clip) {
  clip.frames=clip.frames.slice(0,MAKES_ROOM).map((frame)=>frame.filter((cel)=>cel[0]<0));
  clip.events=clip.events.filter((event)=>event[0]<MAKES_ROOM);
}
/**
 * Clips that lay one picture over the whole screen out of cels: a Fissure's
 * ground, which cracks open under the target, and the wash a Luster Purge and
 * a Searing Shot throw over everything, one piece repeated. They were drawn
 * for the 512×288 battle area the animations were made on, where the field
 * here stands for 512×320, so the picture stopped short — a strip of the
 * battleground showing under it — and its two rows of pieces overlapped, a
 * brighter band across the screen wherever the wash was faint. Played from
 * the far side, each piece went to its mirrored place without being turned
 * round itself, so a Fissure's ground came apart into blocks with a gap
 * through them. Every cel these clips fix to the screen is a piece of it.
 */
const WHOLE_SCREEN=['fissure','luster-purge','searing-shot'];
/** How tall the screen was that the whole-screen pictures were drawn for. */
const DRAWN_HEIGHT=288;
/**
 * Spread a whole-screen clip's pieces down to fill the field, and mark it to
 * be turned round whole on the far side (see `drawCells`).
 *
 * @param {any} clip changed in place
 */
export function fillScreen(clip) {
  clip.wholeScreen=true;
  for(const frame of clip.frames)for(const cel of frame){
    if(cel[0]>=0&&cel[10]===4)cel[2]=Math.round(cel[2]*320/DRAWN_HEIGHT);
  }
}
/** The sheet a move's animation is drawn from, once the catalogue is in. */
export const sheetOf=(move)=>ready.then(()=>clipsOf(move)?.normal?.sheet).then((sheet)=>{
  if(!sheet)throw new Error('No animation sheet for '+move);
  return ROOT+sheet;
});
const clipsOf=(move)=>catalogue[move]??catalogue[BORROWED[move]];

function image(file) {
  if (!file) return null;
  if(!images.has(file)) {
    const resource=new Image();
    resource.src=url('assets',ROOMS[file]??ROOT+file);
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
    if(event[1]===0)audio.preloadEffect(event[2]);
    else image(event[2]);
  }
}
export function preloadMoveAnimations(pokemon,audio) {
  void ready.then(()=>{
    for(const p of pokemon) {
      for(const {move} of p?.moves??[]) {
        for(const clip of Object.values(clipsOf(move)??{}))warm(clip,audio);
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
    // A layer left up when the last frame is drawn — a fade that runs past
    // the end, or a picture held to the last — is let go over a few frames
    // more rather than cut off with the rest.
    this.tail=tailOf(clip);
    this.duration=(clip.frames.length+this.tail)*this.frameMs;
    this.elapsed=0;
    this.active=true;
    this.audio=audio;
    /** Whether it opens with its user still out of sight, and shows it coming back. */
    this.bringsBack=false;
    /** The battler a charge turn's animation takes out of sight — up on a Fly — which stays so after it. @type {any} */
    this.leaver=null;
    /** Called once, as it stops. @type {(()=>void)|null} */
    this.onStop=null;
    /** The two layers, as Essentials keeps them: a picture, and a plain colour for when there is none. */
    this.layers=[0,1].map(()=>({file:null,ox:0,oy:0,opacity:0,color:[0,0,0,0],plane:{opacity:0,color:[0,0,0,255]},old:null}));
    this.timingFrame=-1;
    this.backOnTop=this.hidesBehind();
    warm(clip,audio);
    this.update(0);
  }
  /**
   * @param {string} [variant] a clip the move has beside its ordinary one: a
   *   Weather Ball's for the weather, a Future Sight coming down
   *   (`landing`). A move without it plays the ordinary one.
   */
  static start(move,side,charging,player,foe,playerSpot,foeSpot,audio,self=false,variant='') {
    const variants=clipsOf(move);
    if(!variants)return null;
    const opp=side==='foe';
    const kind=charging?'charge':variant&&variants[variant]?variant:'normal';
    const farSide=kind==='normal'?'opponent':kind+'Opponent';
    const dedicated=opp && Boolean(variants[farSide]) && !WRONG_SIDE.has(move+' '+farSide);
    const clip=variants[dedicated?farSide:kind];
    if(!clip)return null;
    const reverse=opp&&!dedicated;
    const user=reverse?foe:player, target=reverse?player:foe;
    const us=reverse?foeSpot:playerSpot, them=reverse?playerSpot:foeSpot;
    const actor=opp?foe:player;
    if(self) {
      const spot=opp?foeSpot:playerSpot;
      return new MoveAnimation(clip,actor,actor,spot,spot,audio);
    }
    const animation=new MoveAnimation(clip,user,target,us,them,audio);
    // A clip made for the far side has the one using the move in second place.
    const hidden=(frame)=>frame.find((cel)=>cel[0]===(dedicated?-2:-1))?.[7]===0;
    animation.bringsBack=!charging&&hidden(clip.frames[0]);
    if(charging&&hidden(clip.frames[clip.frames.length-1]))animation.leaver=actor;
    return animation;
  }
  get frameNumber(){return Math.min(this.clip.frames.length+this.tail-1,Math.floor(this.elapsed/this.frameMs));}
  /** The cels of this frame: none once the clip's own frames are over. */
  get frame(){return this.clip.frames[this.frameNumber]??[];}
  /** How much of a layer is left in the frames after the clip's last. */
  get layerFade(){
    const over=this.elapsed/this.frameMs-this.clip.frames.length;
    return over<=0?1:Math.max(0,1-over/Math.max(1,this.tail));
  }
  stop(){
    if(!this.active)return;
    this.active=false;
    this.leaver?.vanish();
    this.onStop?.();
  }
  update(delta) {
    if(!this.active)return;
    this.elapsed+=delta;
    if(this.elapsed>=this.duration){this.stop();return;}
    // Frame by frame, as the animations were played: a frame skipped to keep
    // time still runs its sounds, its layer changes and its share of every
    // fade and slide, so each one ends exactly where it was made to.
    while(this.timingFrame<this.frameNumber)this.playTiming(++this.timingFrame);
  }
  /**
   * One frame of the timings, after Essentials' `playTiming`: first every
   * slide, fade and recolour under way moves on, then whatever this frame
   * starts — a sound, a picture put up or taken down, or a new slide, which
   * measures from where the layer stands now.
   *
   * @param {number} frame
   */
  playTiming(frame) {
    const events=this.clip.events;
    for(const event of events){
      const [at,type,,opacity,x,y,duration,red,green,blue,alpha]=event;
      if(type!==2&&type!==4)continue;
      if(!duration||duration<=0||at+duration<frame||at>=frame)continue;
      const layer=this.layers[type===4?1:0],old=layer.old;
      if(!old)continue;
      const fraction=(frame-at)/duration;
      const toward=(from,to)=>to==null?from:from+(to-from)*fraction;
      const color=[toward(old.color[0],red),toward(old.color[1],green),toward(old.color[2],blue),toward(old.color[3],alpha)];
      if(!layer.file){
        if(opacity!=null)layer.plane.opacity=toward(old.opacity,opacity);
        layer.plane.color=color;
      } else {
        // As the original has it: a slide measures from where the picture
        // was put up, so one put up at y -100 and slid "to" 420 ends at 220.
        if(x!=null)layer.ox=old.ox-(x-old.ox)*fraction;
        if(y!=null)layer.oy=old.oy-(y-old.oy)*fraction;
        if(opacity!=null)layer.opacity=toward(old.opacity,opacity);
        layer.color=color;
      }
    }
    for(const event of events){
      if(event[0]!==frame)continue;
      const [,type,file,opacity,x,y,,red,green,blue,alpha]=event;
      if(type===0){
        this.audio.playEffect(file,{volume:opacity/100,rate:x/100,seconds:(this.duration-this.elapsed)/1000+RING_S,active:()=>this.active});
        continue;
      }
      const layer=this.layers[type>=3?1:0];
      if(type===1||type===3){
        if(file){
          layer.file=file;
          layer.ox=-(x??0);
          layer.oy=-(y??0);
          layer.color=[red??0,green??0,blue??0,alpha??0];
          layer.opacity=opacity??0;
          layer.plane.opacity=0;
        } else {
          layer.file=null;
          layer.opacity=0;
          layer.plane.color=[red??0,green??0,blue??0,alpha??0];
          layer.plane.opacity=opacity??0;
        }
      } else {
        layer.old=layer.file
          ? {ox:layer.ox,oy:layer.oy,opacity:layer.opacity,color:[...layer.color]}
          : {ox:0,oy:0,opacity:layer.plane.opacity,color:[...layer.plane.color]};
      }
    }
  }
  /**
   * A layer behind the battlers (0) or over everything (1): a picture, or a
   * plain colour across the screen.
   *
   * The picture is a plane, as the animations were made for: at its own
   * size, in the same measure as the cels, repeating in every direction.
   * Sliding it — an Earthquake shakes the ground by half a screen and back —
   * never uncovers the field behind it, and a picture taller than the screen
   * — a Muddy Water's wave with the mud behind it, sliding down onto the
   * companion — runs through in order rather than squeezed into one screen
   * and repeated. Its colour tints the picture itself, as far as the colour's
   * alpha says; the plain colour's alpha and the layer's opacity both thin it.
   */
  drawLayer(ctx,index) {
    if(!this.active)return;
    const layer=this.layers[index];
    ctx.save();
    const plane=layer.plane,fade=this.layerFade;
    const strength=(plane.color[3]/255)*(plane.opacity/255)*fade;
    if(!layer.file&&strength>0){
      ctx.globalAlpha=Math.min(1,strength);
      ctx.fillStyle=rgb(plane.color);
      ctx.fillRect(0,0,FIELD_WIDTH,FIELD_HEIGHT);
    }
    const art=image(layer.file);
    if(art&&layer.opacity>0&&ROOMS[layer.file]){
      ctx.globalAlpha=Math.min(1,layer.opacity/255)*fade;
      ctx.drawImage(art,0,0,FIELD_WIDTH,FIELD_HEIGHT);
    } else if(art&&layer.opacity>0){
      const width=Math.max(1,Math.round(art.naturalWidth*X_SCALE)),height=Math.max(1,Math.round(art.naturalHeight*Y_SCALE));
      const picture=tinted(art,width,height,layer.color);
      ctx.globalAlpha=Math.min(1,layer.opacity/255)*fade;
      const x=Math.round(-layer.ox*X_SCALE),y=Math.round(-layer.oy*Y_SCALE);
      const left=((x%width)+width)%width-width;
      const top=((y%height)+height)%height-height;
      for(let tx=left;tx<FIELD_WIDTH;tx+=width)for(let ty=top;ty<FIELD_HEIGHT;ty+=height)ctx.drawImage(picture,tx,ty,width,height);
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
  /**
   * Where a cel goes among the battlers, after Essentials' priorities: 0 is
   * behind everything, 2 just behind the Pokémon it is focused on, 3 just in
   * front of it, and the rest in front of everything. Focused on the screen,
   * or on the line between the two, "just behind" is behind both and "just in
   * front" in front of both.
   *
   * @returns {{pass: 'back'|'front'|'behind'|'above', actor?: any}}
   */
  placeOf(cel) {
    const priority=cel[9],focus=cel[10];
    const actor=focus===1?this.second:focus===2?this.first:null;
    if(priority===0)return {pass:this.backOnTop?'front':'back'};
    if(priority===2)return actor?{pass:'behind',actor}:{pass:'back'};
    if(priority===3)return actor?{pass:'above',actor}:{pass:'front'};
    return {pass:'front'};
  }
  /**
   * Whether this clip's "behind everything" cels would sit behind a battler's
   * body and be lost there. The animations were drawn for small sprites
   * standing apart; here a Pokémon fills more of the screen, and a Light
   * Screen's wall or a Kinesis spoon put behind it would hardly be seen. When
   * most of them land on a battler, they are drawn over the battlers instead;
   * a Growl's rings, out in the open, stay behind.
   */
  hidesBehind() {
    const boxes=[this.first,this.second].filter(Boolean).map((actor)=>{
      const w=(actor.sprite?.width??0)*(actor.scale??1),h=(actor.sprite?.height??0)*(actor.scale??1);
      return {left:actor.x-w/2,right:actor.x+w/2,top:actor.y-h,bottom:actor.y};
    });
    if(!boxes.length)return false;
    let back=0,covered=0;
    for(const frame of this.clip.frames)for(const cel of frame){
      if(cel[0]<0||cel[9]!==0||cel[7]<=0)continue;
      back++;
      const {x,y}=this.point(cel);
      if(boxes.some((b)=>x>=b.left&&x<=b.right&&y>=b.top&&y<=b.bottom))covered++;
    }
    return back>0&&covered/back>0.5;
  }
  /**
   * A battler with the cels that hug it: those just behind it, the battler
   * as the animation moves it, and those just in front.
   */
  drawBattler(ctx,actor) {
    if(!actor)return;
    this.drawCells(ctx,'behind',actor);
    this.drawActor(ctx,actor);
    this.drawCells(ctx,'above',actor);
  }
  drawActor(ctx,actor) {
    if(!actor)return;
    if(!this.active || (actor!==this.first && actor!==this.second)){actor.draw(ctx);return;}
    const slot=actor===this.first?-1:-2;
    const cel=this.frame.find(c=>c[0]===slot);
    if(!cel){actor.draw(ctx);return;}
    const {x,y}=this.point(cel);
    const at=origin(actor,{x,y});
    /** @param {CanvasRenderingContext2D} paint */
    const place=(paint)=>{
      paint.translate(x,y);
      paint.rotate(-cel[5]*Math.PI/180);
      paint.scale(cel[3]/100*(cel[6]?-1:1),cel[4]/100);
      paint.translate(-at.x,-at.y);
      actor.draw(paint);
    };
    ctx.save();
    if(cel[11]||cel[12]){
      // Recoloured, as a Darkest Lariat reddens its user: the battler is
      // painted apart, coloured there, and laid down as it would have been.
      const canvas=ctx.canvas,transform=ctx.getTransform();
      const base=scratch(0,canvas.width,canvas.height);
      base.setTransform(transform);
      place(base);
      const picture=recoloured(base.canvas,canvas.width,canvas.height,cel[11],cel[12],work(canvas.width,canvas.height));
      ctx.setTransform(1,0,0,1,0,0);
      ctx.globalAlpha=Math.max(0,Math.min(1,cel[7]/255));
      blendInto(ctx,cel[8]);
      ctx.drawImage(picture,0,0);
    } else {
      ctx.globalAlpha=Math.max(0,Math.min(1,cel[7]/255));
      blendInto(ctx,cel[8]);
      place(ctx);
    }
    ctx.restore();
  }
  /**
   * @param {CanvasRenderingContext2D} ctx
   * @param {'back'|'front'|'behind'|'above'} pass
   * @param {any} [actor] for 'behind' and 'above', the battler they hug
   */
  drawCells(ctx,pass,actor=null) {
    if(!this.active)return;
    const sheet=image(this.clip.sheet);
    if(!sheet)return;
    for(const cel of this.frame){
      if(cel[0]<0)continue;
      const place=this.placeOf(cel);
      if(place.pass!==pass||(place.actor&&place.actor!==actor))continue;
      const [pattern,,,zx,zy,angle,flip,opacity,blend]=cel;
      const sx=(pattern%5)*CELL_SIZE,sy=Math.floor(pattern/5)*CELL_SIZE;
      if(sx+CELL_SIZE>sheet.naturalWidth||sy+CELL_SIZE>sheet.naturalHeight)continue;
      const {x,y}=this.point(cel);
      const coloured=cel[11]||cel[12]?cellIn(sheet,this.clip.sheet,pattern,this.clip.hue,cel[11],cel[12]):null;
      ctx.save();
      ctx.globalAlpha=Math.max(0,Math.min(1,opacity/255));
      blendInto(ctx,blend,coloured?0:this.clip.hue);
      ctx.translate(Math.round(x),Math.round(y));
      ctx.rotate(-angle*Math.PI/180);
      const turned=cel[10]===3||(cel[10]===4&&this.clip.wholeScreen);
      const mirror=Boolean(flip)!==(this.direction<0&&turned);
      ctx.scale(zx/100*X_SCALE*(mirror?-1:1),zy/100*X_SCALE);
      if(coloured)ctx.drawImage(coloured,-CELL_SIZE/2,-CELL_SIZE/2,CELL_SIZE,CELL_SIZE);
      else ctx.drawImage(sheet,sx,sy,CELL_SIZE,CELL_SIZE,-CELL_SIZE/2,-CELL_SIZE/2,CELL_SIZE,CELL_SIZE);
      ctx.restore();
    }
  }
}

/**
 * The frames a clip's layers are given after its last: as many as a slide or
 * fade still under way needs to finish, and a few to let go of whatever is
 * still up — none for a clip without layers.
 *
 * @param {any} clip
 */
function tailOf(clip){
  const n=clip.frames.length;
  let tail=0,layered=false;
  for(const [at,type,,,,,duration] of clip.events){
    if(type===0)continue;
    layered=true;
    const end=type%2===0?at+(duration??0):at;
    tail=Math.max(tail,end-(n-1));
  }
  return layered?Math.min(12,tail+4):0;
}

/** @param {number[]} color */
function rgb(color){return 'rgb('+color.slice(0,3).map((v)=>Math.round(Math.max(0,Math.min(255,v)))).join(',')+')';}

/**
 * How a cel or a battler lands on what is under it, as the animations' three
 * blend types: normal, added, and subtracted. A canvas cannot subtract, so the
 * picture is turned negative and multiplied in — under it is darkened by as
 * much as the picture is bright, which is what subtracting it does, near
 * enough.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} blend
 * @param {number} [hue]
 */
function blendInto(ctx,blend,hue=0){
  const filters=[];
  if(hue)filters.push('hue-rotate('+hue+'deg)');
  if(blend===1)ctx.globalCompositeOperation='lighter';
  else if(blend===2){ctx.globalCompositeOperation='multiply';filters.push('invert(1)');}
  if(filters.length)ctx.filter=filters.join(' ');
}

/** The one picture tinted last, kept while its tint holds. */
let tint={art:null,key:'',canvas:/** @type {HTMLCanvasElement|null} */ (null)};

/**
 * A layer's picture at the size it is drawn, with its colour laid over it as
 * far as the colour's alpha says — a picture tinted wholly red at 255.
 *
 * @param {HTMLImageElement} art
 * @param {number} width
 * @param {number} height
 * @param {number[]} color
 * @returns {CanvasImageSource}
 */
function tinted(art,width,height,color){
  const strength=Math.max(0,Math.min(1,color[3]/255));
  if(strength<=0)return art;
  const key=width+'x'+height+'|'+color.map(Math.round).join(',');
  if(tint.art===art&&tint.key===key&&tint.canvas)return tint.canvas;
  const canvas=tint.canvas??document.createElement('canvas');
  canvas.width=width;canvas.height=height;
  const paint=/** @type {CanvasRenderingContext2D} */ (canvas.getContext('2d'));
  paint.imageSmoothingEnabled=false;
  paint.globalCompositeOperation='copy';
  paint.drawImage(art,0,0,width,height);
  paint.globalCompositeOperation='source-atop';
  paint.globalAlpha=strength;
  paint.fillStyle=rgb(color);
  paint.fillRect(0,0,width,height);
  tint={art,key,canvas};
  return canvas;
}

/** Canvases kept to paint on, so none is made anew each frame. */
const scratches=/** @type {CanvasRenderingContext2D[]} */ ([]);

/**
 * A cleared scratch canvas of the size asked.
 *
 * @param {number} slot
 * @param {number} width
 * @param {number} height
 */
function scratch(slot,width,height){
  let paint=scratches[slot];
  if(!paint){
    paint=/** @type {CanvasRenderingContext2D} */ (document.createElement('canvas').getContext('2d'));
    scratches[slot]=paint;
  }
  if(paint.canvas.width!==width||paint.canvas.height!==height){paint.canvas.width=width;paint.canvas.height=height;}
  paint.setTransform(1,0,0,1,0,0);
  paint.globalAlpha=1;
  paint.globalCompositeOperation='source-over';
  paint.filter='none';
  paint.imageSmoothingEnabled=false;
  paint.clearRect(0,0,width,height);
  return paint;
}
const work=(width,height)=>scratch(1,width,height);

/** Cels already coloured, by sheet, cell, hue, colour and tone. */
const colouredCells=new Map();

/**
 * One cell of a sheet with its colour and tone laid on, kept for the frames
 * that draw it again.
 *
 * @param {HTMLImageElement} sheet
 * @param {string} file
 * @param {number} pattern
 * @param {number} hue
 * @param {number[]|0} colour
 * @param {number[]} [tone]
 */
function cellIn(sheet,file,pattern,hue,colour,tone){
  const step=(v)=>Math.round(v/4)*4;
  const key=file+'|'+pattern+'|'+hue+'|'+(colour?colour.map(step).join(','):'')+'|'+(tone?tone.map(step).join(','):'');
  let canvas=colouredCells.get(key);
  if(canvas)return canvas;
  const base=scratch(2,CELL_SIZE,CELL_SIZE);
  if(hue)base.filter='hue-rotate('+hue+'deg)';
  base.drawImage(sheet,(pattern%5)*CELL_SIZE,Math.floor(pattern/5)*CELL_SIZE,CELL_SIZE,CELL_SIZE,0,0,CELL_SIZE,CELL_SIZE);
  const paint=/** @type {CanvasRenderingContext2D} */ (document.createElement('canvas').getContext('2d'));
  paint.canvas.width=CELL_SIZE;paint.canvas.height=CELL_SIZE;
  canvas=/** @type {HTMLCanvasElement} */ (recoloured(base.canvas,CELL_SIZE,CELL_SIZE,colour,tone,paint));
  if(colouredCells.size>=96)colouredCells.delete(colouredCells.keys().next().value);
  colouredCells.set(key,canvas);
  return canvas;
}

/**
 * A picture with a cel's tone and colour laid on, as the animations' sprites
 * took them: first greyed as far as the tone's grey says, then each channel
 * raised or lowered by the tone, then the colour laid over as far as its
 * alpha says. Nothing outside the picture's own shape is touched.
 *
 * @param {CanvasImageSource} picture
 * @param {number} width
 * @param {number} height
 * @param {number[]|0|undefined} colour red, green, blue, alpha
 * @param {number[]|undefined} tone red, green, blue (each -255 to 255), grey
 * @param {CanvasRenderingContext2D} paint where to paint it, cleared
 */
function recoloured(picture,width,height,colour,tone,paint){
  paint.imageSmoothingEnabled=false;
  paint.globalCompositeOperation='source-over';
  if(tone?.[3])paint.filter='grayscale('+Math.min(1,tone[3]/255)+')';
  paint.drawImage(picture,0,0,width,height);
  paint.filter='none';
  if(tone){
    const lower=tone.slice(0,3).map((v)=>Math.max(0,-v)),raise=tone.slice(0,3).map((v)=>Math.max(0,v));
    if(lower.some(Boolean)){
      // Lowering a channel is raising it on the negative: turn the picture
      // over, add, and turn it back.
      paint.globalCompositeOperation='difference';
      paint.fillStyle='#fff';
      paint.fillRect(0,0,width,height);
      paint.globalCompositeOperation='lighter';
      paint.fillStyle=rgb(lower);
      paint.fillRect(0,0,width,height);
      paint.globalCompositeOperation='difference';
      paint.fillStyle='#fff';
      paint.fillRect(0,0,width,height);
    }
    if(raise.some(Boolean)){
      paint.globalCompositeOperation='lighter';
      paint.fillStyle=rgb(raise);
      paint.fillRect(0,0,width,height);
    }
    // Back to the picture's own shape.
    paint.globalCompositeOperation='destination-in';
    paint.drawImage(picture,0,0,width,height);
  }
  if(colour&&colour[3]>0){
    paint.globalCompositeOperation='source-atop';
    paint.globalAlpha=Math.min(1,colour[3]/255);
    paint.fillStyle=rgb(colour);
    paint.fillRect(0,0,width,height);
    paint.globalAlpha=1;
  }
  paint.globalCompositeOperation='source-over';
  return paint.canvas;
}
