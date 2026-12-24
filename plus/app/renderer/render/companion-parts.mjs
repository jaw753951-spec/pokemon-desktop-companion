// Wings the body shapes do not tell: a Charizard is filed as upright and a
// Salamence as four-legged. Battles go by this list alone.
const WINGED_SPECIES = new Set([
  6, 12, 15, 16, 17, 18, 21, 22, 41, 42, 83, 123, 142, 144, 145, 146, 149,
  163, 164, 165, 166, 169, 176, 177, 178, 198, 207, 212, 225, 227, 249, 250,
  267, 269, 276, 277, 278, 279, 284, 291, 292, 329, 330, 333, 334, 357, 373,
  380, 381, 396, 397, 398, 414, 415, 416, 430, 441, 468, 469, 472,
  519, 520, 521, 527, 528, 561, 566, 567, 580, 581, 587, 627, 628, 629, 630,
  635, 637, 643, 644, 646, 661, 662, 663, 666, 701, 714, 715, 717,
  722, 723, 724, 731, 732, 733, 741, 742, 743, 821, 822, 823, 845, 873,
  931, 940, 941, 962, 973, 988, 993, 1005,
]);
const WIDE_WINGS = new Set([12, 15, 165, 166, 267, 269, 284, 414, 415, 416, 637, 666, 873]);
/** Filed with the winged, and with none to beat: Kricketune, Sirfetch'd, Kleavor and a Galarian Farfetch'd. */
const WINGLESS = new Set([402, 865, 900, 10166]);
// Each outline is measured as a percentage of the sprite size.
const BACK_WING = [[64, 38], [68, 19], [93, 8], [100, 12], [100, 60], [88, 65], [72, 57], [64, 51]];
const FRONT_WING = [[35, 39], [29, 22], [9, 9], [0, 16], [0, 60], [13, 64], [31, 55], [35, 49]];
const PARTS = {
  'charizard-x': [
    { points: [[57,39],[55,29],[58,20],[70,10],[91,4],[100,7],[100,38],[87,40],[83,48],[76,54],[66,51],[58,46]], joint: 58, amplitude: 1 },
  ],
  'charizard-y': [
    { points: [[34,46],[30,31],[34,14],[31,9],[21,12],[10,24],[2,40],[0,59],[4,75],[10,70],[19,54]], joint: 33, amplitude: 0.8 },
    { points: [[68,42],[70,28],[72,10],[78,12],[89,23],[100,34],[100,74],[93,75],[88,59],[80,47]], joint: 69, amplitude: 1 },
  ],
  'rayquaza-ribbons': [
    { points: [[0,0],[80,0],[80,11],[76,19],[68,20],[64,15],[56,12],[49,11],[44,16],[36,16],[32,14],[22,16],[11,13],[5,16],[4,39],[0,42]], joint: 5, amplitude: 0.78, topPivot: 34 },
    { points: [[77,10],[94,9],[100,14],[100,36],[95,37],[87,28],[81,27],[80,23],[83,18]], joint: 81, amplitude: -0.86 },
    { points: [[76,42],[88,36],[100,41],[100,57],[96,61],[91,54],[83,52]], joint: 80, amplitude: 0.85 },
  ],
  'wing-single': [{ points: BACK_WING, joint: 65, amplitude: 0.74 }],
  'wing-pair': [
    { points: FRONT_WING, joint: 35, amplitude: 0.76 },
    { points: BACK_WING, joint: 65, amplitude: 0.76 },
  ],
};

/**
 * Which moving parts a Pokémon's picture has.
 *
 * @param {{speciesId?: number, forme?: string|null}} [pokemon]
 * @param {string|null} [bodyShape]
 */
export function fieldArticulation({ speciesId, forme } = {}, bodyShape) {
  if (forme === 'charizard-mega-x') return 'charizard-x';
  if (forme === 'charizard-mega-y') return 'charizard-y';
  if (forme === 'rayquaza-mega') return 'rayquaza-ribbons';
  if (WIDE_WINGS.has(speciesId)) return 'wing-pair';
  if (WINGED_SPECIES.has(speciesId)) return 'wing-single';
  if (WINGLESS.has(speciesId)) return 'tail';
  if (bodyShape === 'bug-wings') return 'wing-pair';
  if (bodyShape === 'wings' || ['pinsir-mega', 'tornadus-therian', 'necrozma-ultra', 'roaring-moon-mega'].includes(forme)) {
    return 'wing-single';
  }
  return 'tail';
}

const CACHE = new WeakMap();
const PHASES = [0.11, -0.10, -0.045, 0.13];
const TAIL_PHASES = [-0.10, -0.04, 0.12, 0.05];

function surface(width, height) {
  const canvas = typeof OffscreenCanvas === 'function' ? new OffscreenCanvas(width, height) : globalThis.document?.createElement('canvas');
  if (!canvas) return null;
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

function analyze(sprite) {
  const { image, width, height } = sprite;
  if (!image || !width || !height) return null;
  let slots = CACHE.get(image);
  if (!slots) CACHE.set(image, slots = new Map());
  const key = width + ':' + height;
  if (slots.has(key)) return slots.get(key);
  const canvas = surface(width, height);
  const context = canvas?.getContext?.('2d', { willReadFrequently: true });
  if (!context?.getImageData) return null;
  try {
    context.drawImage(image, 0, 0, width, height, 0, 0, width, height);
    const pixels = context.getImageData(0, 0, width, height).data;
    let left=width, right=-1, top=height, bottom=-1;
    for (let y=0; y<height; y++) for (let x=0; x<width; x++) {
      if (pixels[(y*width+x)*4+3]<48) continue;
      left=Math.min(left,x); right=Math.max(right,x); top=Math.min(top,y); bottom=Math.max(bottom,y);
    }
    if (right<left) { slots.set(key,null); return null; }
    const columns=[];
    for (let y=bottom; y>bottom-Math.max(3,(bottom-top)*0.16) && y>=0; y--) {
      for (let x=left; x<=right; x++) if(pixels[(y*width+x)*4+3]>=96) columns.push(x);
    }
    columns.sort((a,b)=>a-b);
    const low=columns[Math.floor(columns.length*.14)] ?? left;
    const high=columns[Math.floor(columns.length*.86)] ?? right;
    const span=right-left+1;
    const footprint={
      width:Math.max(span*.27,Math.min(span*.66, high-low+4)),
      center:(low+high+1-width)/2,
      visualCenter:(left+right+1-width)/2,
      gap:Math.min(height*.18,height-bottom-1),
    };
    const data={ pixels, bounds:{left,right,top,bottom}, footprint, frames:new Map(), fields:new Map() };
    slots.set(key,data);
    return data;
  } catch {
    slots.set(key,null);
    return null;
  }
}

export function spriteFootprint(sprite) {
  return analyze(sprite)?.footprint ?? { width:sprite.width*.54,center:0,visualCenter:0,gap:0 };
}

export function walkerShadowWidth(sprite, footprint) {
  return footprint.width + (sprite.width - footprint.width) * 0.20;
}

function segmentDistanceSquared(x, y, startX, startY, edgeX, edgeY) {
  const relativeX = x - startX;
  const relativeY = y - startY;
  const lengthSquared = edgeX * edgeX + edgeY * edgeY;
  if (lengthSquared === 0) return relativeX ** 2 + relativeY ** 2;
  const projection = (relativeX * edgeX + relativeY * edgeY) / lengthSquared;
  const along = Math.max(0, Math.min(1, projection));
  return (relativeX - along * edgeX) ** 2 + (relativeY - along * edgeY) ** 2;
}

function edgeWeight(points, x, y) {
  let inside = false;
  let nearestSquared = Infinity;
  for (let index = 0; index < points.length; index++) {
    const [startX, startY] = points[(index + points.length - 1) % points.length];
    const [endX, endY] = points[index];
    const edgeX = endX - startX;
    const edgeY = endY - startY;
    if ((startY > y) !== (endY > y) && x < edgeX * (y - startY) / edgeY + startX) {
      inside = !inside;
    }
    const distanceSquared = segmentDistanceSquared(x, y, startX, startY, edgeX, edgeY);
    nearestSquared = Math.min(nearestSquared, distanceSquared);
  }
  const direction = inside ? 1 : -1;
  const weight = Math.max(0, Math.min(1, 0.5 + direction * Math.sqrt(nearestSquared) / 16));
  return weight * weight * (3 - 2 * weight);
}

function stretchBands(sprite, rig, analysis, flipped) {
  const {width,height}=sprite;
  const key=rig+':'+flipped;
  if(analysis.fields.has(key)) return analysis.fields.get(key);
  const {left,right,top,bottom}=analysis.bounds;
  const tailBounds=[
    [61,48],[77,43],[100,52],[100,94],[88,100],[68,89],[60,75],
  ];
  const parts=[...(PARTS[rig]??[]),{
    points:tailBounds,joint:63,amplitude:0.9,tail:true,
  }];
  const regions=parts.map(part=>{
    const generic=rig.startsWith('wing-')||part.tail;
    const points=part.points.map(([x,y])=>[
      generic ? left+(flipped?100-x:x)*(right-left+1)/100 : x*width/100,
      generic ? top+y*(bottom-top+1)/100 : y*height/100,
    ]);
    const pivot=generic ? left+(flipped?100-part.joint:part.joint)*(right-left+1)/100 : width*part.joint/100;
    return { ...part,points,pivot,minX:Math.min(...points.map(p=>p[0]))-8,maxX:Math.max(...points.map(p=>p[0]))+8,
      minY:Math.min(...points.map(p=>p[1]))-8,maxY:Math.max(...points.map(p=>p[1]))+8 };
  });
  const wing=new Float32Array(width*(height+1)), tail=new Float32Array(wing.length), ribbon=new Float32Array(wing.length);
  for(let y=0;y<=height;y++) for(let x=0;x<width;x++){
    const index=y*width+x;
    for(const part of regions){
      if(x<part.minX||x>part.maxX||y<part.minY||y>part.maxY) continue;
      const weight=edgeWeight(part.points,x+0.5,y);
      if(part.topPivot) ribbon[index]+=weight*(part.topPivot*height/100-y);
      else if(part.tail) tail[index]+=weight*(x-part.pivot)*part.amplitude;
      else wing[index]+=weight*(x-part.pivot)*part.amplitude;
    }
  }
  const fields={wing,tail,ribbon};
  analysis.fields.set(key,fields);
  return fields;
}

// Leave room above and below the sprite so the moving tips do not get clipped.
export function articulateSprite(sprite, rig, index, interpolate = false, strength = 1) {
  if(!rig||sprite.frames>1||sprite.width<8||sprite.height<8) return sprite;
  const data=analyze(sprite);
  if(!data) return sprite;
  const {width,height}=sprite;
  const flipped=sprite.facing==='right' && (rig.startsWith('wing-')||rig==='tail');
  const pose=((index%4)+4)%4;
  const key=[rig,flipped,pose,strength].join(':');
  if(data.frames.has(key)) return data.frames.get(key);
  const padY=Math.max(4,Math.ceil(width*.24+height*.05));
  const canvas=surface(width,height+2*padY);
  const context=canvas?.getContext?.('2d');
  if(!context?.createImageData) return sprite;
  const output=context.createImageData(width,canvas.height);
  const {wing,tail,ribbon}=stretchBands(sprite,rig,data,flipped);
  const at = Math.floor(pose);
  const blend = values => interpolate
    ? values[at] + (values[(at + 1) % 4] - values[at]) * (pose - at)
    : values[at];
  const wingAmount=blend(PHASES)*strength, tailAmount=blend(TAIL_PHASES)*strength;
  const ribbonAmount=blend([0.02,0.16,0.09,0]);
  let firstInk = canvas.height;
  let lastInk = -1;
  const displacement = index => wing[index] * wingAmount + tail[index] * tailAmount + ribbon[index] * ribbonAmount;
  for (let column = 0; column < width; column++) {
    let previousEdge = padY + displacement(column);
    for (let sourceRow = 0; sourceRow < height; sourceRow++) {
      const nextEdgeIndex = (sourceRow + 1) * width + column;
      const sourcePixel = (sourceRow * width + column) * 4;
      const opaque = data.pixels[sourcePixel + 3] !== 0;
      const minimumHeight = opaque ? 1 : 0.4;
      const desiredEdge = padY + sourceRow + 1 + displacement(nextEdgeIndex);
      const nextEdge = Math.max(previousEdge + minimumHeight, desiredEdge);
      const firstRow = Math.max(0, Math.ceil(previousEdge - 0.5));
      const endRow = Math.min(canvas.height, Math.ceil(nextEdge - 0.5));
      if (opaque) {
        for (let row = firstRow; row < endRow; row++) {
          firstInk = Math.min(firstInk, row);
          lastInk = Math.max(lastInk, row);
          const targetPixel = (row * width + column) * 4;
          for (let channel = 0; channel < 4; channel++) {
            output.data[targetPixel + channel] = data.pixels[sourcePixel + channel];
          }
        }
      }
      previousEdge = nextEdge;
    }
  }
  context.putImageData(output,0,0);
  const frame={image:canvas,width,height,padY,
    overhangAbove:Math.max(0,padY-firstInk),overhangBelow:Math.max(0,lastInk-(padY+height-1))};
  data.frames.set(key,frame);
  return frame;
}

// Include the padding when drawing the top or bottom band.
export function drawMotionBand(context, sprite, sx, sy, sw, sh, x, y, width, height) {
  if (!(sw>0 && sh>0 && width>0 && height>0)) return;
  const pad=sprite.padY??0;
  const above=sy===0?pad:0;
  const below=sy+sh===sprite.height?pad:0;
  const scale=height/sh;
  context.drawImage(sprite.image,sx,sy+pad-above,sw,sh+above+below,x,y-above*scale,width,height+(above+below)*scale);
}

export function portraitOverhang(sprite, articulation) {
  let above=0,below=0;
  for(let index=0;index<4;index++){
    const frame=articulateSprite(sprite,articulation,index);
    above=Math.max(above,frame.overhangAbove??0);
    below=Math.max(below,frame.overhangBelow??0);
  }
  return {above,below};
}
