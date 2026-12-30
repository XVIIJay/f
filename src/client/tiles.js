// Ground rendering. 128px seamless textures are synthesised per terrain, then blended per pixel into 256px chunks.
import { hex, pack, ramp, hsl2rgb } from './pixel.js';
import { rnd2, noise, hash2 } from '../engine/util.js';
import { G, B, DC, TS } from '../engine/world.js';
const S = 128, M = S - 1;
const wnoise = (x, y, p, s) => { // periodic value noise
  const n = S / p, xi = Math.floor(x / p), yi = Math.floor(y / p); let fx = x / p - xi, fy = y / p - yi; fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy); const r = (i, j) => rnd2(((i % n) + n) % n, ((j % n) + n) % n, s);
  return (r(xi, yi) * (1 - fx) + r(xi + 1, yi) * fx) * (1 - fy) + (r(xi, yi + 1) * (1 - fx) + r(xi + 1, yi + 1) * fx) * fy;
};
const pal = l => l.map(h => { const [r, g, b] = hex(h); return pack(r, g, b); });
function speck(p, seed, o = {}) { // layered noise -> palette index
  const c = pal(p), t = new Uint32Array(S * S); for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { const v = wnoise(x, y, 32, seed) * .4 + wnoise(x, y, 8, seed + 1) * .3 + wnoise(x, y, 4, seed + 2) * .1 + rnd2(x, y, seed + 3) * (o.grain ?? .2); t[y * S + x] = c[Math.max(0, Math.min(c.length - 1, Math.floor((v - .2) / .6 * c.length)))]; } return t;
}
function grass(p, seed, blades = 900) { // tufted blades: short diagonal strokes, light tip over dark root
  const t = speck(p.slice(0, 4), seed, { grain: .16 }), c = pal(p), P = (x, y, k) => { t[(y & M) * S + (x & M)] = c[k]; };
  for (let i = 0; i < blades; i++) { const x = hash2(i, 1, seed) & M, y = hash2(i, 2, seed) & M, d = hash2(i, 3, seed) & 1 ? 1 : -1, l = 2 + (hash2(i, 4, seed) % 3), w = wnoise(x, y, 32, seed + 7); P(x, y + 1, 0); for (let k = 0; k < l; k++) P(x + (k > 1 ? d : 0), y - k, k === l - 1 ? (w > .5 ? 5 : 4) : k ? 4 : 1); if (i % 3 === 0) { P(x - d * 2, y, 0); P(x - d * 2, y - 1, 3); P(x - d * 3, y - 2, 4); } } return t;
}
function bricks(p, seed, bw, bh, o = {}) { // slabs with bevel, per-slab tone, mortar
  const c = pal(p), t = new Uint32Array(S * S); for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { const row = Math.floor(y / bh), ox = o.stagger && row & 1 ? bw >> 1 : 0, X = (x + ox) & M, col = Math.floor(X / bw), u = X % bw, v = y % bh, n = rnd2(col, row, seed); let k = 2 + (n > .75 ? 1 : n < .22 ? -1 : 0); if (rnd2(x, y, seed + 1) < .08) k += rnd2(x, y, seed + 2) < .5 ? 1 : -1; if (u === 0 || v === 0) k = 0; else if (u === 1 || v === 1) k = Math.min(4, k + 1); else if (u === bw - 1 || v === bh - 1) k = Math.max(1, k - 1); if (o.speck && rnd2(x, y, seed + 5) < o.speck) k = Math.max(0, k - 1); t[y * S + x] = c[Math.max(0, Math.min(4, k))]; } return t;
}
let T = null, J = null;
export function textures() {
  if (T) return T; T = [];
  T[G.VOID] = pal(['#0c0b13'])[0]; const vo = new Uint32Array(S * S).fill(T[0]); T[0] = vo;
  T[G.GRASS] = grass(['#46691f', '#4d7424', '#557f29', '#5d882d', '#73a038', '#93bb4c'], 11);
  T[G.FOREST] = grass(['#26441b', '#2c4d1f', '#335724', '#3a5f28', '#4b7730', '#669540'], 12, 800);
  T[G.DRY] = grass(['#7a6a34', '#85733a', '#907d40', '#9a8846', '#ada055', '#c8bb6c'], 13, 420);
  T[G.MOSS] = grass(['#22352c', '#273d32', '#2d4638', '#335040', '#446a50', '#5f8c66'], 14, 600);
  T[G.DIRT] = speck(['#84603c', '#926b43', '#9f774b', '#aa8254', '#b68f60'], 15); T[G.SAND] = speck(['#c9a873', '#d3b47f', '#dcbf8b', '#e3c997', '#ecd6a8'], 16, { grain: .28 });
  T[G.GRAVEL] = speck(['#8d8778', '#9b9585', '#a9a392', '#b7b19f', '#cbc5b3'], 17, { grain: .6 }); T[G.ROCK] = speck(['#69574b', '#756254', '#816d5d', '#8d7867', '#9c8674'], 18, { grain: .25 });
  T[G.CURSED] = speck(['#221a2e', '#2b2039', '#352745', '#412f52', '#553c68'], 19, { grain: .25 }); T[G.CONC] = speck(['#5f626c', '#686b75', '#71747e', '#7a7d87', '#868993'], 20, { grain: .3 });
  T[G.ROAD] = speck(['#3f424d', '#444753', '#494d59', '#4e525e', '#565a67'], 21, { grain: .4 }); T[G.WALK] = bricks(['#7e8089', '#9a9ca5', '#a9abb4', '#b5b7bf', '#c4c6cd'], 22, 16, 16);
  T[G.PLAZA] = bricks(['#8f8b85', '#aaa59d', '#b8b3aa', '#c3beb4', '#d2cdc3'], 23, 16, 8, { stagger: 1 }); T[G.STONE] = bricks(['#5f6058', '#83847a', '#939489', '#a1a296', '#b4b5a8'], 24, 16, 16, { stagger: 1, speck: .1 });
  T[G.WOOD] = bricks(['#5b3a22', '#87592f', '#966536', '#a3713e', '#b5834d'], 25, 64, 8, { stagger: 1 }); T[G.TATAMI] = bricks(['#5a5b34', '#a7a565', '#b3b170', '#bcba7a', '#c6c486'], 26, 32, 64, {});
  T[G.TILE] = bricks(['#8d949c', '#bcc3c9', '#cad0d5', '#d3d9dd', '#e2e7ea'], 27, 16, 16); T[G.BRIDGE] = bricks(['#4a2f1c', '#7d5230', '#8b5d37', '#98693f', '#ab7b4e'], 28, 128, 6); T[G.RAIL] = speck(['#4b4640', '#57514a', '#635d55', '#6f6860', '#7e766d'], 29, { grain: .7 });
  T[G.FLESH] = speck(['#5c1f2c', '#6d2735', '#7e303f', '#92404c', '#b0606a'], 30, { grain: .15 }); T[G.WATER] = speck(['#2a5b9e', '#2d62a8', '#3069b2', '#3370ba', '#3b7ac4'], 31, { grain: .05 });
  J = [new Int8Array(S * S), new Int8Array(S * S)]; for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { J[0][y * S + x] = Math.round((wnoise(x, y, 16, 41) - .5) * 15 + (wnoise(x, y, 4, 42) - .5) * 6); J[1][y * S + x] = Math.round((wnoise(x, y, 16, 43) - .5) * 15 + (wnoise(x, y, 4, 44) - .5) * 6); } return T;
}
const HARD = new Set([G.ROAD, G.WALK, G.PLAZA, G.WOOD, G.TATAMI, G.TILE, G.BRIDGE, G.VOID, G.RAIL, G.CONC, G.STONE]);
const NAT = [G.GRASS, G.FOREST, G.DRY, G.MOSS];
const mul = (c, m) => pack(Math.min(255, (c & 255) * m) | 0, Math.min(255, (c >> 8 & 255) * m) | 0, Math.min(255, (c >> 16 & 255) * m) | 0);
const mix = (a, b, t) => pack(((a & 255) * (1 - t) + (b & 255) * t) | 0, ((a >> 8 & 255) * (1 - t) + (b >> 8 & 255) * t) | 0, ((a >> 16 & 255) * (1 - t) + (b >> 16 & 255) * t) | 0);
const FACE = { rock: ['#4a332a', '#6b4a38', '#855d45', '#9d7355', '#b98d6a'], plaster: ['#4c4038', '#a8987f', '#b9a98e', '#c9ba9f', '#dccfb6'], concrete: ['#2f3138', '#545863', '#626671', '#6f737e', '#858994'], brick: ['#3b2320', '#6d3c33', '#7f483c', '#925647', '#a86a58'], tile: ['#4a5560', '#93a4ad', '#a6b6be', '#b9c7cd', '#d5dfe3'], wood: ['#33201a', '#5c3a26', '#6d4730', '#7e543a', '#956748'], organic: ['#2c121d', '#4f1f2f', '#66293b', '#7d3749', '#a05566'], cave: ['#1e1c28', '#363447', '#454257', '#565268', '#737089'], shrine: ['#3a1816', '#7c2c22', '#98372a', '#b04634', '#cf6a50'] };
/** Render one 256px chunk in one go. */
export function renderChunk(z, cx, cy) { const J = paintChunk(z, cx, cy); for (;;) { const q = J.next(); if (q.done) return q.value; } }
/** The same, a little at a time: every yield is a place to stop until the next frame. */
export function* paintChunk(z, cx, cy) {
  textures(); const N = 256, out = new Uint32Array(N * N), W = z.w, ox = cx * N, oy = cy * N, grd = z.ground, blk = z.block;
  const gt = (tx, ty) => tx < 0 || ty < 0 || tx >= W || ty >= z.h ? 0 : grd[ty * W + tx], bt = (tx, ty) => tx < 0 || ty < 0 || tx >= W || ty >= z.h ? (z.indoor ? B.WALL : 0) : blk[ty * W + tx];
  const ty0 = new Uint8Array((N + 2) * (N + 2));
  for (let y = -1; y <= N; y++) { if ((y & 31) === 31) yield; for (let x = -1; x <= N; x++) { const wx = ox + x, wy = oy + y; let g = gt(wx >> 4, wy >> 4); if (!z.indoor) { const j = ((wy & M) * S + (wx & M)), g2 = gt((wx + J[0][j]) >> 4, (wy + J[1][j]) >> 4); if (g2 !== g && !HARD.has(g2) && !HARD.has(g)) g = g2; else if (g2 !== g && (NAT.includes(g2) && (g === G.STONE || g === G.PLAZA || g === G.WALK)) && ((J[0][j] + 8) >> 2) === 0) g = g2; } ty0[(y + 1) * (N + 2) + x + 1] = g; } }
  const bright = z.id === 'world' ? 34 : 0;
  for (let y = 0; y < N; y++) { if ((y & 7) === 0) yield; for (let x = 0; x < N; x++) {
    const i = (y + 1) * (N + 2) + x + 1, g = ty0[i], wx = ox + x, wy = oy + y; let c = T[g][(wy & M) * S + (wx & M)];
    if (bright && (NAT.includes(g) || g === G.DIRT || g === G.ROCK)) { const n = noise(wx / 90, wy / 70, 77) * .65 + noise(wx / 24, wy / 20, 78) * .35, k = Math.round((n - .5) * 9) / 9; c = mul(c, 1 + k * .34); if (n < .34 && g !== G.DIRT) c = mix(c, 0xff2f4a5c, .22); }
    if (g !== G.WATER) { const u = ty0[i - N - 2], d = ty0[i + N + 2], l = ty0[i - 1], r = ty0[i + 1]; if (u === G.WATER && !HARD.has(g)) c = mul(c, .7); else if (NAT.includes(g) && (d !== g || r !== g || l !== g) && !NAT.includes(d !== g ? d : r !== g ? r : l)) c = mul(c, d !== g ? .6 : .74); else if ((g === G.WALK || g === G.PLAZA) && (d === G.ROAD || u === G.ROAD || l === G.ROAD || r === G.ROAD)) c = mul(c, d === G.ROAD ? .72 : 1.12); }
    else { let e = 9; for (let k = 1; k <= 8; k++) if (y - k >= -1 && ty0[i - k * (N + 2)] !== G.WATER) { e = k; break; } if (e <= 3) c = mix(c, 0xff5a3a22, .55); else if (e <= 5) c = mix(c, 0xfff6e2c4, .5); const sh = ty0[i + N + 2] !== G.WATER || ty0[i + 1] !== G.WATER || ty0[i - 1] !== G.WATER; if (sh) c = mix(c, 0xfffff0d8, .55); }
    out[y * N + x] = c;
  } }
  const P = (x, y, c) => { if (x >= 0 && y >= 0 && x < N && y < N) out[y * N + x] = c; }, A = (x, y, c, t) => { if (x >= 0 && y >= 0 && x < N && y < N) out[y * N + x] = mix(out[y * N + x], c, t); };
  const t0x = (ox >> 4) - 2, t0y = (oy >> 4) - 3;
  for (let ty = t0y; ty < t0y + 21; ty++) for (let tx = t0x; tx < t0x + 20; tx++) { if (tx < 0 || ty < 0 || tx >= W || ty >= z.h) continue; const k = ty * W + tx, d = z.deco[k], px = tx * 16 - ox, py = ty * 16 - oy, h = hash2(tx, ty, 5); if (d) deco(d, px, py, h, P, A, grd[k]); }
  // sleepers and two steel rails down the middle of any track, and the raised yellow strip nobody should stand past
  for (let ty = t0y; ty < t0y + 21; ty++) for (let tx = t0x; tx < t0x + 20; tx++) { if (tx < 0 || ty < 0 || tx >= W || ty >= z.h) continue; const k = ty * W + tx, px = tx * 16 - ox, py = ty * 16 - oy, dot = (x, y, w, h, c) => { for (let j = Math.max(0, py + y); j < Math.min(N, py + y + h); j++) for (let i = Math.max(0, px + x); i < Math.min(N, px + x + w); i++) out[j * N + i] = c; }; if (z.deco[k] === DC.EDGE) { dot(0, 2, 16, 11, pack(232, 190, 60)); for (let j = 4; j < 12; j += 4) for (let i = 1; i < 16; i += 4) { dot(i, j, 2, 2, pack(250, 222, 120)); dot(i, j + 2, 2, 1, pack(176, 138, 40)); } continue; } if (grd[k] !== G.RAIL) continue; let u = 0, d = 0; while (gt(tx, ty - u - 1) === G.RAIL) u++; while (gt(tx, ty + d + 1) === G.RAIL) d++; const n = u + d + 1, r = u - ((n - 2) >> 1); if (r !== 0 && r !== 1) continue; for (const x of [1, 9]) { dot(x, r ? 0 : 2, 5, r ? 14 : 14, pack(74, 56, 44)); dot(x, r ? 0 : 2, 1, 14, pack(98, 76, 60)); } const y = r ? 8 : 5; dot(0, y, 16, 3, pack(70, 74, 84)); dot(0, y, 16, 1, pack(206, 212, 222)); }
  yield;
  // rock faces & interior walls: a solid cell with open ground below shows its front
  const face = FACE[z.indoor ? z.wall : 'rock'] || FACE.concrete, fr = pal(face), solidT = z.indoor ? B.WALL : B.CLIFF, FH = z.indoor ? 32 : 30;
  for (let ty = t0y; ty < t0y + 22; ty++) for (let tx = t0x; tx < t0x + 20; tx++) { if (tx === t0x) yield;
    if (bt(tx, ty) !== solidT) continue; const px = tx * 16 - ox, py = ty * 16 - oy, below = bt(tx, ty + 1) !== solidT, below2 = bt(tx, ty + 2) !== solidT, top = bt(tx, ty - 1) !== solidT, lf = bt(tx - 1, ty) !== solidT, rt = bt(tx + 1, ty) !== solidT;
    const base = below ? 16 : below2 ? 32 : 99; // px from cell top to the foot of the wall
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
      if (px + x < 0 || py + y < 0 || px + x >= N || py + y >= N) continue; const wx = tx * 16 + x, wy = ty * 16 + y, f = base - y; let c;
      if (f <= FH) { // face
        if (z.indoor) { let k = 2; const wall = z.wall; if (wall === 'brick') { const r = wy >> 2; k = wy % 4 === 0 || (wx + (r & 1) * 4) % 8 === 0 ? 0 : rnd2((wx + (r & 1) * 4) >> 3, r, 3) > .6 ? 3 : 2; } else if (wall === 'tile') k = wy % 8 === 0 || wx % 8 === 0 ? 1 : 3; else if (wall === 'wood' || wall === 'shrine') k = wx % 16 === 0 ? 0 : wx % 16 === 1 ? 4 : 2; else if (wall === 'cave' || wall === 'organic') { const s = noise(wx / 5, wy / 12, 9) + rnd2(wx, wy, 2) * .15; k = Math.min(4, Math.floor(s * 4.4)); } else k = rnd2(wx >> 1, wy >> 1, 6) > .93 ? 1 : 2; if (f <= 3) k = 0; else if (f <= 5) k = 1; else if (f > FH - 2) k = 4; else if (wall === 'plaster' && f === 14) k = 1; c = fr[k]; }
        else { const col = noise(wx / 4.2, wy / 26, 51), s = noise(wx / 9, wy / 7, 52) * .35 + col * .75 + rnd2(wx, wy, 53) * .08 + (f / FH - .5) * .3; let k = Math.max(0, Math.min(4, Math.floor(s * 5))); if (f > FH - 3 - (hash2(wx >> 2, 0, 3) & 1)) k = 4; if (f < 3) k = Math.min(k, 1); c = fr[k]; if (f <= 4 && (hash2(wx >> 1, 1, 9) & 3) === 0) c = pal(['#5d882d'])[0]; }
      } else if (z.indoor) { c = 0xff130b0c | 0; c = pack(12, 11, 19); if ((lf && x < 2) || (rt && x > 13) || (top && y < 2) || f <= FH + 2) c = fr[f <= FH + 2 ? 3 : 1]; }
      else { /* the top of a cliff is bare broken rock, darker the further in, and never mistaken for ground */
        const X = wx / 13 + noise(wx / 9, wy / 9, 71) * 1.1, Y = wy / 10 + noise(wx / 8, wy / 8, 72) * 1.1, gx = Math.floor(X), gy = Math.floor(Y); let d1 = 9, d2 = 9, id = 0, ddy = 0; for (let j = -1; j < 2; j++) for (let i = -1; i < 2; i++) { const h = hash2(gx + i, gy + j, 73), dx = gx + i + (h & 255) / 256 - X, dy = gy + j + (h >> 8 & 255) / 256 - Y, d = Math.hypot(dx, dy); if (d < d1) { d2 = d1; d1 = d; id = h; ddy = dy; } else if (d < d2) d2 = d; }
        const e = Math.min(lf ? x : 16, rt ? 15 - x : 16, top ? y : 16, f - FH), split = d2 - d1; c = fr[split < .09 ? 0 : ddy > .24 ? 3 : ddy < -.26 ? 1 : 2]; c = mul(c, (.66 + (id >> 16 & 15) / 110) * (e < 14 ? 1.16 - e * .012 : 1)); if (e < 5) { const q = hash2(wx >> 1, wy >> 1, 8) % 5; c = e < 1 ? fr[0] : fr[q > 2 ? 4 : q > 0 ? 3 : 2]; } else if (e < 7) c = mul(fr[0], .9); }
      out[(py + y) * N + px + x] = c;
    }
    if (below) for (let y = 16; y < (z.indoor ? 21 : 24); y++) for (let x = 0; x < 16; x++) A(px + x, py + y, 0xff2a1410, y < 19 ? .42 : .22);
    if (rt && !below) for (let x = 16; x < 19; x++) for (let y = 0; y < 16; y++) A(px + x, py + y, 0xff2a1410, .2);
  }
  const cv = document.createElement('canvas'); cv.width = cv.height = N; cv.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(out.buffer), N, N), 0, 0); return cv;
}
const W1 = pack(225, 226, 220), Y1 = pack(226, 190, 90), DK = pack(30, 26, 34);
function deco(d, px, py, h, P, A, g) {
  const r = n => (h >>> n) & 7;
  switch (d) {
    case DC.LANEH: for (let x = 0; x < 10; x++) { A(px + x + 3, py, Y1, .75); A(px + x + 3, py - 1, Y1, .75); } break; case DC.LANEV: for (let y = 0; y < 10; y++) { A(px, py + y + 3, Y1, .75); A(px - 1, py + y + 3, Y1, .75); } break;
    case DC.CROSSH: for (let y = 0; y < 16; y++) if (y % 8 < 4) for (let x = 0; x < 16; x++) A(px + x, py + y, W1, (x * 7 + y * 3 + h) % 13 ? .82 : .4); break; case DC.CROSSV: for (let x = 0; x < 16; x++) if (x % 8 < 4) for (let y = 0; y < 16; y++) A(px + x, py + y, W1, (x * 7 + y * 3 + h) % 13 ? .82 : .4); break;
    case DC.FLOWER: { const c = pal(['#e8763a', '#f4d35e', '#e79ab4', '#f4f0e6', '#7a8ce0', '#c2453a'])[h % 6]; for (let i = 0; i < 4; i++) { const x = px + 2 + ((h >> (i * 3)) & 11), y = py + 4 + ((h >> (i * 4 + 2)) & 9); P(x, y + 1, pack(52, 92, 36)); P(x, y + 2, pack(44, 78, 32)); P(x, y, c); P(x + 1, y, c); P(x, y - 1, c); P(x + 1, y - 1, mul(c, 1.15)); } break; }
    case DC.TUFT: { const c = pal(['#2f5220', '#5f8f34', '#8dbb4e']); for (let i = 0; i < 5; i++) { const x = px + 4 + i * 2, l = 4 + (h >> i & 3); for (let k = 0; k < l; k++) P(x + Math.round((i - 2) * k * .25), py + 13 - k, c[k < 1 ? 0 : k > l - 2 ? 2 : 1]); } break; }
    case DC.CRACK: { let x = px + 2, y = py + r(2); for (let i = 0; i < 13; i++) { A(x, y, DK, .45); x++; y += ((h >> i) & 3) - 1 > 0 ? 1 : ((h >> i) & 3) === 0 ? -1 : 0; } break; }
    case DC.BLOOD: { const c = pack(98, 20, 30); for (let y = 2; y < 14; y++) for (let x = 1; x < 15; x++) if (Math.hypot(x - 8, (y - 8) * 1.3) + rnd2(x, y, h) * 5 < 7.5) A(px + x, py + y, c, .6); break; }
    case DC.DRAIN: for (let y = 4; y < 12; y++) for (let x = 3; x < 13; x++) P(px + x, py + y, x === 3 || y === 4 || x === 12 || y === 11 ? pack(88, 92, 102) : x & 1 ? DK : pack(70, 74, 84)); break;
    case DC.PEBBLE: for (let i = 0; i < 3; i++) { const x = px + 2 + ((h >> i * 4) & 11), y = py + 3 + ((h >> i * 3) & 9), c = pal(['#5b5148', '#9a8d7c', '#c0b39e']); P(x, y, c[2]); P(x + 1, y, c[1]); P(x + 2, y, c[1]); P(x, y + 1, c[1]); P(x + 1, y + 1, c[0]); P(x + 2, y + 1, c[0]); } break;
    case DC.LINE: for (let x = 0; x < 16; x++) for (let y = 7; y < 9; y++) A(px + x, py + y, W1, .6); break;
    case DC.MUSH: { const x = px + 5 + r(1) / 2 | 0, y = py + 9, c = pal(['#a4472f', '#c9663f', '#e9dcc4']); for (let i = -2; i <= 2; i++) { P(x + i, y, c[0]); if (Math.abs(i) < 2) P(x + i, y - 1, c[1]); } P(x, y + 1, c[2]); P(x, y + 2, c[2]); P(x + 5, y + 2, c[1]); P(x + 6, y + 2, c[0]); P(x + 5, y + 3, c[2]); break; }
  }
}
