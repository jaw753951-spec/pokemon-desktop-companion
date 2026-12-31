/**
 * A camera over a 1920x1080 take for an upright reel: each frame of the
 * 1080x1920 picture looks at a part of the take, its middle and its width
 * eased from one setting to the next, sampled a pixel at a time so a slow
 * move never steps. Around the take is its own picture blurred and darkened,
 * or black; a pointer can be drawn on it, moving to what is pressed and
 * rippling as it is. Used by `update-reel.mjs`. Nothing here ships.
 */
import { spawn } from 'node:child_process';

const IN_W = 1920;
const IN_H = 1080;
const OUT_W = 1080;
const OUT_H = 1920;
const FPS = 60;

/** Ease in and out between two settings. */
const ease = (p) => 0.5 - 0.5 * Math.cos(Math.PI * Math.min(1, Math.max(0, p)));

/**
 * Values over time from keys `[{ t, ...values }]`, eased from each to the
 * next; a key with `cut` is jumped to. Before the first and after the last
 * they hold.
 */
export function track(keys) {
  const sorted = [...keys].sort((a, b) => a.t - b.t);
  return (t) => {
    if (t <= sorted[0].t) return sorted[0];
    for (let i = 1; i < sorted.length; i++) {
      const [from, to] = [sorted[i - 1], sorted[i]];
      if (t > to.t) continue;
      if (to.cut) return from;
      const p = (to.curve ?? ease)((t - from.t) / Math.max(1e-6, to.t - from.t));
      const out = { t };
      // A view's width goes by ratios, so a zoom runs at an even pace and does not rush at its near end.
      for (const key of Object.keys(to)) {
        if (typeof to[key] !== 'number' || key === 't') continue;
        out[key] = key === 'w' && from.w > 0 && to.w > 0 ? from.w * (to.w / from.w) ** p : from[key] + (to[key] - from[key]) * p;
      }
      return out;
    }
    return sorted.at(-1);
  };
}
/** Piecewise straight from the reel's seconds to the take's: `[[out, in], ...]`. */
export function remap(points) {
  return (t) => {
    if (t <= points[0][0]) return points[0][1] + (t - points[0][0]);
    for (let i = 1; i < points.length; i++) {
      const [[a, x], [b, y]] = [points[i - 1], points[i]];
      if (t <= b) return x + ((t - a) / Math.max(1e-6, b - a)) * (y - x);
    }
    const [a, x] = points.at(-1);
    return x + (t - a);
  };
}

// A pointer's outline, its height 1, the tip at the origin.
const ARROW = [[0, 0], [0, 0.8], [0.2, 0.635], [0.33, 0.93], [0.45, 0.88], [0.32, 0.6], [0.57, 0.6]];
function inside(x, y) {
  let hit = false;
  for (let i = 0, j = ARROW.length - 1; i < ARROW.length; j = i++) {
    const [xi, yi] = ARROW[i];
    const [xj, yj] = ARROW[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
}
function edge(x, y) {
  let best = Infinity;
  for (let i = 0, j = ARROW.length - 1; i < ARROW.length; j = i++) {
    const [ax, ay] = ARROW[j];
    const [bx, by] = ARROW[i];
    const dx = bx - ax;
    const dy = by - ay;
    const p = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy)));
    best = Math.min(best, Math.hypot(x - ax - p * dx, y - ay - p * dy));
  }
  return best;
}

/**
 * Film the camera to `output`.
 * @param {{ ffmpeg: string, input: string, output: string, seconds: number,
 *   time?: (t: number) => number, view: (t: number) => { cx: number, cy: number, w: number },
 *   around?: 'blur' | 'black', pointer?: (t: number) => ({ x: number, y: number, press: number, shown: number } | null),
 *   border?: number[] | null, from?: number }} shot
 *   `view` is where it looks, in the take's pixels: the middle, and how much
 *   of its width fills the picture's; `time` the take's second for the
 *   reel's; `pointer` where the pointer is, in the take's pixels, how far
 *   into a press (0 to 1, else -1) and how much it is shown.
 */
export async function shoot({ ffmpeg, input, output, seconds, time = (t) => t, view, around = 'blur', pointer = null, border = [0x4d, 0x7b, 0xd6], from = 0 }) {
  const frames = Math.round(seconds * FPS);
  const reader = spawn(ffmpeg, ['-v', 'error', '-ss', String(from), '-i', input, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', `${IN_W}x${IN_H}`, '-r', String(FPS), '-'], { stdio: ['ignore', 'pipe', 'inherit'], windowsHide: true });
  const writer = spawn(ffmpeg, ['-y', '-v', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', `${OUT_W}x${OUT_H}`, '-r', String(FPS), '-i', '-',
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '14', '-pix_fmt', 'yuv420p', output], { stdio: ['pipe', 'inherit', 'inherit'], windowsHide: true });
  const written = new Promise((done, fail) => writer.on('close', (code) => (code === 0 ? done() : fail(new Error(`camera: ffmpeg ended with ${code}`)))));

  // The take, a frame at a time as asked for.
  const size = IN_W * IN_H * 3;
  let pending = Buffer.alloc(0);
  const queue = [];
  let ended = false;
  let wake = null;
  reader.stdout.on('data', (chunk) => {
    pending = Buffer.concat([pending, chunk]);
    while (pending.length >= size) { queue.push(pending.subarray(0, size)); pending = pending.subarray(size); }
    if (queue.length > 8) reader.stdout.pause();
    wake?.();
  });
  reader.stdout.on('end', () => { ended = true; wake?.(); });
  /** @type {Buffer} */
  let frame = Buffer.alloc(0);
  let index = -1;
  async function next() {
    while (!queue.length && !ended) await new Promise((done) => { wake = done; });
    wake = null;
    if (!queue.length) return false;
    frame = Buffer.from(queue.shift());
    if (queue.length < 4) reader.stdout.resume();
    index++;
    return true;
  }
  if (!(await next())) throw new Error('the take has no frames');

  const out = Buffer.alloc(OUT_W * OUT_H * 3);
  const small = new Float32Array(54 * 96 * 3);
  const columnX = new Int32Array(OUT_W);
  const columnF = new Float32Array(OUT_W);
  for (let k = 0; k < frames; k++) {
    const t = k / FPS;
    const want = Math.max(0, Math.round(time(t) * FPS));
    while (index < want && (await next()));
    const { cx, cy, w } = view(t);
    const s = w / OUT_W;
    const x0 = cx - (OUT_W / 2) * s;
    const y0 = cy - (OUT_H / 2) * s;

    // What lies around it: the take's middle, blurred small and darkened, or black.
    if (around === 'blur') {
      const cw = (IN_H * 9) / 16;
      const left = (IN_W - cw) / 2;
      for (let by = 0; by < 96; by++) for (let bx = 0; bx < 54; bx++) {
        let r = 0, g = 0, b = 0, n = 0;
        const sx0 = Math.floor(left + (bx * cw) / 54);
        const sy0 = Math.floor((by * IN_H) / 96);
        for (let yy = sy0; yy < sy0 + 11; yy += 2) for (let xx = sx0; xx < sx0 + 11; xx += 2) {
          const o = (Math.min(IN_H - 1, yy) * IN_W + Math.min(IN_W - 1, xx)) * 3;
          r += frame[o]; g += frame[o + 1]; b += frame[o + 2]; n++;
        }
        const o = (by * 54 + bx) * 3;
        small[o] = (r / n) * 0.42; small[o + 1] = (g / n) * 0.42; small[o + 2] = (b / n) * 0.48;
      }
      for (let pass = 0; pass < 3; pass++) blur(small, 54, 96);
    }

    for (let x = 0; x < OUT_W; x++) {
      const sx = x0 + (x + 0.5) * s - 0.5;
      columnX[x] = Math.floor(sx);
      columnF[x] = sx - Math.floor(sx);
    }
    const edgeOut = 6;
    for (let y = 0; y < OUT_H; y++) {
      const sy = y0 + (y + 0.5) * s - 0.5;
      const iy = Math.floor(sy);
      const fy = sy - iy;
      const rowIn = iy >= 0 && iy < IN_H - 1;
      const yOut = sy < -0.5 ? (-0.5 - sy) / s : sy > IN_H - 0.5 ? (sy - IN_H + 0.5) / s : 0;
      for (let x = 0; x < OUT_W; x++) {
        const o = (y * OUT_W + x) * 3;
        const ix = columnX[x];
        if (rowIn && ix >= 0 && ix < IN_W - 1) {
          const fx = columnF[x];
          const a = (iy * IN_W + ix) * 3;
          const c = a + IN_W * 3;
          for (let ch = 0; ch < 3; ch++) {
            const top = frame[a + ch] + (frame[a + 3 + ch] - frame[a + ch]) * fx;
            const bottom = frame[c + ch] + (frame[c + 3 + ch] - frame[c + ch]) * fx;
            out[o + ch] = top + (bottom - top) * fy;
          }
          continue;
        }
        const sx = x0 + (x + 0.5) * s;
        const xOut = sx < 0 ? -sx / s : sx > IN_W ? (sx - IN_W) / s : 0;
        if (border && Math.max(xOut, yOut) <= edgeOut) {
          out[o] = border[0]; out[o + 1] = border[1]; out[o + 2] = border[2];
          continue;
        }
        if (around === 'blur') {
          const u = Math.min(52.999, Math.max(0, (x / OUT_W) * 54 - 0.5));
          const v = Math.min(94.999, Math.max(0, (y / OUT_H) * 96 - 0.5));
          const ux = Math.floor(u), vy = Math.floor(v), fu = u - ux, fv = v - vy;
          const p = (vy * 54 + ux) * 3;
          const q = p + 54 * 3;
          for (let ch = 0; ch < 3; ch++) {
            const top = small[p + ch] + (small[p + 3 + ch] - small[p + ch]) * fu;
            const bottom = small[q + ch] + (small[q + 3 + ch] - small[q + ch]) * fu;
            out[o + ch] = top + (bottom - top) * fv;
          }
        } else { out[o] = 0; out[o + 1] = 0; out[o + 2] = 0; }
      }
    }

    const at = pointer?.(t);
    if (at && at.shown > 0) drawPointer(out, (at.x - x0) / s, (at.y - y0) / s, 46 / s, at.press, at.shown);
    if (!writer.stdin.write(out)) await new Promise((done) => writer.stdin.once('drain', done));
  }
  writer.stdin.end();
  reader.kill();
  await written;
}

function blur(buffer, width, height) {
  const copy = Float32Array.from(buffer);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) for (let ch = 0; ch < 3; ch++) {
    let sum = 0, n = 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const xx = x + dx, yy = y + dy;
      if (xx < 0 || yy < 0 || xx >= width || yy >= height) continue;
      sum += copy[(yy * width + xx) * 3 + ch]; n++;
    }
    buffer[(y * width + x) * 3 + ch] = sum / n;
  }
}

/** The pointer at (px, py) in the picture, so tall; a ring going out from its tip while pressed. */
function drawPointer(out, px, py, height, press, shown) {
  const put = (x, y, r, g, b, a) => {
    if (x < 0 || y < 0 || x >= OUT_W || y >= OUT_H || a <= 0) return;
    const o = (y * OUT_W + x) * 3;
    out[o] += (r - out[o]) * a; out[o + 1] += (g - out[o + 1]) * a; out[o + 2] += (b - out[o + 2]) * a;
  };
  if (press >= 0 && press <= 1) {
    const radius = height * (0.15 + 0.75 * press);
    const width = height * 0.09;
    const alpha = (1 - press) * 0.9 * shown;
    const reach = Math.ceil(radius + width + 2);
    for (let y = Math.floor(py - reach); y <= py + reach; y++) for (let x = Math.floor(px - reach); x <= px + reach; x++) {
      const d = Math.abs(Math.hypot(x + 0.5 - px, y + 0.5 - py) - radius);
      if (d < width) put(x, y, 255, 255, 255, alpha * Math.min(1, (width - d) / 1.5));
    }
  }
  const scale = height * (press >= 0 && press < 0.5 ? 0.9 : 1);
  const line = 0.07;
  for (let y = Math.floor(py - 2); y <= py + scale + 2; y++) for (let x = Math.floor(px - 2); x <= px + scale * 0.6 + 2; x++) {
    let white = 0, black = 0;
    for (const [ox, oy] of [[0.25, 0.25], [0.75, 0.25], [0.25, 0.75], [0.75, 0.75]]) {
      const u = (x + ox - px) / scale, v = (y + oy - py) / scale;
      const d = edge(u, v);
      if (inside(u, v)) { if (d < line) black++; else white++; } else if (d < line * 0.5) black++;
    }
    put(x, y, 20, 24, 36, (black / 4) * shown);
    put(x, y, 255, 255, 255, (white / 4) * shown);
  }
}
