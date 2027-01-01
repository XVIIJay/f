// Cloth that has been through something. It does not get holes like moth-eaten wool: a sleeve gives way from the cuff upwards and ends in a ragged edge
// with a thread or two hanging from it, knees go first, and blades leave long slanting openings with one dark lip and one light one.
import { rnd2 } from '../engine/util.js';
/** How much of a sleeve and of a trouser leg is left at each stage, and how many slashes cross the chest. */
export const LEFT = { arm: [1, 1, .84, .55, .24], leg: [1, 1, .9, .66, .44], hem: [0, 0, 1, 2, 4] };
/** A ragged line: a few long teeth rather than noise. */
const teeth = (u, seed, n) => { const k = ((Math.round(u) + seed * 3) % 5 + 5) % 5; return [0, .7, .2, 1, .45][k] * n; };
/** Where on a bent limb a pixel is: how far along (0..1) and how far to the side. */
function along(P, x, y) { let b = 1e9, t = 0, u = 0; const n = P.length - 1; for (let i = 0; i < n; i++) { const ax = P[i][0], ay = P[i][1], dx = P[i + 1][0] - ax, dy = P[i + 1][1] - ay, m = dx * dx + dy * dy || 1, k = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / m)), d = (x - ax - dx * k) ** 2 + (y - ay - dy * k) ** 2; if (d < b) { b = d; t = (i + k) / n; const l = Math.sqrt(m); u = ((x - ax) * -dy + (y - ay) * dx) / l; } } return [t, u]; }
const len = P => { let l = 0; for (let i = 1; i < P.length; i++) l += Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]); return l || 1; };
/** Work on a limb that has been painted but not laid down yet. end: where the cloth stopped when it was whole; n: how bad, 0..4; under: what shows; leg: knees and not elbows. */
export function ragLimb(L, P, end, n, seed, under, leg, shoe = 1) {
  if (!(n > 0) || !(end > .12)) return; const l = len(P), px = 1 / l, keep = end * LEFT[leg ? 'leg' : 'arm'][n], open = n > 1, slit = leg ? .52 : end * .42, s1 = seed * .13, strand = seed % 3 - 1;
  for (let y = L.y0; y <= L.y1; y++) for (let x = L.x0; x <= L.x1; x++) { const i = y * L.w + x; if (!L.m[i]) continue; const [t, u] = along(P, x, y); if (t > end || t > shoe) continue; const edge = open ? keep - teeth(u * 1.3, seed, 1.9) * px : 9;
    if (t > edge) { /* a strip that has not come off yet */ if (Math.round(u) === strand && t < edge + (n > 2 ? 5 : 3) * px) { L.t[i] = t > edge + (n > 2 ? 3.6 : 1.8) * px ? 0 : 1; continue; } L.m[i] = under(t); L.t[i] = -1; continue; } if (open && t > edge - 1.1 * px) { L.t[i] = 1; continue; }
    /* knees and elbows */ if (leg && n > 0 && n < 4) { const d = Math.hypot((t - slit) * l, u * 1.1 - .3), r = [0, .6, 1.5, 2.1][n]; if (d < r) { L.m[i] = under(t); L.t[i] = -1; continue; } if (d < r + 1) { L.t[i] = (t - slit) * l > 0 ? 3 : 1; continue; } }
    else if (!leg) { const d = (t - slit - s1) * l - u * .9, w = n > 1 ? .75 : 0; if (Math.abs(d) < w && t < edge) { L.m[i] = under(t); L.t[i] = -1; } else if (Math.abs(d) < w + 1) L.t[i] = d > 0 ? 3 : 1; } }
}
/** Across the chest or the back. u from the middle, v rows down of `rows`, hw half the width. Gives 0 cloth, 1 open, 2 open to the skin, -1 the dark lip, -2 the light one. */
export function slash(u, v, rows, hw, n, back, seed = 0) {
  if (!(n > 0)) return 0; if (back) u = -u; const S = [[-.75, .3, .7, .78, [0, .55, .8, .95][n - 1]], [.8, .42, -.35, .98, n > 2 ? .6 : 0], [-.95, .7, -.1, .5, n > 3 ? .7 : 0]]; let out = 0;
  /* only scuffed: a line in the cloth and nothing to see through it */ if (n === 1) { const d = v - rows * .45 - u * .8; return Math.abs(u) < hw * .5 && Math.abs(d) < .6 ? -1 : 0; } for (const [x0, y0, x1, y1, w] of S) { if (!w) continue; const ax = x0 * hw, ay = y0 * rows + seed, dx = (x1 - x0) * hw, dy = (y1 - y0) * rows, m = dx * dx + dy * dy, k = ((u - ax) * dx + (v - ay) * dy) / m; if (k < -.02 || k > 1.02) continue; const l = Math.sqrt(m), d = ((u - ax) * -dy + (v - ay) * dx) / l, W = w * Math.sin(Math.max(.12, Math.min(1, k)) * Math.PI * .94 + .1); if (Math.abs(d) < W) return n > 3 && v > rows * .68 ? 2 : 1; if (d >= W && d < W + 1) out ||= -1; else if (d <= -W && d > -W - 1) out ||= -2; }
  /* one shoulder goes altogether, at the end */ if (n > 3 && v < 3.2 - Math.abs(u - hw) * .6 && u > hw * .55) return v < 2.2 - Math.abs(u - hw) * .6 ? 2 : -1; return out;
}
/** How many rows are missing from a hem at this column, and whether a thread hangs there. */
export function hemBite(x, n, seed = 0) { if (!(n > 1)) return n > 0 && ((x + seed) % 7 + 7) % 7 === 2 ? 1 : 0; return teeth(x, seed, LEFT.hem[n]) + (rnd2(x, seed, 77) > .82 ? -1 : 0); }
/** A limb on its way back. s 0..4. What there is at t along it: bone, flesh, skin, or nothing yet; and how thick. */
export const GROW = { reach: [.36, .6, .84, 1, 1], flesh: [0, .36, .62, .9, 1], skin: [0, 0, .22, .56, .84] };
export const BONE = '#efe6cf', FLESH = '#a8303c', SINEW = '#dc7a78', SPIRIT = ['#cfc0e6', '#5a2a86', '#9a62cc'];
export function growAt(s, t, skin, curse) { if (t > GROW.reach[s]) return null; const j = ((t * 31 | 0) % 3) * .03; if (t < GROW.skin[s] - j) return skin; if (t < GROW.flesh[s] - j) return (t * 23 | 0) % 3 ? curse ? SPIRIT[1] : FLESH : curse ? SPIRIT[2] : SINEW; return curse ? SPIRIT[0] : BONE; }
export const growW = (s, t, w) => t < GROW.skin[s] ? w : t < GROW.flesh[s] ? Math.max(1, w - 1) : 1;
