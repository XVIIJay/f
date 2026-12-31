// Pixel buffer primitives. All art in the game is drawn from code through these.
export const hex = h => { const n = parseInt(h.slice(1), 16); return h.length === 4 ? [(n >> 8 & 15) * 17, (n >> 4 & 15) * 17, (n & 15) * 17] : [n >> 16 & 255, n >> 8 & 255, n & 255]; };
export const pack = (r, g, b, a = 255) => ((a << 24) | (b << 16) | (g << 8) | r) >>> 0;
export const col = h => { const [r, g, b] = hex(h); return pack(r, g, b); };
export function rgb2hsl(r, g, b) { r /= 255; g /= 255; b /= 255; const M = Math.max(r, g, b), m = Math.min(r, g, b), l = (M + m) / 2, d = M - m; if (!d) return [0, 0, l]; const s = d / (1 - Math.abs(2 * l - 1)); let h = M === r ? ((g - b) / d + 6) % 6 : M === g ? (b - r) / d + 2 : (r - g) / d + 4; return [h * 60, s, l]; }
export function hsl2rgb(h, s, l) { h = ((h % 360) + 360) % 360; const c = (1 - Math.abs(2 * l - 1)) * s, x = c * (1 - Math.abs((h / 60) % 2 - 1)), m = l - c / 2; const [r, g, b] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x]; return [r, g, b].map(v => Math.round((v + m) * 255)); }
const cache = new Map(), tones = new Map();
/** Which ramp a finished pixel belongs to, and where on it: [ramp, step]. Undefined for ink, eyes and other flat colours. */
export const toneOf = c => tones.get(c);
/** 5-tone ramp (0 darkest .. 4 lightest). Shadows drift to violet, lights to yellow. */
export function ramp(h) {
  let r = cache.get(h); if (r) return r; if (h.length === 8) { r = strands(h.slice(0, 7)); cache.set(h, r); r.forEach((c, i) => tones.has(c) || tones.set(c, [r, i])); return r; }
  const [hh, s, l] = rgb2hsl(...hex(h));
  const toward = (t, k) => { let d = ((t - hh + 540) % 360) - 180; return hh + d * k; };
  // keep chroma roughly constant so pale colours do not turn neon when darkened
  const ch = s * (1 - Math.abs(2 * l - 1));
  const mk = (k, dl, cs, t) => { dl = Math.min(.98, Math.max(.035, dl)); const room = 1 - Math.abs(2 * dl - 1); let ns = Math.min(.82, (ch * cs + (k && s < .08 ? .035 : 0)) / Math.max(.04, room)); return pack(...hsl2rgb(s < .08 && k ? t : toward(t, k), ns, dl)); };
  r = [mk(.18, l * .4, .75, 265), mk(.1, l * .7 + .01, 1.02, 265), pack(...hex(h)), mk(.06, l + (1 - l) * .2 + .025, .95, 52), mk(.12, l + (1 - l) * .48 + .03, .8, 52)];
  cache.set(h, r); r.forEach((c, i) => tones.has(c) || tones.set(c, [r, i])); return r;
}
/** Hair: seven steps, 0 its own outline .. 3 the colour that was picked .. 6 a glint. Warm hair burns down to red and up to gold,
 *  black hair shines blue, pale hair falls into cool shade. Asked for with a '~' after the colour. */
function strands(h) {
  const [hh, s, l] = rgb2hsl(...hex(h)), grey = s < .1, warm = !grey && (hh < 72 || hh > 325), cool = hh > 165 && hh < 265, to = (t, k) => hh + (((t - hh + 540) % 360) - 180) * k, ch = s * (1 - Math.abs(2 * l - 1));
  const D = l < .17 ? [.05, .075, .105, Math.max(.13, l), .23, .36, .52] : l > .8 ? [l * .3, l * .62, l * .82, l * .95, l, l + (1 - l) * .5, .99] : [Math.max(.075, l * .27), l * .5, l * .75, l, l + (1 - l) * .2, l + (1 - l) * .42, l + (1 - l) * .68];
  return D.map((v, i) => { const lo = i < 3 ? (3 - i) / 3 : 0, hi = i > 3 ? (i - 3) / 3 : 0, hue = grey || l < .17 && s < .25 ? 232 : lo ? warm ? to(352, lo * .4) : to(262, lo * .22) : hi ? warm ? to(47, hi * .55) : cool ? to(192, hi * .3) : to(60, hi * .2) : hh; const room = Math.max(.05, 1 - Math.abs(2 * v - 1)), c = grey || l < .17 && s < .25 ? .035 + hi * .05 + lo * .02 : ch * (1 + lo * .12 + hi * .1); return pack(...hsl2rgb(hue, Math.min(.9, c / room), Math.min(.985, v))); });
}
export class Buf {
  constructor(w, h) { this.w = w; this.h = h; this.d = new Uint32Array(w * h); }
  set(x, y, c) { x |= 0; y |= 0; if (x >= 0 && y >= 0 && x < this.w && y < this.h) this.d[y * this.w + x] = c; }
  get(x, y) { return x >= 0 && y >= 0 && x < this.w && y < this.h ? this.d[y * this.w + x] : 0; }
  rect(x, y, w, h, c) { x |= 0; y |= 0; for (let j = Math.max(0, y); j < Math.min(this.h, y + h); j++) for (let i = Math.max(0, x); i < Math.min(this.w, x + w); i++) this.d[j * this.w + i] = c; }
  frame(x, y, w, h, c) { this.rect(x, y, w, 1, c); this.rect(x, y + h - 1, w, 1, c); this.rect(x, y, 1, h, c); this.rect(x + w - 1, y, 1, h, c); }
  ellipse(cx, cy, rx, ry, f) { for (let y = Math.floor(cy - ry); y <= cy + ry; y++) for (let x = Math.floor(cx - rx); x <= cx + rx; x++) { const a = (x - cx) / rx, b = (y - cy) / ry, q = a * a + b * b; if (q <= 1) this.set(x, y, typeof f === 'function' ? f(a, b, q, x, y) : f); } }
  line(x0, y0, x1, y1, c) { const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0), 1); for (let i = 0; i <= n; i++) this.set(Math.round(x0 + (x1 - x0) * i / n), Math.round(y0 + (y1 - y0) * i / n), c); }
  outline(c) { const s = this.d.slice(), w = this.w, h = this.h; for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x; if (s[i]) continue; if ((x && s[i - 1]) || (x < w - 1 && s[i + 1]) || (y && s[i - w]) || (y < h - 1 && s[i + w])) this.d[i] = c; } return this; }
  canvas() { const c = document.createElement('canvas'); c.width = this.w; c.height = this.h; c.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(this.d.buffer), this.w, this.h), 0, 0); return c; }
}
/** A finished picture that only ever gets drawn. A canvas each would do, but every canvas brings a whole drawing context with it, and
 *  thousands of those make the browser stop and tidy up in the middle of a fight. One canvas is kept for making them; what comes out is only pixels. */
let easel = null, bare = typeof OffscreenCanvas !== 'undefined' && typeof ImageBitmap !== 'undefined';
export function picture(b) {
  if (bare) try { easel ||= new OffscreenCanvas(8, 8); if (easel.width !== b.w) easel.width = b.w; if (easel.height !== b.h) easel.height = b.h; const g = easel.g ||= easel.getContext('2d', { willReadFrequently: true }); g.putImageData(new ImageData(new Uint8ClampedArray(b.d.buffer, b.d.byteOffset, b.w * b.h * 4), b.w, b.h), 0, 0); return easel.transferToImageBitmap(); } catch { bare = false; }
  return Buf.prototype.canvas.call(b);
}
export const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
export const dither = (x, y, v) => v * 16 > BAYER[(y & 3) * 4 + (x & 3)];
