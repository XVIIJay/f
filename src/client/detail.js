// The last few pixels: seams, folds, collars, cuffs and the light on somebody's hair. Everything here only ever moves a pixel a step
// lighter or darker within the cloth it already belongs to, so nothing is painted over hands, hair, blood or skin that lies on top.
import { ramp } from './pixel.js';
/** Move a pixel along its own ramp. Does nothing unless the pixel really is that material. */
export const tone = (buf, x, y, c, d) => { x = Math.round(x); y = Math.round(y); const R = ramp(c), i = R.indexOf(buf.get(x, y)); if (i < 0) return false; buf.set(x, y, R[Math.max(0, Math.min(4, i + d))]); return true; };
const line = (buf, c, d, L) => { for (const [x, y] of L) tone(buf, x, y, c, d); };
/** Tailoring on the body. `c0` neck, `c1` hips, `R` rows between them. */
export function tailor(buf, a, jk, top, c0, c1, rows, hw, side, up) {
  const X = Math.round(c0[0]), Y = Math.round(c0[1]), at = v => [c0[0] + (c1[0] - c0[0]) * v / rows, c0[1] + (c1[1] - c0[1]) * v / rows], T = (u, v, c, d) => { const q = at(v); tone(buf, q[0] + u, q[1], c, d); }; if (!a.jk && !a.top) return; const c = a.jk ? a.jkC : a.topC;
  // light falls on the shoulders, cloth gathers at the waist
  if (!side) { T(-hw + 1.6, 1, c, 1); T(-hw + 2.6, 1, c, 1); T(hw - 2.4, 1, c, 1); } else T(-.6, 1, c, 1); for (const s of side ? [1] : [-1, 1]) { T(s * (hw - 1.4), rows * .56, c, -1); T(s * (hw - 2.4), rows * .56 + 1, c, -1); } T(side ? -2 : -1, rows - 2, c, -1); T(side ? 1 : 2, rows - 3, c, -1);
  if (up) { for (let u = -2.4; u <= 2.4; u++) T(u, 2, c, -1); if (a.jk && !jk.hood) for (let v = 3; v < rows; v++) T(0, v, c, v % 2 ? -1 : 0); return; }
  if (a.jk) {
    if (jk.collar === 2) { line(buf, c, 1, side ? [[X + 1, Y], [X + 2, Y]] : [[X - 2, Y], [X + 2, Y]]); if (!side) tone(buf, X, Y, c, -2); }
    if (jk.button && !jk.open) for (let v = 1; v < rows; v++) T(side ? 1.4 : -1, v, c, -1); if (jk.lapel && !side) { T(-2.4, 2, c, 1); T(2.4, 2, c, 1); T(-2, 3, c, 1); T(2, 3, c, 1); }
    if (!jk.wide && !jk.cape && !jk.quilt && rows > 6) { const u = side ? -.4 : 2; T(u, 3, c, -1); T(u + 1, 3, c, -1); T(u, 4, c, 1); } if (jk.quilt) for (let v = 1; v < rows; v++) for (let u = -hw + 1; u < hw; u++) if ((Math.round(u) + v) % 4 === 0) T(u, v, c, -1); else if ((Math.round(u) + v) % 4 === 1) T(u, v, c, 1);
  } else if (top.sleeve > .3 && !side) { T(-1, 0, c, -1); T(1, 0, c, -1); }
}
/** Trousers have a crease down the front and gather above the shoe. */
export function press(buf, c, A, B, C, len, side, wide) { if (!(len > .3)) return; const P = t => t < .5 ? [A[0] + (B[0] - A[0]) * t * 2, A[1] + (B[1] - A[1]) * t * 2] : [B[0] + (C[0] - B[0]) * (t - .5) * 2, B[1] + (C[1] - B[1]) * (t - .5) * 2]; for (let t = .1; t < Math.min(len, .8); t += .05) { const q = P(t); if (buf.get(Math.round(q[0] + (side ? 1 : 0)), Math.round(q[1])) === ramp(c)[2]) tone(buf, q[0] + (side ? 1 : 0), q[1], c, 1); } if (len > .85) { const q = P(Math.min(.9, len - .04)); for (let i = -1; i <= 1; i++) tone(buf, q[0] + i, q[1], c, -1); if (wide) tone(buf, q[0] - 2, q[1], c, -1); } const k = P(.54); if (len > .6) tone(buf, k[0] - 1, k[1] + 1, c, -1); }
/** The band of light round the crown, broken where locks part, and darker roots beneath the fringe. */
export function shine(buf, c, cx, y0, side, up, hv = 0) { const R = ramp(c), dark = R[2] >>> 0; void dark; for (let x = -6; x <= 6; x++) { const y = Math.round(y0 - .4 - hv * .3 + x * x * .055 + (side ? x * -.04 : 0)); if ((x * 5 + 31) % 7 === 0) continue; const X = cx + x; if (tone(buf, X, y, c, 1) && Math.abs(x - (side ? 1 : -2)) < 2.4) tone(buf, X, y - 1, c, 1); if ((x + 20) % 3 === 0) { tone(buf, X, y + 3, c, -1); tone(buf, X, y + 4, c, -1); } } if (up) for (let y = y0 + 5; y < y0 + 10; y += 2) for (const x of [-3, 1, 4]) tone(buf, cx + x, y, c, -1); }
/** A healed cut: a seam in the skin, in the skin's own colours, and nowhere that skin does not show. Fresh ones are still red. */
export function cut(buf, c, x, y, dx, dy, l, fresh, red, mid = x, half = 99) { const R = ramp(c); for (let i = -l; i <= l; i++) { const X = Math.round(x + dx * i), Y = Math.round(y + dy * i), k = R.indexOf(buf.get(X, Y)); if (k < 0 || Math.abs(X - mid) > half) continue; if (fresh) { buf.set(X, Y, red[Math.abs(i) < l ? 0 : 1]); continue; } buf.set(X, Y, R[Math.abs(i) < l ? 1 : Math.max(1, k - 1)]); const n = R.indexOf(buf.get(X, Y - 1)); if (n >= 0 && Math.abs(i) < l && dy < 1) buf.set(X, Y - 1, R[Math.min(3, n + 1)]); } }
