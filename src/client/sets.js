// Large pieces of scenery that only exist while somebody's domain is open, and other one-off drawings.
import { Pen } from './fauna.js';
let T0;
/** A temple of appetite: horned roofs, a mouth where the doors should be, and what it has already eaten piled up in front. */
export function temple() {
  if (T0) return T0; const D = new Pen(168, 150, 16), wood = '#3a1a1e', red = '#8a1c28', bone = '#d8cbb0', K = '#120a10', horn = (x, y, s, h = 1) => D.limb(bone, [[x, y], [x + s * 9 * h, y - 3 * h], [x + s * 13 * h, y - 12 * h]], 5 * h, 1, 2).end();
  D.poly('#2a1218', [[-58, 0], [-52, -10], [52, -10], [58, 0]]).end().poly(wood, [[-44, -10], [-42, -50], [42, -50], [44, -10]]).end();
  D.poly('#4a0c18', [[-28, -10], [-30, -34], [-20, -44], [20, -44], [30, -34], [28, -10]]).end().poly('#1a060c', [[-20, -14], [-22, -32], [-14, -38], [14, -38], [22, -32], [20, -14]]).end();
  for (let i = 0; i < 9; i++) { const x = -22 + i * 5.5, u = Math.abs(i - 4) * 1.4; D.poly(bone, [[x - 2.4, -41 + u], [x + 2.4, -41 + u], [x, -30 + u]]).poly(bone, [[x - 2.4, -11], [x + 2.4, -11], [x, -20]]); } D.end(); D.limb('#a83a4a', [[0, -14], [4, -8], [2, 0]], 9, 7, 2).end();
  for (const x of [-40, -33, 33, 40]) D.poly(red, [[x - 2.5, -10], [x - 2.5, -52], [x + 2.5, -52], [x + 2.5, -10]]).end();
  const roof = (y, w, h, c) => { D.poly(c, [[-w - 12, y - 7], [-w, y], [w, y], [w + 12, y - 7], [w - 8, y - h * .55], [w * .42, y - h], [-w * .42, y - h], [-w + 8, y - h * .55]]).end(); for (let i = -4; i <= 4; i++) D.dot('#2a0c12', [i * w / 4.6 - 1, y - h * .7, 1, h * .55 | 0]); D.poly('#c7a040', [[-w, y], [w, y], [w, y + 3], [-w, y + 3]]).end(); };
  roof(-50, 52, 24, red); horn(-58, -58, -1); horn(58, -58, 1); D.poly(wood, [[-24, -74], [-23, -92], [23, -92], [24, -74]]).end(); for (const x of [-15, 0, 15]) D.dot('#ffb04a', [x - 3, -86, 6, 8]).dot(K, [x, -86, 1, 8]);
  roof(-91, 31, 20, red); horn(-37, -98, -1, .9); horn(37, -98, 1, .9); D.oval(bone, 0, -112, 7, 6).end().poly(bone, [[-4, -109], [4, -109], [2.5, -101], [-2.5, -101]]).end().dot(K, [-4, -113, 3, 3], [2, -113, 3, 3], [-1, -106, 1, 3], [1, -106, 1, 3]); horn(-6, -114, -1, .9); horn(6, -114, 1, .9);
  for (let i = 0; i < 26; i++) { const x = -56 + i * 4.5, y = 2 + (i * 7 % 5) - (i & 1) * 4; if (Math.abs(x) < 9) continue; D.oval(i % 3 ? bone : '#b8a88c', x, y, 3.6, 3.2).end().dot(K, [x - 2, y, 1, 1], [x + 1, y, 1, 1]); }
  const b = D.done(-122); T0 = b.canvas(); T0.ox = b.ox; T0.oy = b.oy; return T0;
}
/** One 32px hand, palm up. Returns a shade, or -1 for the dark behind it. */
export function palm(u, v) {
  for (const [x, top] of [[8, 7], [12, 3], [16, 4], [20, 8]]) if (u >= x && u < x + 3 && v >= top && v < 18) return v < top + 3 ? 4 : v === 10 || v === 14 ? 2 : 3; if (v >= 16 && v < 27 && u >= 8 && u < 23) return (u === 8 || u === 22) && (v < 17 || v > 25) ? -1 : v === 20 && u < 19 || u - 8 === v - 18 ? 2 : 3;
  const t = u - 22; if (t >= 0 && t < 6 && v >= 20 - t * 1.4 - 2 && v < 20 - t * 1.4 + 3) return t > 3 ? 4 : 3; return v >= 27 && u >= 11 && u < 20 ? v === 28 ? 2 : 3 : -1;
}
/** A hopping rabbit, for when there are too many to count. */
export function hare(g, x, y, f) { x |= 0; y |= 0; const R = (c, a, b, w, h) => { g.fillStyle = c; g.fillRect(f ? x - a - w : x + a, y + b, w, h); }; R('#4a4a5a', -6, -8, 13, 9); R('#4a4a5a', 0, -15, 6, 8); R('#f4f4fb', -5, -7, 11, 7); R('#f4f4fb', 1, -14, 1, 7); R('#f4f4fb', 4, -14, 1, 7); R('#e79ab4', 4, -12, 1, 4); R('#1b1620', 4, -5, 1, 2); R('#c4c9dc', -5, -2, 9, 1); }
