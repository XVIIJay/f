// Cloth that hangs, trails and catches the wind. Each piece is a short chain simulated in screen space and drawn
// around the cached sprite, so capes and scarves move freely without multiplying the number of sprites.
import { ramp } from './pixel.js';
import { rnd2 } from '../engine/util.js';
/** What an outfit has that can fly: [slot, colour, length, width, spread, torn] */
export function pieces(a) {
  if (a.cloth !== undefined && a.clothN === a) return a.cloth; const L = [];
  if (a.bk === 1 || a.bk === 8) L.push({ k: 'cape', c: a.bkC, len: 14 + Math.max(0, a.h || 0), w: 5.2 + (a.b || 0) * .5, sp: 3, torn: a.bk === 8 || +(a.rip || 0)[0] > 2 });
  else if (a.bk === 2) L.push({ k: 'cape', c: a.bkC, len: 9, w: 5 + (a.b || 0) * .5, sp: 1.6 });
  if (a.nk === 2) L.push({ k: 'scarf', c: a.nkC, len: 13, w: .7, sp: .5 }); else if (a.nk === 1) L.push({ k: 'scarf', c: a.nkC, len: 7, w: .7, sp: .2 });
  if (a.hat === 1) L.push({ k: 'band', c: a.hatC, len: 8, w: .4, sp: 0 });
  return L;
}
const cache = new WeakMap(), of = a => { let p = cache.get(a); if (!p) cache.set(a, p = pieces(a)); return p; };
export const flows = a => of(a).length > 0;
const SEG = 5;
/** Advance every chain. j = where the sprite's shoulders and head are, in world pixels. */
export function stepCloth(e, j, dir, wind, dt, T) {
  const P = of(e.app); if (!P.length) return; const S = e.cl ||= []; const sgn = dir === 2 ? 1 : dir === 3 ? -1 : 0, n = Math.min(3, Math.max(1, Math.round(dt * 60))), h = Math.min(.034, dt) / n;
  P.forEach((p, i) => {
    const at = p.k === 'band' ? j.head : j.neck, ax = at[0] + sgn * (p.k === 'cape' ? 2.4 : p.k === 'band' ? 5 : 2.5), ay = at[1] + (p.k === 'band' ? 0 : 1); let c = S[i]; const d = p.len / SEG;
    if (!c || c.app !== e.app || Math.abs(c.x[0] - ax) + Math.abs(c.y[0] - ay) > 70) { c = S[i] = { app: e.app, x: [], y: [], u: [], v: [] }; for (let k = 0; k <= SEG; k++) { c.x.push(ax + sgn * k * .6); c.y.push(ay + d * k); c.u.push(0); c.v.push(0); } }
    const light = p.k === 'cape' ? 1 : 1.7; for (let q = 0; q < n; q++) {
      const ox = c.x[0], oy = c.y[0], t = (q + 1) / n; c.x[0] += (ax - c.x[0]) * t; c.y[0] += (ay - c.y[0]) * t; void ox; void oy;
      for (let k = 1; k <= SEG; k++) { const gust = 1 + .55 * Math.sin(T * 3.1 + e.id + k * .55) + .3 * Math.sin(T * 7.3 + k * 1.1 + e.id * 2); c.u[k] += (wind * 150 * light * gust * (k / SEG) + sgn * 26 + Math.sin(T * 1.8 + k * .8 + e.id) * 9) * h; c.v[k] += (300 - Math.min(150, Math.abs(wind) * 95 * light)) * h; const dr = Math.exp(-h * 6.5); c.u[k] *= dr; c.v[k] *= dr; const px = c.x[k], py = c.y[k]; let x = px + c.u[k] * h, y = py + c.v[k] * h; const dx = x - c.x[k - 1], dy = y - c.y[k - 1], m = Math.hypot(dx, dy) || 1, s = d / m; x = c.x[k - 1] + dx * s; y = c.y[k - 1] + dy * s; const fl = j.foot + (dir === 1 ? 10 : -3); if (y > fl) y = fl; c.x[k] = x; c.y[k] = y; const lim = 420, cl = v => Math.max(-lim, Math.min(lim, v)); c.u[k] = cl((x - px) / h); c.v[k] = cl((y - py) / h); }
    }
  });
}
const N0 = 80; let cv = null, cg, im, px; const canvas = () => { cv = document.createElement('canvas'); cv.width = cv.height = N0; cg = cv.getContext('2d'); im = cg.createImageData(N0, N0); px = new Uint32Array(im.data.buffer); };
/** Paint. Facing away, cloth lies over the body; otherwise it is behind. Each piece is filled as one sheet, then outlined. */
export function drawCloth(g, e, dir, cx, cy, T, wind, over) {
  const P = of(e.app), S = e.cl; if (!S) return; if (!cv) canvas(); const side = dir > 1;
  P.forEach((p, i) => {
    const c = S[i]; if (!c) return; const front = p.k === 'cape' ? dir === 1 : dir === 1 || p.k === 'scarf' && !side && c.y[SEG] > c.y[0] + 3; if (front !== over) return;
    const R = ramp(p.c), flap = 1 + Math.min(2, Math.abs(wind) * 1.3) + Math.min(1.2, Math.hypot(c.u[SEG], c.v[SEG]) / 150), N = p.len * 3 | 0, X0 = Math.round(c.x[0]) - 40, Y0 = Math.round(c.y[0]) - 40; px.fill(0);
    for (let s = 0; s <= N; s++) {
      const t = s / N, f = t * SEG, k = Math.min(SEG - 1, f | 0), q = f - k, dx = c.x[k + 1] - c.x[k], dy = c.y[k + 1] - c.y[k], m = Math.hypot(dx, dy) || 1, nx = -dy / m, ny = dx / m, wv = Math.sin(T * (3.4 + flap * 1.6) - t * 5 + e.id) * t * flap * .7, x = c.x[k] + dx * q + nx * wv + (dir === 0 && p.k === 'scarf' ? -2 : 0) - X0, y = c.y[k] + dy * q + ny * wv - Y0;
      // the collar runs along the shoulders; further down, the sheet turns with the wind
      const w = (side && p.k === 'cape' ? 1.4 + t * 2.4 : p.w) + t * p.sp, b = side || p.k !== 'cape' ? 1 : t * .6; let ax = (1 - b) + b * Math.abs(nx), ay = b * (nx < 0 ? -ny : ny); const al = Math.hypot(ax, ay) || 1; ax /= al; ay /= al;
      for (let u = -w; u <= w + .01; u += .55) { if (p.torn && t > .74 && rnd2(Math.round(u + 20), t * 9 | 0, 5) > .5) continue; const X = Math.round(x + ax * u), Y = Math.round(y + ay * u); if (X < 1 || Y < 1 || X >= N0 - 1 || Y >= N0 - 1) continue; const fold = Math.sin(u * 1.15 + t * 2.2 - T * (1.3 + flap * .7)); px[Y * N0 + X] = R[t < .1 ? 1 : t > .93 ? 1 : fold > .55 ? 3 : fold < -.45 ? 1 : 2]; }
    }
    for (let y = 1; y < N0 - 1; y++) for (let x = 1; x < N0 - 1; x++) { const o = y * N0 + x; if (px[o]) continue; const a = px[o - 1], b = px[o + 1], u = px[o - N0], d = px[o + N0]; if ((a && a !== 1 ? 1 : 0) + (b && b !== 1 ? 1 : 0) + (u && u !== 1 ? 1 : 0) + (d && d !== 1 ? 1 : 0) >= 3) px[o] = R[1]; else if (a > 1 || b > 1 || u > 1 || d > 1) px[o] = 1; }
    for (let o = 0; o < px.length; o++) if (px[o] === 1) px[o] = R[0]; cg.putImageData(im, 0, 0); g.drawImage(cv, X0 - cx, Y0 - cy);
  });
}
