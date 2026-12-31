// Deterministic world builder. A content pack describes regions/landmarks/routes; this turns them into tiles.
// Server and every client run it from the same pack + seed, so maps never travel over the wire.
import { tileObjs } from './terrain.js'; import { tidy } from './tidy.js'; import { buildStreets } from './streets.js'; import { Rng, noise, rnd2, clamp, hashStr } from './util.js'; import { carsOf } from './trains.js';
export const TS = 16;
export const G = { VOID: 0, GRASS: 1, FOREST: 2, DIRT: 3, ROAD: 4, WALK: 5, PLAZA: 6, SAND: 7, WATER: 8, WOOD: 9, TATAMI: 10, TILE: 11, CONC: 12, CURSED: 13, STONE: 14, GRAVEL: 15, BRIDGE: 16, RAIL: 17, FLESH: 18, DRY: 19, ROCK: 20, MOSS: 21 };
export const B = { FREE: 0, SOLID: 1, WATER: 2, CLIFF: 3, LOW: 4, WALL: 5 };
export const DC = { NONE: 0, LANEH: 1, LANEV: 2, CROSSH: 3, CROSSV: 4, FLOWER: 5, TUFT: 6, CRACK: 7, LEAF: 8, BLOOD: 9, DRAIN: 10, PEBBLE: 11, PETAL: 12, SIGIL: 13, LINE: 14, MUSH: 15, EDGE: 16 };
export class Zone {
  constructor(id, name, w, h, o = {}) { this.id = id; this.name = name; this.w = w; this.h = h; this.ground = new Uint8Array(w * h); this.block = new Uint8Array(w * h); this.deco = new Uint8Array(w * h); this.reg = new Uint8Array(w * h); this.objs = []; this.portals = []; this.marks = {}; this.regions = [null]; Object.assign(this, { indoor: false, light: 1, wall: 'concrete' }, o); }
  i(x, y) { return y * this.w + x; }
  in(x, y) { return x >= 0 && y >= 0 && x < this.w && y < this.h; }
  g(x, y) { return this.in(x, y) ? this.ground[y * this.w + x] : 0; }
  b(x, y) { return this.in(x, y) ? this.block[y * this.w + x] : 1; }
  set(x, y, g, b) { if (!this.in(x, y)) return; const i = y * this.w + x; if (g !== undefined && g !== null) this.ground[i] = g; if (b !== undefined) this.block[i] = b; }
  fill(x, y, w, h, g, b) { for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) this.set(i, j, g, b); }
  free(x, y, w = 1, h = 1) { for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) if (this.b(i, j) || this._keep?.[j * this.w + i] === 2) return false; return true; }
  solid(px, py) { const b = this.b(Math.floor(px / TS), Math.floor(py / TS)); return b !== 0; }
  shotBlocked(px, py) { const b = this.b(Math.floor(px / TS), Math.floor(py / TS)); return b === 1 || b === 3 || b === 5; }
  regionAt(px, py) { return this.regions[this.reg[clamp(Math.floor(py / TS), 0, this.h - 1) * this.w + clamp(Math.floor(px / TS), 0, this.w - 1)]] || this.regions[1]; }
  /** Move a small body with wall sliding. Mutates e. */
  move(e, dx, dy, r = 5) {
    const full = e.sw ? (x, y) => this.b(Math.floor(x / TS), Math.floor(y / TS)) !== 2 : (x, y) => this.solid(x, y), hit = (x, y) => full(x - r, y - 3) || full(x + r, y - 3) || full(x - r, y + 3) || full(x + r, y + 3);
    let bumped = false; const n = Math.max(1, Math.ceil(Math.max(Math.abs(dx), Math.abs(dy)) / 6)); dx /= n; dy /= n;
    for (let k = 0; k < n; k++) { const stuck = hit(e.x, e.y); const free = (x, y) => stuck ? full(e.x, e.y) || !full(x, y) : !hit(x, y); /* half in a wall: out is fine, further in is not */ if (dx) { if (free(e.x + dx, e.y)) e.x += dx; else { bumped = true; if (!stuck && Math.abs(dy) < Math.abs(dx) * .5) this.slip(e, hit, dx, 0); } } if (dy) { if (free(e.x, e.y + dy)) e.y += dy; else { bumped = true; if (!stuck && Math.abs(dx) < Math.abs(dy) * .5) this.slip(e, hit, 0, dy); } } }
    e.x = clamp(e.x, 8, this.w * TS - 8); e.y = clamp(e.y, 8, this.h * TS - 8); return bumped;
  }
  /** Catching the last few pixels of a corner is not running into it: step round. */
  slip(e, hit, dx, dy) { const v = Math.min(3, Math.abs(dx || dy)); for (let k = 1; k <= 8; k++) for (const s of [-1, 1]) { const x = dx ? e.x + dx : e.x + s * k, y = dy ? e.y + dy : e.y + s * k; if (hit(x, y)) continue; const n = Math.min(k, v), X = dx ? e.x : e.x + s * n, Y = dy ? e.y : e.y + s * n; if (hit(X, Y)) continue; e.x = X; e.y = Y; return; } }
  freeNear(tx, ty, max = 14) { for (let r = 0; r <= max; r++) for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) { if (Math.max(Math.abs(i), Math.abs(j)) !== r) continue; if (this.in(tx + i, ty + j) && !this.b(tx + i, ty + j) && !this.b(tx + i, ty + j + 1) | 0 && this.g(tx + i, ty + j)) return { x: (tx + i) * TS + 8, y: (ty + j) * TS + 8 }; } return { x: tx * TS + 8, y: ty * TS + 8 }; }
  los(a, b) { const d = Math.hypot(b.x - a.x, b.y - a.y), n = Math.ceil(d / 10); for (let i = 1; i < n; i++) if (this.shotBlocked(a.x + (b.x - a.x) * i / n, a.y + (b.y - a.y) * i / n)) return false; return true; }
  obj(k, x, y, o) { const q = { k, x, y, ...o }; this.objs.push(q); return q; }
  /** Bounded A*; returns waypoints in px or null. */
  /** Steps to one place from everywhere at once. Work it out one time, then any walk there is just going downhill. */
  field(b) { const J = this.fieldJob(b); J.step(Infinity); return J.F; }
  /** The same, a slice at a time, so a very large map never costs a frame. */
  fieldJob(b, keep) {
    const W = this.w, H = this.h, B0 = this.block, t = this.freeNear(b.x / TS | 0, b.y / TS | 0, 6), F = (keep ? (keep.F ||= [new Uint16Array(W * H), new Uint16Array(W * H)])[keep.i = 1 - (keep.i | 0)] : new Uint16Array(W * H)).fill(65535), Q = keep ? keep.Q ||= new Int32Array(W * H) : new Int32Array(W * H); let i = 0, n = 0; const s = (t.y / TS | 0) * W + (t.x / TS | 0); F[s] = 0; Q[n++] = s;
    return { F, done: false, step(m) { let c = 0; while (i < n && c++ < m) { const k = Q[i++], x = k % W, d = F[k] + 1; if (x < W - 1 && !B0[k + 1] && F[k + 1] > d) { F[k + 1] = d; Q[n++] = k + 1; } if (x > 0 && !B0[k - 1] && F[k - 1] > d) { F[k - 1] = d; Q[n++] = k - 1; } if (k + W < W * H && !B0[k + W] && F[k + W] > d) { F[k + W] = d; Q[n++] = k + W; } if (k >= W && !B0[k - W] && F[k - W] > d) { F[k - W] = d; Q[n++] = k - W; } } return this.done = i >= n; } };
  }
  downhill(F, a, steps = 26) {
    const W = this.w, out = []; let x = a.x / TS | 0, y = a.y / TS | 0; if (!(F[y * W + x] < 65535)) { const f = this.freeNear(x, y, 6); x = f.x / TS | 0; y = f.y / TS | 0; }
    while (out.length < steps) { let b = F[y * W + x], g = null; if (b === 65535 || !b) break; for (const [i, j] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) { const nx = x + i, ny = y + j; if (nx < 0 || ny < 0 || nx >= W || ny >= this.h || i && j && (this.b(nx, y) || this.b(x, ny))) continue; const v = F[ny * W + nx]; if (v < b) { b = v; g = [nx, ny]; } } if (!g) break; [x, y] = g; out.push({ x: x * TS + 8, y: y * TS + 8 }); } return out;
  }
  path(a, b, limit = 1400, kerb = 0) {
    const W = this.w, sx = a.x / TS | 0, sy = a.y / TS | 0, t = this.freeNear(b.x / TS | 0, b.y / TS | 0, 4), gx = t.x / TS | 0, gy = t.y / TS | 0; if (sx === gx && sy === gy) return [];
    const open = [[0, sy * W + sx]], cost = new Map([[sy * W + sx, 0]]), from = new Map(); let n = 0, best = sy * W + sx, bh = 1e9;
    const push = q => { open.push(q); let i = open.length - 1; while (i) { const p = (i - 1) >> 1; if (open[p][0] <= open[i][0]) break; [open[p], open[i]] = [open[i], open[p]]; i = p; } };
    const pop = () => { const r = open[0], l = open.pop(); if (open.length) { open[0] = l; let i = 0; for (;;) { let c = i * 2 + 1; if (c >= open.length) break; if (c + 1 < open.length && open[c + 1][0] < open[c][0]) c++; if (open[i][0] <= open[c][0]) break; [open[c], open[i]] = [open[i], open[c]]; i = c; } } return r; };
    while (open.length && n++ < limit) { const c = pop()[1], x = c % W, y = c / W | 0; const h0 = Math.abs(x - gx) + Math.abs(y - gy); if (h0 < bh) { bh = h0; best = c; } if (x === gx && y === gy) break; const g0 = cost.get(c); for (const [i, j, w] of [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, 1.41], [1, -1, 1.41], [-1, 1, 1.41], [-1, -1, 1.41]]) { const nx = x + i, ny = y + j; if (this.b(nx, ny) || (i && j && (this.b(x + i, y) || this.b(x, y + j)))) continue; const k = ny * W + nx, g = g0 + w * (kerb && this.ground[k] === G.ROAD ? 6 : 1); if (g < (cost.get(k) ?? 1e9)) { cost.set(k, g); from.set(k, c); push([g + Math.hypot(nx - gx, ny - gy), k]); } } }
    const out = []; let c = best; while (from.has(c)) { out.push({ x: (c % W) * TS + 8, y: (c / W | 0) * TS + 8 }); c = from.get(c); } return out.reverse();
  }
}
const SIGNS = 12;
/** One storey is taller than a person; every building is a whole number of them, so streets line up. */
export const STOREY = 34, GROUND = 48, wallH = n => GROUND + STOREY * (n - 1);
const FLOORS = { house: [2, 2], machiya: [2, 2], shop: [2, 3], office: [3, 4], tower: [6, 6], warehouse: [2, 2], temple: [1, 1], hall: [2, 2], school: [3, 3], hospital: [3, 3], station: [2, 2], ruin: [2, 3], glass: [7, 12], block: [6, 11], dept: [5, 8], mall: [4, 6], screen: [7, 9], cyl: [8, 10], lattice: [20, 20] };
/** Tiles a thing stands on: [wide, deep]. Anything not listed is one tile. Zero means it lies flat and nobody bumps into it. */
export const FOOT = { car: [4, 2], carv: [2, 4], bench: [3, 1], vend: [2, 1], vendin: [2, 1], planter: [2, 1], rock: [2, 1], bush: [2, 1], stump: [2, 1], bike: [2, 1], board: [3, 1], altar: [3, 1], forge: [3, 1], statue: [2, 1], growth: [2, 1], bonepile: [2, 1], debris: [2, 1], bed: [2, 2], cart: [2, 1], desk: [2, 1], crystal: [2, 1], locker: [1, 1], rug: [0, 0], mat: [0, 0], futon: [0, 0], sofa: [3, 1], plant: [1, 1], rack: [2, 1], fridge: [2, 1], stall: [3, 1], fire: [1, 1], grave: [1, 1], hound: [2, 1], kiosk: [3, 1], ticketg: [1, 1], escal: [3, 2], mapb: [2, 1], fountain: [4, 2], tent: [3, 2], scare: [1, 1], hay: [2, 1], stove: [2, 1], arcade: [1, 1] };
export const footOf = k => FOOT[k] || [1, 1];
/** Left tile of a footprint whose object stands at tile tx. */
export const footX = (k, tx) => tx - ((footOf(k)[0] - 1) >> 1);
/** Big-city buildings. Few variants, because each one is a large picture. */
export const METRO = new Set(['glass', 'block', 'dept', 'mall', 'screen', 'cyl', 'lattice']);
function building(z, x, y, w, d, h, style, r, o = {}) { // x,y = top-left tile of footprint
  const F = FLOORS[style] || [2, 2]; h = wallH(o.floors || r.int(F[0], F[1])); z.fill(x, y, w, d, G.CONC, B.SOLID);
  return z.obj('bld', x * TS, (y + d) * TS, { w: w * TS, d: d * TS, h, style, v: METRO.has(style) ? r.int(0, 5) : r.int(0, 23), sign: METRO.has(style) && o.sign !== undefined ? o.sign % 4 : o.sign, lit: r.next(), door: o.door ?? (w >> 1), ...(o.name ? { name: o.name } : {}) });
}
const TALL = /^(canopy|dark|oak|cherry|maple|gold|pine|bamboo|curseTree|palm|willow|birch|billboard|crystal|growth)$/;
/** Would a tree here hang over a road or a railway? They are drawn standing up, so whatever lies behind them disappears. */
const overhangs = (z, tx, ty) => { for (let j = 0; j < 7; j++) for (const i of j > 1 ? [-2, 0, 2] : [-1, 0, 1]) if (z.in(tx + i, ty - j) && [G.ROAD, G.RAIL].includes(z.ground[z.i(tx + i, ty - j)])) return true; return false; };
const place = (z, k, tx, ty, solid = B.SOLID, o = {}) => { if (z._route && TALL.test(k) && overhangs(z, tx, ty)) return false; if (z._keep && TALL.test(k) && z.in(tx, ty) && z._keep[z.i(tx, ty)]) return false; const [fw, fh] = footOf(k), x0 = footX(k, tx), n = Math.max(1, fw), m = Math.max(1, fh); if (!z.in(x0, ty - m + 1) || !z.in(x0 + n - 1, ty) || !z.free(x0, ty - m + 1, n, m)) return false; if (solid && fw) z.fill(x0, ty - m + 1, n, m, null, solid); z.obj(k, (x0 + n / 2) * TS, ty * TS + 14, o); return true; };

/** What a block of a big city is for. Offices and department stores round the middle, shopping lanes one street back, mixed blocks further out, and a park within reach of everybody. */
function zone(R, i, j) {
  const nx = 1 + Math.max(...R._cells.map(c => c[4])), ny = 1 + Math.max(...R._cells.map(c => c[5])), [mi, mj] = R.heart || [(nx - 1) / 2, (ny - 1) / 2], d = Math.max(Math.abs(i - mi) - .5, Math.abs(j - mj) - .5), h = (i * 7 + j * 11 + R.x) % 6; if (nx * ny > 5 && (i * 2 + j * 3) % 11 === 5 && d > .9) return 'park'; if (d <= .5) return (i + j) % 2 ? 'dept' : 'big'; if (d <= 1.5) return h < 2 ? 'lane' : 'towers'; return h < 3 ? 'mixed' : h < 5 ? 'towers' : 'lane';
}
const GEN = {
  /** Wide avenues, deep blocks: room for towers to stand up without burying the next street. */
  metro(z, R, r) {
    const { x, y, w, h } = R, sw = 11, bw = R.block || 34, bh = R.depth || 26, sx = bw + sw, sy = bh + sw; z.fill(x, y, w, h, G.PLAZA, 0); for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) if (z.in(x + i, y + j)) z.deco[z.i(x + i, y + j)] = 0; R._cells = []; R._sx = sx; R._sy = sy; R._sw = sw;
    const nx = Math.floor((w - sw) / sx), ny = Math.floor((h - sw) / sy), W = nx * sx + sw, H = ny * sy + sw;
    for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) { const a = i % sx, b = j % sy, vx = a < sw, vy = b < sw; if (!vx && !vy) continue; const k = z.i(x + i, y + j), rx = vx && a > 1 && a < sw - 2, ry = vy && b > 1 && b < sw - 2; z.set(x + i, y + j, rx || ry ? G.ROAD : G.WALK, 0); if (rx && !vy) z.deco[k] = b === sw || b === sw + 1 || b === sy - 1 || b === sy - 2 ? DC.CROSSV : a === sw >> 1 ? DC.LANEV : 0; else if (ry && !vx) z.deco[k] = a === sw || a === sw + 1 || a === sx - 1 || a === sx - 2 ? DC.CROSSH : b === sw >> 1 ? DC.LANEH : 0; else if ((rx || ry) && r.chance(.006)) z.deco[k] = r.chance(.5) ? DC.DRAIN : DC.CRACK; }
    if (R.scramble) { const cx = x + (nx >> 1) * sx, cy = y + (ny >> 1) * sy; R._cross = [cx, cy]; for (let j = -3; j < sw + 3; j++) for (let i = -3; i < sw + 3; i++) { const k = z.i(cx + i, cy + j); z.ground[k] = G.ROAD; z.block[k] = 0; const e = Math.min(i + 3, j + 3, sw + 2 - i, sw + 2 - j), d1 = Math.abs(i - j), d2 = Math.abs(i + j - (sw - 1)); z.deco[k] = e < 3 ? (Math.min(j + 3, sw + 2 - j) < 3 ? DC.CROSSV : DC.CROSSH) : d1 < 2 || d2 < 2 ? DC.CROSSV : 0; } z.marks[R.id + ':cross'] = { x: cx + 5, y: cy + 5 }; }
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) R._cells.push([x + i * sx + sw, y + j * sy + sw, bw, bh, i, j]);
  },
  metroFill(z, R, r) {
    const plan = R.plan || {}, rows = Math.max(1, Math.floor((R.h - 11) / R._sy)); for (const [bx, by, bw, bh, ci, cj] of R._cells) {
      const kind = plan[ci + ',' + cj] || zone(R, ci, cj), base = by + bh, room = Math.floor((bh * TS + 30 - GROUND) / STOREY) + 1, up = n => Math.max(3, Math.min(n, room + 1));
      const put = (x, w, d, st, n, y1 = base) => { const y = y1 - d; if (w < 5 || !z.free(x, y, w, d)) return false; const hh = wallH(n) / TS; for (const m in z.marks) { const q = z.marks[m]; if (q.x > x - 2 && q.x < x + w + 2 && q.y < y1 && q.y > y1 - hh && !(q.y < by)) { n = Math.max(2, Math.floor(((y1 - q.y - 2) * TS - GROUND) / STOREY)); } } building(z, x, y, w, d, 0, st, r, { sign: r.int(0, 3), floors: n, door: w >> 1 }); return true; };
      if (kind === 'plaza' || kind === 'park') {
        const g = kind === 'park'; if (g) z.fill(bx, by, bw, bh, G.GRASS); for (let i = 0; i < bw; i++) for (const j of [bh >> 1, (bh >> 1) + 1]) z.set(bx + i, by + j, G.STONE); for (let j = 0; j < bh; j++) for (const i of [bw >> 1, (bw >> 1) + 1]) z.set(bx + i, by + j, G.STONE); for (let k = 0; k < bw; k += 8) for (const b of [0, bh - 1]) place(z, 'planter', bx + k + 1, by + b, B.LOW); place(z, 'fountain', bx + (bw >> 1), by + (bh >> 1) + 1, B.SOLID); for (let k = 0; k < (g ? 20 : 9); k++) { const tx = bx + r.int(3, bw - 4), ty = by + r.int(6, bh - 3); if (z.g(tx, ty) !== G.STONE && z.free(tx - 2, ty - 2, 5, 4)) place(z, r.pick(g ? ['cherry', 'oak', 'maple', 'gold', 'bush'] : ['planter', 'planter', 'gold']), tx, ty); } for (let k = 0; k < 8; k++) place(z, ['bench', 'lamp', 'bench', 'bin', 'bench', 'lamp', 'bench', g ? 'bin' : 'kiosk'][k], bx + 3 + (k & 3) * 8, by + (bh >> 1) + (k < 4 ? -2 : 4), B.LOW); continue; }
      if (kind === 'lane') { // narrow shopping lanes: low shopfronts, signs everywhere, no cars
        z.fill(bx, by, bw, bh, G.STONE, 0); for (const y1 of [by + 8, by + 17, by + bh]) { let x = bx; while (x + 8 <= bx + bw) { const w = Math.min(r.int(8, 10), bx + bw - x); if (bx + bw - x - w < 8 && bx + bw - x - w > 0) { put(x, bx + bw - x, 4, 'shop', 2, y1); break; } if (Math.abs(x + w / 2 - bx - bw / 2) < 3) { x += 3; continue; } put(x, w, 4, 'shop', r.int(2, 3), y1); x += w; } } for (let k = 0; k < 12; k++) place(z, ['lantern', 'planter', 'stall', 'bike', 'lantern', 'vend'][k % 6], bx + 2 + (k % 6) * 5, by + (k < 6 ? 9 : 18), B.LOW); continue; }
      if (kind === 'dept') { put(bx, bw, 12, r.chance(.5) ? 'dept' : 'mall', up(r.int(5, 8))); } else if (kind === 'big') { put(bx + 3, bw - 6, 12, 'glass', up(r.int(11, 13))); }
      else { const n = kind === 'mixed' ? 3 : r.pick([2, 2, 3]), lot = Math.floor(bw / n); for (let k = 0; k < n; k++) { const low = kind === 'mixed' && k !== ci % 3, w = lot - 1, d = low ? 6 : r.int(8, 10), st = low ? r.pick(['shop', 'office']) : r.pick(['glass', 'block', 'block', 'glass', 'dept']); put(bx + k * lot + (k === n - 1 ? bw - n * lot : 0), w, d, st, low ? r.int(3, 4) : up(r.int(7, 13))); } }
      // nothing stands empty: whatever the main buildings left open gets a second row, facing the street or the yard
      for (const [y1, lo] of [[by + bh, 0], [by + 11, 1]]) for (let x = bx + 1; x + 8 <= bx + bw;) { let w = 0; while (x + w < bx + bw && w < 13 && z.free(x + w, y1 - 8, 1, 10 - lo * 2)) w++; if (w < 9 || lo && r.chance(.2)) { x += Math.max(2, w); continue; } put(x, w - 1, 6, r.pick(['shop', 'office', 'block', 'shop']), r.int(2, lo ? 4 : 5), y1); x += w + 1; }
      // the yard behind: deliveries, parking, the vending machine nobody finds
      if (cj >= 0) { const yb = by + 2; z.fill(bx + 1, by, bw - 2, Math.max(0, bh - 14), G.CONC); for (let i = 0; i < bw - 7; i += 7) if (r.chance(.55)) park(z, 'carv', bx + 3 + i, yb + 3, r.pick('ud'), r); for (let k = 0; k < 7; k++) place(z, r.pick(['crate', 'bin', 'bike', 'crate', 'barrel', 'cart']), bx + r.int(1, bw - 3), by + r.int(5, Math.max(6, bh - 15)), B.LOW); if (r.chance(.4)) place(z, r.pick(['cherry', 'oak', 'gold']), bx + r.int(3, bw - 4), by + r.int(6, 9)); }
    }
    void rows; /* street furniture stands on the kerb, in the same order on every block; the inner half of the pavement stays clear to walk on */
    for (const [bx, by, bw, bh, ci, cj] of R._cells) { const kerb = by + bh + 1, L = [[4, 'lamp'], [10, (ci + cj) % 3 ? 'planter' : 'vend'], [16, 'lamp'], [22, (ci + cj) % 2 ? 'bin' : 'planter'], [28, 'lamp']]; for (const [o, k] of L) if (o < bw - 2) place(z, k, bx + o, kerb, B.LOW); for (let q = 7; q < bh - 4; q += 11) for (const tx of [bx - 2, bx + bw + 1]) place(z, 'lamp', tx, by + q, B.LOW); }
    // parked along the kerb, facing the way that side of the road drives
    for (const [bx, by, bw, bh] of R._cells) { for (let i = 3; i < bw - 6; i += 6) for (const [ty, s] of [[by - 2, 'l'], [by + bh + 2, 'r']]) if (r.chance(.24)) park(z, 'car', bx + i + 1, ty, s, r); for (let j = 5; j < bh - 3; j += 7) for (const [tx, s] of [[bx - 3, 'd'], [bx + bw + 1, 'u']]) if (r.chance(.2)) park(z, 'carv', tx, by + j + 2, s, r); }
  },
  city(z, R, r) {
    const { x, y, w, h } = R, st = R.style || 'downtown', res = st === 'residential' || st === 'traditional', sw = R.street || (res ? 5 : 7), bw = R.block || (res ? 20 : 26), bh = res ? 11 : 13, base = res ? (st === 'traditional' ? G.GRAVEL : G.GRASS) : G.PLAZA;
    z.fill(x, y, w, h, base, 0); for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) if (z.in(x + i, y + j)) z.deco[z.i(x + i, y + j)] = base === G.GRASS && r.chance(.05) ? DC.TUFT : 0;
    const road = st === 'traditional' ? G.STONE : G.ROAD, side = st === 'traditional' ? G.STONE : G.WALK;
    const sx = bw + sw, sy = bh + sw;
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      const a = i % sx, b = j % sy, vx = a < sw, vy = b < sw; if (!vx && !vy) continue;
      const ex = vx && (a === 0 || a === sw - 1), ey = vy && (b === 0 || b === sw - 1); const isRoad = (vx && !ex) || (vy && !ey); z.set(x + i, y + j, isRoad ? road : side, 0);
      const k = z.i(x + i, y + j); z.deco[k] = 0; if (road !== G.ROAD) continue;
      if (isRoad) { const m = sw >> 1; if (vx && !vy && a === m && !ex) z.deco[k] = DC.LANEV; if (vy && !vx && b === m && !ey) z.deco[k] = DC.LANEH; if (!res) { if (vx && !ex && !vy && (b === sw || b === sw + 1 || b === sy - 1 || b === sy - 2)) z.deco[k] = DC.CROSSV; if (vy && !ey && !vx && (a === sw || a === sw + 1 || a === sx - 1 || a === sx - 2)) z.deco[k] = DC.CROSSH; } if (r.chance(.004)) z.deco[k] = DC.DRAIN; if (r.chance(.012)) z.deco[k] = z.deco[k] || DC.CRACK; }
    }
    if (!res) for (let q = 0; q < (R.scramble ? 1 : 0); q++) { // signature multi-way crossing
      const cx = x + Math.floor(w / sx / 2) * sx, cy = y + Math.floor(h / sy / 2) * sy; z.fill(cx - 5, cy - 4, sw + 10, sw + 8, G.ROAD, 0); for (let j = -4; j < sw + 4; j++) for (let i = -5; i < sw + 5; i++) { const k = z.i(cx + i, cy + j); z.deco[k] = j < -1 || j > sw ? DC.CROSSV : i < -2 || i > sw + 1 ? DC.CROSSH : 0; } z.marks[R.id + ':cross'] = { x: cx + 3, y: cy + 3 }; }
    R._cells = []; R._sx = sx; R._sy = sy; R._sw = sw;
    for (let j = 0; j * sy + sw + bh <= h; j++) for (let i = 0; i * sx + sw + bw <= w; i++) R._cells.push([x + i * sx + sw, y + j * sy + sw, bw, bh]);
  },
  cityFill(z, R, r) {
    const st = R.style || 'downtown', res = st === 'residential' || st === 'traditional';
    const sx = R._sx, sy = R._sy, nx = Math.round((R.w - R._sw) / sx), ny = Math.round((R.h - R._sw) / sy), mid = R.heart?.[1] ?? ny >> 1, mc = R.heart?.[0] ?? nx >> 1;
    for (const [bx, by, bw, bh] of R._cells || []) {
      const ci = Math.round((bx - R.x - R._sw) / sx), cj = Math.round((by - R.y - R._sw) / sy), high = !R.ruin && st === 'residential' && cj === mid, green = !R.ruin && st !== 'traditional' && (ci * 2 + cj * 3) % 13 === 4 && !high && Math.abs(ci - mc) + Math.abs(cj - mid) > 1;
      if (green) { // a small park, the same every time: grass, a path, benches under the trees
        let clear = 1; for (let j = 0; j < bh && clear; j++) for (let i = 0; i < bw; i++) if (z.b(bx + i, by + j)) { clear = 0; break; } if (clear) { z.fill(bx, by, bw, bh, G.GRASS); for (let i = 0; i < bw; i++) z.set(bx + i, by + bh - 4, G.STONE); for (const [i, k] of [[3, 'cherry'], [9, 'oak'], [15, 'cherry'], [bw - 3, 'oak']]) if (i < bw) place(z, k, bx + i, by + bh - 6); for (const [i, k] of [[5, 'bench'], [10, 'lamp'], [13, 'bench'], [17, 'bin']]) place(z, k, bx + i, by + bh - 5, B.LOW); place(z, 'planter', bx + 1, by + bh - 1, B.LOW); place(z, 'planter', bx + bw - 3, by + bh - 1, B.LOW); continue; } }
      // one row of equal lots per block: same depth, same building line, neighbours within a storey of each other
      const n = res ? 2 : r.pick([2, 2, 3]), lot = Math.floor(bw / n), d = res ? 4 : 5, y = by + bh - d - (res ? 2 : 1), kind = R.ruin ? 'ruin' : high ? 'shop' : st === 'residential' ? 'house' : st === 'traditional' ? 'machiya' : st === 'industrial' ? 'warehouse' : cj === mid || ci === mc ? 'shop' : (ci + cj) % 3 ? 'office' : 'shop', f0 = r.int(...FLOORS[kind]);
      if (high) for (let j = bh - 2; j < bh; j++) for (let i = 0; i < bw; i++) if (!z.b(bx + i, by + j)) z.set(bx + i, by + j, G.PLAZA);
      for (let k = 0; k < n; k++) { const x = bx + k * lot, w = lot - (res ? 1 : 0) + (k === n - 1 && !res ? bw - n * lot : 0); if (R.ruin && r.chance(.2)) continue; if (!R.ruin && st !== 'traditional' && k === n - 1 && (ci * 3 + cj * 5) % 7 === 3 && z.free(x, y - 1, w, d + 2)) { /* a small car park: marked bays, a lamp, room to get out */ z.fill(x, y - 1, w, d + (res ? 2 : 1), G.CONC); for (let q = 0; q + 6 <= w; q += 5) if (q === 0 || r.chance(.6)) { park(z, 'car', x + q + 2, y + 1, r.pick('lr'), r); if (d > 6 && r.chance(.6)) park(z, 'car', x + q + 2, y + d - 1, r.pick('lr'), r); } continue; } const fl = Math.max(FLOORS[kind][0], Math.min(FLOORS[kind][1], f0 + r.int(-1, 1))), up = Math.ceil((wallH(fl) + 40) / TS); let hides = 0; for (const m in z.marks) { const q = z.marks[m]; if (q.x > x - 3 && q.x < x + w + 3 && q.y < y + 1 && q.y > y - up) hides = 1; } if (hides) { if (z.free(x + 2, y + 1, 5, 2)) place(z, r.pick(['bench', 'planter', 'bush']), x + 4, y + 2, B.LOW); continue; } if (z.free(x, y, w, d)) building(z, x, y, w, d, 0, kind, r, { sign: r.int(0, SIGNS), floors: fl }); if (kind === 'house' && r.chance(.6)) place(z, r.pick(['bush', 'pot', 'bike', 'mail']), x + w - 1, y + d, B.LOW); }
      /* lamps and bins stand just inside the block, so the pavement is for walking */ if (!R.ruin) { const row = by + bh - 1; for (const [o, k] of st === 'traditional' ? [[0, 'lantern'], [bw >> 1, 'lantern']] : high || !res ? [[1, 'lamp'], [(bw >> 1) - 3, 'planter'], [bw - 2, 'lamp'], [(bw >> 1) + 4, (ci & 1) ? 'vend' : 'bin']] : [[(bw >> 1) - 1, 'lamp']]) place(z, k, bx + o, row, B.LOW); }
    }
    if (R.ruin) { const { x, y, w, h } = R; for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { const tx = x + i, ty = y + j, g = z.g(tx, ty); if (g === G.ROAD && !z.b(tx, ty) && !z.deco[z.i(tx, ty)] && r.chance(.007) && z.free(tx, ty - 1, 5, 3) && z.g(tx + 4, ty) === G.ROAD && z.g(tx + 4, ty + 1) === G.ROAD) place(z, 'car', tx + 2, ty + 1, B.LOW, { v: r.int(0, 11), s: r.pick('lr'), wreck: true }); } }
  },
  forest(z, R, r) { wild(z, R, r, { dens: R.density ?? .55, tree: R.trees || ['canopy'], floor: R.floor ?? G.FOREST }); },
  meadow(z, R, r) { wild(z, R, r, { dens: R.density ?? .12, tree: R.trees || ['oak', 'cherry'], floor: R.floor ?? G.GRASS }); },
  mountain(z, R, r) { wild(z, R, r, { dens: R.density ?? .3, tree: R.trees || ['pine'], floor: R.floor ?? G.DRY, cliff: R.cliff ?? .5 }); },
  coast(z, R, r) { wild(z, R, r, { dens: .03, tree: ['palm'], floor: G.SAND }); },
  campus(z, R, r) {
    const { x, y, w, h } = R; each(z, R, (tx, ty, i) => { z.ground[i] = G.GRASS; z.block[i] = 0; z.deco[i] = r.chance(.05) ? DC.TUFT : r.chance(.02) ? DC.FLOWER : 0; });
    const cx = x + (w >> 1), cy = y + (h >> 1); z.fill(cx - 4, y + 6, 8, h - 6, G.STONE, 0); z.fill(x + 6, cy - 2, w - 12, 5, G.STONE, 0); z.fill(cx - 11, cy - 6, 22, 13, G.STONE, 0);
    for (let i = 0; i < 4; i++) { z.obj('torii', cx * TS, (y + h - 4 - i * 8) * TS, { v: 0, s: 1 }); z.set(cx - 4, y + h - 5 - i * 8, null, B.LOW); z.set(cx + 3, y + h - 5 - i * 8, null, B.LOW); }
    R._ring = { x: cx, y: cy }; for (const [dx, dy] of [[-10, -6], [9, -6], [-10, 5], [9, 5]]) place(z, 'lantern', cx + dx, cy + dy, B.LOW);
    // training field
    const fx = x + w - 30, fy = y + h - 24; z.fill(fx, fy, 24, 16, G.DIRT, 0); for (let i = 0; i < 24; i++) { z.deco[z.i(fx + i, fy)] = DC.LINE; z.deco[z.i(fx + i, fy + 15)] = DC.LINE; } for (let i = 0; i < 4; i++) place(z, 'dummy', fx + 4 + i * 5, fy + 4, B.LOW); place(z, 'weights', fx + 3, fy + 12, B.LOW); place(z, 'weights', fx + 7, fy + 12, B.LOW); z.marks[R.id + ':field'] = { x: fx + 12, y: fy + 9 }; z.marks[R.id + ':yard'] = { x: cx, y: cy + 2 }; z.marks[R.id + ':gate'] = { x: cx, y: y + h - 3 };
  },
  campusFill(z, R, r) { const { x, y, w, h } = R; if (w > 130) { // a school this size has more than five buildings
      for (let j = y + 14; j < y + h - 34; j += 24) for (let i = x + 10; i < x + w - 26; i += 27) { if (r.chance(.3)) continue; const st = r.pick(['school', 'school', 'temple', 'hall']), W = r.int(12, 17), D = 5; let ok = 1; for (let b = -4; b < D + 5 && ok; b++) for (let a = -2; a < W + 2; a++) if (z.b(i + a, j + b) || z.g(i + a, j + b) !== G.GRASS) { ok = 0; break; } for (const m in z.marks) { const q = z.marks[m]; if (Math.abs(q.x - i - W / 2) < W / 2 + 5 && Math.abs(q.y - j) < 12) ok = 0; } if (!ok) continue; building(z, i, j, W, D, 0, st, r, {}); for (let a = 0; a < W; a++) z.set(i + a, j + D, G.STONE); for (let b = 1; b < 8; b++) z.set(i + (W >> 1), j + D + b, z.b(i + (W >> 1), j + D + b) ? null : G.STONE); }
      for (let k = 0; k < 3; k++) { const px = x + r.int(12, w - 30), py = y + r.int(20, h - 40); if (z.free(px - 2, py - 2, 16, 11)) { for (let b = 0; b < 7; b++) for (let a = 0; a < 12; a++) if (((a - 5.5) / 6) ** 2 + ((b - 3) / 3.5) ** 2 < 1 && z.g(px + a, py + b) === G.GRASS) z.set(px + a, py + b, G.WATER, B.WATER); place(z, 'lantern', px - 1, py + 3, B.LOW); place(z, 'bench', px + 5, py + 8, B.LOW); } } } for (let k = 0; k < w * h * .02; k++) { const tx = x + r.int(1, w - 3), ty = y + r.int(2, h - 2); if ([G.GRASS].includes(z.g(tx, ty)) && z.free(tx - 1, ty - 2, 4, 4) && z.g(tx, ty + 1) === G.GRASS) place(z, r.pick(R.trees || ['cherry', 'pine', 'maple', 'bush', 'rock']), tx, ty); } for (let j = y + 8; j < y + h - 6; j += 7) for (const s of [-4, 3]) place(z, 'lantern', x + (w >> 1) + s * 1.4 | 0, j, B.LOW); },
  water(z, R) { each(z, R, (tx, ty, i, e) => { if (e > noise(tx / 5, ty / 5, 91) * 3) { z.ground[i] = G.WATER; z.block[i] = B.WATER; z.deco[i] = 0; } else if (e > -1.5) { z.ground[i] = G.SAND; z.block[i] = 0; } }); },
};
function each(z, R, f) { for (let j = 0; j < R.h; j++) for (let i = 0; i < R.w; i++) { const x = R.x + i, y = R.y + j; if (z.in(x, y)) f(x, y, z.i(x, y), Math.min(i, j, R.w - 1 - i, R.h - 1 - j)); } }
function wild(z, R, r, o) {
  const s = hashStr(R.id); each(z, R, (x, y, i, e) => {
    if (e < 3 && rnd2(x >> 1, y >> 1, s) > (e + 1) / 4 + noise(x / 4, y / 4, s) * .4) return; // ragged border
    const n = noise(x / 9, y / 9, s), m = noise(x / 17, y / 17, s + 4); z.ground[i] = m > (o.floor === G.DRY ? .72 : .84) && o.floor !== G.SAND && o.floor !== G.CURSED ? (o.floor === G.DRY ? G.ROCK : G.DIRT) : o.floor; z.block[i] = 0;
    z.deco[i] = 0; const q = rnd2(x, y, s + 9); if (q < .06) z.deco[i] = DC.TUFT; else if (q < .075) z.deco[i] = DC.FLOWER; else if (q < .085) z.deco[i] = DC.PEBBLE; else if (q < .092 && o.floor === G.FOREST) z.deco[i] = DC.MUSH;
    if (o.cliff) { const c = noise(x / 12, y / 9, s + 21) + noise(x / 5, y / 5, s + 22) * .12; if (c > 1.02 - o.cliff * .55) { z.block[i] = B.CLIFF; z.deco[i] = 0; z.ground[i] = G.ROCK; } }
    R._n = R._n || s;
  });
  R._wild = o;
}
/** What belongs on each kind of ground. The first of a set is its centrepiece, the rest gather round it. */
const SPOTS = {
  green: [['oak', 'bush', 'bush', 'log'], ['cherry', 'bush', 'bush'], ['rock', 'rock', 'bush', 'stump'], ['pine', 'rock', 'bush'], ['log', 'stump', 'stump'], ['maple', 'bush', 'rock'], ['oak', 'log', 'bush'], ['cherry', 'bush', 'rock'], ['gold', 'bush', 'bush']],
paved: [['bench', 'planter', 'bin'], ['bike', 'bike', 'bike'], ['planter', 'planter'], ['bench', 'bench', 'planter'], ['stall', 'crate', 'crate']],
  yard: [['crate', 'crate', 'barrel'], ['cart', 'crate', 'bin'], ['barrel', 'barrel', 'pipe'], ['bin', 'bike', 'crate'], ['vend', 'crate', 'planter']], bare: [['rock', 'rock', 'stump'], ['stump', 'log', 'bush'], ['rock', 'pine', 'bush'], ['pine', 'log', 'rock']], sand: [['palm', 'rock', 'bush'], ['palm', 'palm', 'rock'], ['rock', 'rock', 'log'], ['tent', 'fire', 'crate']], dark: [['curseTree', 'growth', 'rock'], ['bonepile', 'rock', 'growth'], ['grave', 'grave', 'lantern']],
};
const SPOT = { [G.GRASS]: 'green', [G.FOREST]: 'green', [G.PLAZA]: 'paved', [G.STONE]: 'paved', [G.WALK]: 'paved', [G.CONC]: 'yard', [G.GRAVEL]: 'yard', [G.DIRT]: 'bare', [G.ROCK]: 'bare', [G.DRY]: 'bare', [G.SAND]: 'sand', [G.CURSED]: 'dark' };
/** Last pass over the whole map: any stretch of open ground with nothing on it gets something to look at. */
function noGaps(z, def, r) {
  const W = 9, H = 7, nx = Math.ceil(z.w / W), n = new Uint8Array(nx * Math.ceil(z.h / H)), at = (x, y) => (y / H | 0) * nx + (x / W | 0); for (const o of z.objs) { const x0 = o.k === 'bld' ? o.x / TS : o.x / TS, x1 = o.k === 'bld' ? x0 + o.w / TS - 1 : x0, y1 = o.y / TS - .1, y0 = o.k === 'bld' ? y1 - (o.d + o.h * .6) / TS : y1; for (let y = y0; ; y = Math.min(y1, y + 3)) { for (let x = x0; ; x = Math.min(x1, x + 4)) { if (z.in(x | 0, y | 0)) n[at(x, y)]++; if (x >= x1) break; } if (y >= y1) break; } }
  const M = Object.values({ ...def.marks, ...z.marks }); for (let j = 0; j * H < z.h - H; j++) for (let i = 0; i < nx - 1; i++) { if (n[j * nx + i]) continue; const x = i * W, y = j * H, cx = x + 4, cy = y + 4; if (M.some(q => Math.abs(q.x - cx) < 6 && Math.abs(q.y - cy) < 5)) continue; const T = SPOT[z.g(cx, cy)] || SPOT[z.g(x + 2, y + 2)]; if (!T || r.chance(.08)) continue; const S = r.pick(SPOTS[T]); S.forEach((k, m) => { for (let t = 0; t < 6; t++) { const tx = m ? cx + r.int(-3, 3) : cx + r.int(-1, 1), ty = m ? cy + r.int(-2, 2) : cy + r.int(-1, 0), [w, h] = footOf(k), g = z.g(tx, ty); if (SPOT[g] !== T || z._route[z.i(tx, ty)] || !z.free(footX(k, tx) - 1, ty - h, w + 2, h + 2)) continue; if (place(z, k, tx, ty, m && !TALL.test(k) ? B.LOW : B.SOLID, { v: r.int(0, 3) })) break; } }); if (T === 'green') for (let q = 0; q < 7; q++) { const tx = x + r.int(0, W - 1), ty = y + r.int(0, H - 1); if (z.in(tx, ty) && z.g(tx, ty) === G.GRASS && !z.b(tx, ty)) z.deco[z.i(tx, ty)] = r.chance(.6) ? DC.FLOWER : DC.TUFT; } }
}
function wildFill(z, R, r) {
  const o = R._wild, s = R._n || 1; for (let y = R.y + 2; y < R.y + R.h; y += 3) for (let x = R.x + 1 + (((y - R.y) / 3 | 0) & 1) * 2; x < R.x + R.w - 2; x += 4) {
    const jx = x + (rnd2(x, y, s + 6) * 3 | 0) - 1, jy = y + (rnd2(x, y, s + 7) * 2 | 0); if (!z.in(jx, jy) || z.b(jx, jy) || z.b(jx, jy - 1) === B.CLIFF) continue; const g = z.g(jx, jy); if (g !== o.floor && g !== G.DIRT && g !== G.ROCK) continue; if (z.reg[z.i(jx, jy)] !== R._idx) continue;
    let near = 0; for (let q = -2; q <= 2; q++) if (z._route[z.i(clamp(jx + q, 0, z.w - 1), jy)]) near = 1; if (near) continue; const n = noise(x / 11, y / 11, s + 40) * .8 + rnd2(x, y, s) * .2;
    if (n < o.dens * 1.08 && n < .94 && o.dens > .25) place(z, o.tree[Math.floor(rnd2(x, y, s + 1) * o.tree.length)], jx, jy, B.SOLID, { v: rnd2(x, y, s + 2) * 4 | 0 });
    else if (rnd2(x, y, s + 3) < (o.dens < .25 ? o.dens * .7 : .09)) { if (z.free(jx - 1, jy - 1, 4, 3)) place(z, r.pick([...o.tree, 'rock', 'bush', 'stump', 'rock']), jx, jy, B.SOLID, { v: r.int(0, 3) }); }
  }
}
/** Somewhere to come across in the middle of nowhere. Every kind is a small scene; `w`,`h` is the ground it needs. */
const SCENES = {
  hamlet: [30, 20, (z, x, y, r) => { z.fill(x + 1, y + 9, 28, 2, G.DIRT); for (let i = 0; i < 3; i++) { building(z, x + 1 + i * 9, y + 5, 8, 4, 0, r.pick(['house', 'machiya']), r, {}); place(z, r.pick(['bush', 'pot', 'bike', 'mail']), x + 8 + i * 9, y + 9, B.LOW); } for (let i = 0; i < 2; i++) building(z, x + 3 + i * 13, y + 15, 8, 4, 0, 'house', r, {}); place(z, 'vend', x + 27, y + 12); place(z, 'bench', x + 14, y + 12, B.LOW); }],
  paddy: [28, 18, (z, x, y, r) => { for (let b = 0; b < 2; b++) for (let a = 0; a < 3; a++) { const X = x + 1 + a * 9, Y = y + 1 + b * 8; z.fill(X, Y, 8, 7, G.MOSS); for (let j = 1; j < 6; j++) for (let i = 1; i < 7; i++) z.deco[z.i(X + i, Y + j)] = DC.TUFT; } place(z, 'scare', x + 13, y + 6); place(z, 'hay', x + 24, y + 13); place(z, 'crate', x + 4, y + 16, B.LOW); void r; }],
  shrine: [18, 22, (z, x, y, r) => { z.fill(x + 7, y + 10, 4, 12, G.STONE); z.fill(x + 3, y + 9, 12, 3, G.STONE); building(z, x + 4, y + 4, 10, 4, 0, 'temple', r, {}); z.obj('torii', (x + 9) * TS, (y + 18) * TS, { v: 0, s: 1 }); z.set(x + 5, y + 17, null, B.LOW); z.set(x + 12, y + 17, null, B.LOW); for (const a of [4, 13]) place(z, 'lantern', x + a, y + 12, B.LOW); place(z, 'statue', x + 2, y + 9); place(z, r.pick(['cherry', 'maple', 'gold']), x + 15, y + 9); }],
  camp: [14, 10, (z, x, y, r) => { z.fill(x + 3, y + 3, 8, 5, G.DIRT); place(z, 'tent', x + 3, y + 3); place(z, 'fire', x + 7, y + 6); place(z, 'log', x + 10, y + 7, B.LOW); place(z, 'crate', x + 11, y + 3); void r; }],
  graves: [16, 12, (z, x, y, r) => { z.fill(x + 1, y + 1, 14, 10, G.GRAVEL); for (let j = 0; j < 3; j++) for (let i = 0; i < 5; i++) if (r.chance(.85)) place(z, 'grave', x + 2 + i * 3, y + 3 + j * 3); place(z, 'dark', x + 14, y + 2); }],
  rest: [16, 9, (z, x, y, r) => { z.fill(x + 1, y + 2, 14, 5, G.CONC); place(z, 'vend', x + 3, y + 3); place(z, 'vend', x + 6, y + 3); place(z, 'bench', x + 10, y + 3, B.LOW); place(z, 'bin', x + 13, y + 3, B.LOW); park(z, 'car', x + 6, y + 6, r.pick('lr'), r); place(z, 'lamp', x + 1, y + 3, B.LOW); }],
  pond: [18, 13, (z, x, y, r) => { for (let j = 0; j < 13; j++) for (let i = 0; i < 18; i++) { const e = ((i - 8.5) / 8) ** 2 + ((j - 6) / 5.5) ** 2; if (e < .7) z.set(x + i, y + j, G.WATER, B.WATER); else if (e < 1) z.set(x + i, y + j, G.SAND); } place(z, 'willow' in FOOT ? 'willow' : 'oak', x + 2, y + 3); place(z, 'bench', x + 9, y + 12, B.LOW); void r; }],
  orchard: [22, 16, (z, x, y, r) => { const t = r.pick(['cherry', 'oak', 'gold']); for (let j = 0; j < 3; j++) for (let i = 0; i < 4; i++) place(z, t, x + 3 + i * 5, y + 4 + j * 5); place(z, 'crate', x + 5, y + 15, B.LOW); }],
  shack: [16, 14, (z, x, y, r) => { building(z, x + 3, y + 5, 9, 4, 0, 'ruin', r, {}); for (let i = 0; i < 5; i++) place(z, r.pick(['debris', 'barrel', 'crate', 'stump']), x + r.int(1, 14), y + r.int(10, 13), B.LOW); }],
  stones: [14, 12, (z, x, y, r) => { z.fill(x + 3, y + 3, 8, 6, G.STONE); for (let i = 0; i < 8; i++) { const a = i / 8 * 6.28; place(z, r.pick(['statue', 'rock', 'lantern']), Math.round(x + 7 + Math.cos(a) * 5), Math.round(y + 6 + Math.sin(a) * 4)); } }],
  market: [26, 13, (z, x, y, r) => { z.fill(x + 1, y + 3, 24, 7, G.DIRT); for (let i = 0; i < 5; i++) { place(z, 'stall', x + 3 + i * 5, y + 4); if (r.chance(.7)) place(z, 'stall', x + 4 + i * 5, y + 9); } place(z, 'lantern', x + 1, y + 6, B.LOW); place(z, 'lantern', x + 25, y + 6, B.LOW); }],
};
const SCENERY = { forest: ['camp', 'shrine', 'stones', 'shack', 'pond', 'graves', 'hamlet'], meadow: ['hamlet', 'paddy', 'paddy', 'orchard', 'rest', 'market', 'pond', 'shrine'], mountain: ['camp', 'shrine', 'stones', 'shack', 'graves'], coast: ['camp', 'shack', 'market', 'rest'], wilds: ['hamlet', 'paddy', 'paddy', 'shrine', 'camp', 'graves', 'rest', 'pond', 'orchard', 'shack', 'stones', 'market'] };
/** People live along roads. Houses, fields, shops and rest stops face a way through; shrines, camps and ponds are what you find by leaving it. */
const BYROAD = /^(hamlet|paddy|rest|market|orchard)$/;
function scenes(z, R, r) {
  const L = R.scenes || SCENERY[R.id === 'wilds' ? 'wilds' : R.gen]; if (!L) return; const wide = R.id === 'wilds', near = L.filter(k => BYROAD.test(k)), deep = L.filter(k => !BYROAD.test(k)), gx = R.sceneGap || (wide ? 46 : 40), gy = Math.round(gx * .8); let n = 0;
  const way = (X, Y, w, h, m) => { for (let j = -m; j < h + m; j += 2) for (let i = -m; i < w + m; i += 2) if (z.in(X + i, Y + j) && z._route[z.i(X + i, Y + j)] === 1) return true; return false; };
  for (let y = R.y + 4; y < R.y + R.h - 14; y += gy) for (let x = R.x + 4; x < R.x + R.w - 14; x += gx) { for (let t = 0; t < 9; t++) { const road = near.length && t < 7, name = road ? r.pick(near) : deep.length && (t > 7 || !near.length) ? r.pick(deep) : null; if (!name || !road && r.chance(wide ? .45 : .15)) continue; const [w, h, f] = SCENES[name], X = x + r.int(0, Math.max(1, gx - w)), Y = y + r.int(0, Math.max(1, gy - h)); if (road && (wide || !R.scenes) ? !way(X, Y, w, h, 5) : false) continue; let ok = z.in(X, Y) && z.in(X + w, Y + h); for (let j = -1; j <= h && ok; j++) for (let i = -1; i <= w; i++) { const k = z.i(X + i, Y + j); if (z.reg[k] !== R._idx || z._route[k] || z.block[k] === B.WATER || z.block[k] === B.SOLID || z.ground[k] === G.BRIDGE || z.ground[k] === G.RAIL) { ok = 0; break; } } if (ok) for (const m in z.marks) { const q = z.marks[m]; if (q.x > X - 5 && q.x < X + w + 5 && q.y > Y - 5 && q.y < Y + h + 9) { ok = 0; break; } } if (!ok) continue; for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { const k = z.i(X + i, Y + j); z.block[k] = 0; z._route[k] = 2; } f(z, X, Y, r); n++; break; } } R._scenes = n;
}
const park = (z, k, x, y, s, r) => place(z, k, x, y, B.LOW, { v: r.int(0, 11), s });
export function buildOverworld(def) {
  const z = new Zone('world', def.name, def.w, def.h), r = new Rng(def.seed || 7);
  z.fill(0, 0, z.w, z.h, G.GRASS, 0); z._route = new Uint8Array(z.w * z.h);
  const list = [{ id: 'wilds', name: def.wildName, gen: 'forest', x: 0, y: 0, w: z.w, h: z.h, ...def.wild }, ...def.regions].map(q => ({ ...q }));
  /* a town ends with a street, not half way through a garden */ for (const R of list) if (R.gen === 'city') { const m = R.metro, res = R.style === 'residential' || R.style === 'traditional', sw = m ? 11 : R.street || (res ? 5 : 7), sx = (R.block || (m ? 34 : res ? 20 : 26)) + sw, sy = (m ? R.depth || 26 : res ? 11 : 13) + sw; R.w = Math.max(1, Math.floor((R.w - sw) / sx)) * sx + sw; R.h = Math.max(1, Math.floor((R.h - sw) / sy)) * sy + sw; }
  list.forEach((R, k) => { R._idx = z.regions.length; z.regions.push(R); if (R.gen !== 'water' || R.named) each(z, R, (x, y, i) => { z.reg[i] = R._idx; }); (GEN[R.metro ? 'metro' : R.gen] || GEN.meadow)(z, R, r); });
  // sea border
  if (def.sea) for (let y = 0; y < z.h; y++) for (let x = 0; x < z.w; x++) { const e = Math.min(def.sea.e ? z.w - 1 - x : 99, def.sea.s ? z.h - 1 - y : 99) - def.sea.n - noise(x / 9, y / 9, 5) * 9, i = z.i(x, y), R = z.regions[z.reg[i]]; if (R.gen === 'city' || R.gen === 'campus') continue; if (e < 0) { z.set(x, y, G.WATER, B.WATER); z.deco[i] = 0; } else if (e < 4) { z.set(x, y, G.SAND, 0); z.deco[i] = 0; } }
  for (const p of def.rivers || []) carve(z, p.pts, p.w || 5, (i, x, y, e) => { const R = z.regions[z.reg[i]]; z.ground[i] = G.WATER; z.block[i] = B.WATER; z.deco[i] = 0; });
  for (const p of def.routes || []) carve(z, p.pts, p.w || 3, (i, x, y, e) => { z._route[i] = 1; const g = z.ground[i]; if (z.block[i] === B.WATER) { z.ground[i] = G.BRIDGE; z.block[i] = 0; z.deco[i] = 0; return; } if (z.block[i] === B.CLIFF) z.block[i] = 0; if (g === G.ROAD || g === G.WALK || g === G.PLAZA || g === G.STONE) return; z.ground[i] = p.g ?? G.DIRT; z.deco[i] = 0; z.block[i] = 0; }, p.wob ?? .7);
  for (const t of def.tracks || []) for (let x = t.x0; x <= t.x1; x++) for (let j = -1; j < 5; j++) { const i = z.i(x, t.y + j); if (!z.in(x, t.y + j) || z.regions[z.reg[i]].gen === 'city') continue; z.ground[i] = j < 1 || j > 2 ? G.GRAVEL : G.RAIL; z.deco[i] = 0; z.block[i] = 0; z._route[i] = 1; }
  highways(z, def, list);
  for (const L of def.landmarks || []) landmark(z, seat(z, L, list), r);
  // nothing tall may grow between a door and the camera
  z._keep = new Uint8Array(z.w * z.h); for (const p of z.portals) for (let j = 1; j < 9; j++) for (let i = -4; i <= 4; i++) if (z.in(p.x + i, p.y + j)) z._keep[z.i(p.x + i, p.y + j)] = j < 4 && i > -3 && i < 3 ? 2 : 1;
  for (const m in def.marks || {}) z.marks[m] = def.marks[m];
  for (const R of list) if (def.scenes !== 0 && R._wild) scenes(z, R, r);
  for (const R of list) { if (R.metro) GEN.metroFill(z, R, r); else if (R._cells) GEN.cityFill(z, R, r); else if (R.gen === 'campus') GEN.campusFill(z, R, r); }
  /* lamps along the open road, on the side where they hide nothing */ for (const L of z.links) for (let k = 0; k + 1 < L.pts.length; k++) { const [x0, y0] = L.pts[k].map(v => v / TS | 0), [x1, y1] = L.pts[k + 1].map(v => v / TS | 0), V = Math.abs(y1 - y0) > Math.abs(x1 - x0), a = Math.min(V ? y0 : x0, V ? y1 : x1) + 7, b = Math.max(V ? y0 : x0, V ? y1 : x1) - 6; for (let q = a, n = 0; q < b; q += 13, n++) { const x = V ? x0 + (n & 1 ? 3 : -3) : q, y = V ? q : y0 - 3; if (z.g(x, y) === G.WALK && z.regions[z.reg[z.i(x, y)]].gen !== 'city') place(z, 'lamp', x, y, B.LOW); } }
  for (const R of list) if (R._wild) wildFill(z, R, r);
  noGaps(z, def, r);
  for (const m in def.marks || {}) z.marks[m] = def.marks[m];
  // props: chests, altars, crafting etc. are entities; here only reserve free ground around marks
  for (const m in z.marks) { const q = z.marks[m], p = z.freeNear(q.x, q.y); q.px = p.x; q.py = p.y; }
  for (const p of z.portals) for (let j = 0; j < 2; j++) if (z.b(p.x, p.y + 1 + j) && z.b(p.x, p.y + 1 + j) !== B.WATER) z.set(p.x, p.y + 1 + j, null, 0);
  tidy(z, z._route); delete z._route; delete z._keep; finish(z); /* nothing grows on open water */ for (let i = 0; i < z.w * z.h; i++) if (z.ground[i] === G.WATER) z.deco[i] = 0; /* what stands where, once, before anybody breaks anything */ tileObjs(z); return z;
}
/** Two lanes and a pavement each side. Straight lines and square corners, from one town's street into another's. */
const HW = 7;
export const hwOf = R => ({ sw: R._sw, x: i => R.x + i * R._sx + R._sw / 2, y: j => R.y + j * R._sy + R._sw / 2, nx: Math.round((R.w - R._sw) / R._sx), ny: Math.round((R.h - R._sw) / R._sy) });
/** links: [town, side, street, town, side, street, ...bends]. A bend is one number: where the road turns, along the way it is going. Or [town, side, street, null, [x, y], ...]: a road to somewhere else. */
function highways(z, def, list) {
  z.links = []; const end = (id, side, k) => { const R = list.find(q => q.id === id); if (!R?._cells) throw new Error('no streets in ' + id); const g = hwOf(R); return side === 'n' ? { p: [g.x(k), g.y(0)], v: 1, R } : side === 's' ? { p: [g.x(k), g.y(g.ny)], v: 1, R } : side === 'w' ? { p: [g.x(0), g.y(k)], v: 0, R } : { p: [g.x(g.nx), g.y(k)], v: 0, R }; };
  for (const L of def.links || []) { const A = end(L[0], L[1], L[2]); let pts;
    if (L[3] === null) pts = [A.p, ...L.slice(4)]; else { const B = end(L[3], L[4], L[5]), a = A.p, b = B.p; pts = [a]; if (A.v && B.v) { if (Math.abs(a[0] - b[0]) > 1.5) { const m = L[6] ?? (a[1] + b[1]) / 2; pts.push([a[0], m], [b[0], m]); } } else if (!A.v && !B.v) { if (Math.abs(a[1] - b[1]) > 1.5) { const m = L[6] ?? (a[0] + b[0]) / 2; pts.push([m, a[1]], [m, b[1]]); } } else pts.push(A.v ? [a[0], b[1]] : [b[0], a[1]]); pts.push(b); }
    z.links.push({ pts: pts.map(p => [p[0] * TS, p[1] * TS]), a: L[0], b: L[3] });
    const town = (x, y) => z.regions[z.reg[z.i(x, y)]].gen === 'city', h = HW >> 1; for (let pass = 0; pass < 2; pass++) for (let k = 0; k + 1 < pts.length; k++) { const [x0, y0] = pts[k].map(Math.floor), [x1, y1] = pts[k + 1].map(Math.floor), V = Math.abs(y1 - y0) > Math.abs(x1 - x0), X0 = Math.min(x0, x1), X1 = Math.max(x0, x1), Y0 = Math.min(y0, y1), Y1 = Math.max(y0, y1); for (let y = Y0 - h; y <= Y1 + h; y++) for (let x = X0 - h; x <= X1 + h; x++) { if (!z.in(x, y)) continue; const ox = V ? Math.abs(x - (x0 + (y - y0) * (x1 - x0) / (y1 - y0 || 1))) : Math.max(X0 - x, x - X1, 0), oy = V ? Math.max(Y0 - y, y - Y1, 0) : Math.abs(y - (y0 + (x - x0) * (y1 - y0) / (x1 - x0 || 1))), o = Math.round(Math.max(ox, oy)); if (o > h) continue; const i = z.i(x, y); if (town(x, y)) { /* the pavement opens where the road comes in */ if (pass && o < h - 0 && z.ground[i] === G.WALK) { z.ground[i] = G.ROAD; z.deco[i] = 0; } continue; } const rail = z.ground[i] === G.RAIL; if (!pass) { if (z.ground[i] !== G.ROAD) { z.ground[i] = G.WALK; z.deco[i] = 0; } } else if (o < h) { z.ground[i] = G.ROAD; z.deco[i] = rail ? 0 : V ? x === Math.round(x0 + (y - y0) * (x1 - x0) / (y1 - y0 || 1)) && y > Y0 + 2 && y < Y1 - 2 ? DC.LANEV : 0 : y === Math.round(y0 + (x - x0) * (y1 - y0) / (x1 - x0 || 1)) && x > X0 + 2 && x < X1 - 2 ? DC.LANEH : 0; } z.block[i] = 0; z._route[i] = 1; } } }
}
function carve(z, pts, w, f, wob = 3) {
  for (let k = 0; k < pts.length - 1; k++) { const [x0, y0] = pts[k], [x1, y1] = pts[k + 1], n = Math.ceil(Math.hypot(x1 - x0, y1 - y0) * 1.5), px = -(y1 - y0), py = x1 - x0, m = Math.hypot(px, py) || 1; for (let i = 0; i <= n; i++) { const t = i / n, s = Math.sin(t * Math.PI) * (noise(t * n / 26, k, 31) - .5) * wob * 5, cx = x0 + (x1 - x0) * t + px / m * s, cy = y0 + (y1 - y0) * t + py / m * s; for (let j = -w; j <= w; j++) for (let q = -w; q <= w; q++) if (q * q + j * j <= w * w / 4 + .6) { const x = Math.round(cx + q), y = Math.round(cy + j); if (z.in(x, y)) f(z.i(x, y), x, y); } } }
}
/** In a city, a named building takes a place on the street: the front line of a block, like everything around it. */
function seat(z, L, list) {
  if (L.cell) { const R = list.find(R => R.id === L.in), c = R._cells.find(q => q[4] === L.cell[0] && q[5] === L.cell[1]), [bx, by, bw, bh] = c, w = L.w || bw, d = L.d || 10; return { ...L, exact: 1, w, d, x: bx + (L.side === 'r' ? bw - w : L.side === 'c' ? bw - w >> 1 : L.off || 0), y: by + bh - d }; }
  if (L.kind || L.fixed) return L; const R = list.filter(R => R._cells && !R.fixed && L.x >= R.x && L.x < R.x + R.w && L.y >= R.y && L.y < R.y + R.h).pop(); if (!R || !R.snap) return L; /* nothing is wider than the block it stands on */ const w = Math.min(L.w || 8, R._cells[0][2] - 3), d = L.d || 5; L = { ...L, w }; let b = null, bd = 1e9; for (const c of R._cells) { const n = c.used || 0; if (n + w + (n ? 3 : 2) > c[2]) continue; const q = Math.hypot(c[0] + c[2] / 2 - L.x, c[1] + c[3] / 2 - L.y); if (q < bd) { bd = q; b = c; } } if (!b) return L; const x = b[0] + (b.used || 0) + 2; b.used = (b.used || 0) + w + 5; return { ...L, x, y: b[1] + b[3] - d - 2 };
}
function landmark(z, L, r) {
  let { x, y, w = 8, d = 5, h = 48, style = 'office' } = L; const door0 = x + (L.door ?? w >> 1); if (!L.kind && !L.exact && w < 14) { const e = w < 10 ? 2 : 1; x -= e; w += e * 2; } if (!L.kind) L = { ...L, door: door0 - x }; const pad = L.pad ?? 1;
  for (let j = -1; j < d + 3; j++) for (let i = -pad; i < w + pad; i++) { const t = z.i(x + i, y + j); if (!z.in(x + i, y + j)) continue; if (z.block[t] && z.block[t] !== B.WATER) z.block[t] = 0; if (j >= d && L.ground !== undefined) { z.ground[t] = L.ground; z.deco[t] = 0; z.block[t] = 0; } }
  if (L.kind === 'prop') { place(z, L.prop, x, y, L.solid ?? B.SOLID, L.o); z.marks[L.id] = { x, y: y + 2 }; return; }
  if (L.kind === 'arch') { z.obj('torii', x * TS, y * TS, { v: 1, s: 1 }); z.set(x - 4, y - 1, null, B.LOW); z.set(x + 3, y - 1, null, B.LOW); z.marks[L.id] = { x, y: y + 1 }; return; }
  if (L.kind === 'cave') { z.fill(x, y, w, d, G.ROCK, B.CLIFF); const cx = x + (w >> 1); z.obj('cave', cx * TS + 8, (y + d) * TS, { v: L.v || 0 }); z.marks[L.id] = { x: cx, y: y + d + 1 }; for (let j = 0; j < 3; j++) for (let i = -1; i <= 1; i++) z.set(cx + i, y + d + j, G.DIRT, 0); if (L.to) z.portals.push({ x: cx, y: y + d - 1, to: L.to, name: L.name, req: L.req }); return; }
  if (L.kind === 'statue') { z.fill(x, y, 2, 1, null, B.SOLID); z.obj(L.prop, (x + 1) * TS, y * TS + 14, {}); z.marks[L.id] = { x, y: y + 2 }; return; }
  building(z, x, y, w, d, h, style, r, { sign: L.sign, name: L.name, door: L.door ?? w >> 1, floors: L.floors }); const dx = x + (L.door ?? w >> 1); z.marks[L.id] = { x: dx, y: y + d + 1 };
  for (let j = 0; j < 2; j++) z.set(dx, y + d + j, null, 0); if (L.to) z.portals.push({ x: dx, y: y + d - 1, to: L.to, name: L.name, req: L.req });
}
function finish(z) { // object lookup by chunk for the renderer
  z.objs.sort((a, b) => a.y - b.y); z.tallest = z.objs.reduce((m, o) => o.k === 'bld' ? Math.max(m, o.h) : m, 330); z.widest = z.objs.reduce((m, o) => o.k === 'bld' ? Math.max(m, o.w) : m, 256); if (!z.indoor && z.regions?.some(R => R?._sw)) buildStreets(z); z.chunks = new Map(); for (const o of z.objs) { const k = (o.x >> 8) + ',' + (o.y >> 8); let c = z.chunks.get(k); if (!c) z.chunks.set(k, c = []); c.push(o); }
}
// ---------------------------------------------------------------- interiors
/** What fills a room besides the things a pack asked for, by the look of its walls. */
const DECOR = {
  plaster: { wall: ['shelf', 'plant', 'tv', 'locker', 'fridge'], side: ['plant', 'locker', 'crate'], mid: ['table', 'sofa', 'rug', 'plant'] }, wood: { wall: ['shelf', 'shelf', 'plant', 'lantern'], side: ['plant', 'lantern', 'statue'], mid: ['table', 'rug', 'sofa'] }, tile: { wall: ['shelf', 'fridge', 'locker', 'cart'], side: ['plant', 'locker', 'vendin'], mid: ['cart', 'table', 'bench'] },
  brick: { wall: ['shelf', 'crate', 'barrel', 'counter'], side: ['barrel', 'crate', 'plant'], mid: ['table', 'table', 'rug'] }, shrine: { wall: ['shelf', 'lantern', 'statue', 'candle'], side: ['lantern', 'candle', 'statue'], mid: ['rug', 'table'] }, cave: { wall: ['crate', 'barrel', 'candle', 'crystal'], side: ['stalag', 'crate', 'candle'], mid: ['table', 'crate'] }, concrete: { wall: ['locker', 'crate', 'shelf'], side: ['barrel', 'locker'], mid: ['table', 'crate'] },
};
const GROW = { room: [1.9, 1.7], dungeon: [1.75, 1.75], station: [1.45, 1.4], arena: [1.3, 1.3] };
const IN = {
room(z, d, r) {
    const { w, h } = z, fl = d.floor ?? G.WOOD, kx = w / (z.w0 || w), ky = h / (z.h0 || h); z.fill(0, 0, w, h, G.VOID, B.WALL); z.fill(1, 3, w - 2, h - 4, fl, 0); const ex = w >> 1; z.set(ex, h - 1, fl, 0); z.exit = { x: ex, y: h - 1 }; z.start = { x: ex, y: h - 3 };
    // wall furniture stays against its wall; the middle of the room spreads out
    for (const f of d.furn || []) { const [k, fx0, fy0, fw = 1] = f, [a, b] = footOf(k), n = a ? Math.max(fw, a) : fw, fx = Math.min(w - 1 - n, Math.max(1, Math.round(fx0 * kx))), fy = fy0 <= 4 ? fy0 : Math.min(h - 3, Math.round(fy0 * ky)); if (a) z.fill(fx, fy - Math.max(1, b) + 1, n, Math.max(1, b), null, B.LOW); z.obj(k, fx * TS + 8 * n, fy * TS + 14, { v: f[4] || 0, w: n, ...(a ? {} : { flat: 1 }) }); }
    const keep = new Set(); for (const m in d.marks || {}) { const q = d.marks[m]; for (let b = -2; b <= 3; b++) for (let a = -2; a <= 2; a++) keep.add(z.i(Math.round(q.x * kx) + a, Math.round(q.y * ky) + b)); } for (let y = h - 6; y < h; y++) for (let x = ex - 2; x <= ex + 2; x++) keep.add(z.i(x, y));
    const L = d.fill || DECOR[d.wall || 'plaster'] || DECOR.plaster, put = (k, x, y, w1 = 1) => { const [a, b] = footOf(k), n = Math.max(1, a, w1); for (let j = -b; j <= 1; j++) for (let i = -1; i <= n; i++) if (z.b(x + i, y + j) && !(j === -b && y <= 3) || keep.has(z.i(x + i, y + j))) return false; if (x < 1 || x + n > w - 1 || y > h - 3) return false; if (a) z.fill(x, y - Math.max(1, b) + 1, n, Math.max(1, b), null, B.LOW); z.obj(k, x * TS + 8 * n, y * TS + 14, { v: r.int(0, 3), w: n, ...(a ? {} : { flat: 1 }) }); return true; };
    for (let x = 2; x < w - 4; x += r.int(4, 6)) { const k = r.pick(L.wall); put(k, x, 3 + (footOf(k)[1] > 1 ? 1 : 0), /shelf|counter/.test(k) ? 3 : 1); } for (let y = 6; y < h - 4; y += r.int(3, 4)) { put(r.pick(L.side), 1, y); put(r.pick(L.side), w - 2 - Math.max(0, footOf('plant')[0] - 1), y); } for (let y = 7; y < h - 5; y += 5) for (let x = 5; x < w - 8; x += r.int(7, 10)) if (r.chance(.75)) { const k = r.pick(L.mid); put(k, x, y, k === 'table' ? 3 : k === 'rug' ? 4 : 1); }
  },
  /** Storeys of storefronts around a long concourse, each floor its own place. */
  mall(z, d, r) {
    const { w, h } = z; z.fill(0, 0, w, h, G.VOID, B.WALL); z.fill(1, 3, w - 2, h - 4, G.TILE, 0); const ex = w >> 1; z.set(ex, h - 1, G.TILE, 0); z.set(ex - 1, h - 1, G.TILE, 0); z.exit = { x: ex, y: h - 1 }; z.start = { x: ex, y: h - 4 };
    const theme = d.shops || ['fashion', 'books', 'arcade', 'cafe', 'games', 'food', 'home', 'fashion'], unit = (x, y, uw, uh, th) => { z.fill(x, y, uw, uh, G.VOID, B.WALL); z.fill(x + 1, y + 3, uw - 2, uh - 4, th === 'cafe' || th === 'books' ? G.WOOD : th === 'arcade' ? G.CONC : G.TILE, 0); const dx = x + (uw >> 1); for (let i = -3; i <= 3; i++) z.set(dx + i, y + uh - 1, G.TILE, 0); const F = { fashion: ['rack', 'rack', 'shelf'], books: ['shelf', 'shelf', 'table'], arcade: ['arcade', 'arcade', 'vendin'], cafe: ['table', 'sofa', 'plant'], games: ['arcade', 'shelf', 'tv'], food: ['table', 'table', 'fridge'], home: ['bed', 'sofa', 'plant'] }[th] || ['shelf']; const p = (k, X, Y, n = 1) => { const [a, b] = footOf(k), m = Math.max(1, a, n); if (!z.free(X, Y - Math.max(1, b) + 1, m, Math.max(1, b)) || X + m > x + uw - 1) return; if (a) z.fill(X, Y - Math.max(1, b) + 1, m, Math.max(1, b), null, B.LOW); z.obj(k, X * TS + 8 * m, Y * TS + 14, { v: r.int(0, 3), w: m }); }; for (let X = x + 2; X < x + uw - 4; X += 4) p(F[0], X, y + 3 + (footOf(F[0])[1] > 1 ? 1 : 0), F[0] === 'shelf' ? 3 : 1); for (let Y = y + 6; Y < y + uh - 3; Y += 3) for (let X = x + 2; X < x + uw - 4; X += r.int(4, 6)) if (Math.abs(X + 1 - dx) > 2 || Y < y + uh - 5) { const k = r.pick(F); p(k, X, Y, k === 'table' || k === 'shelf' ? 3 : 1); } p('counter', x + uw - 5, y + 5, 3); };
    const uw = 17, n = Math.floor((w - 2) / uw), pad = (w - n * uw) >> 1; let k = 0; for (let i = 0; i < n; i++) unit(pad + i * uw, 0, uw - 1, 14, theme[k++ % theme.length]); const y2 = h - 21; for (let i = 0; i < n; i++) { const x = pad + i * uw; if (Math.abs(x + uw / 2 - ex) < uw * .8) continue; unit(x, y2, uw - 1, 14, theme[k++ % theme.length]); }
    const mid = (14 + y2) >> 1; for (let x = 6; x < w - 6; x += 9) { const q = r.pick(['plant', 'bench', 'plant', 'vendin', 'kiosk', 'mapb']); if (Math.abs(x - ex) > 6) { const [a] = footOf(q); z.fill(x, mid, a, 1, null, B.LOW); z.obj(q, x * TS + 8 * a, mid * TS + 14, { v: r.int(0, 3) }); } } place(z, 'fountain', ex, mid, B.LOW); z.marks[z.id + ':up'] = { x: 6, y: mid + 3 }; z.marks[z.id + ':down'] = { x: w - 7, y: mid + 3 }; z.marks[z.id] = { x: ex, y: mid + 4 }; z.marks[z.id + ':shop'] = { x: pad + (uw >> 1), y: 11 }; z.marks[z.id + ':back'] = { x: pad + uw * (n - 1) + (uw >> 1), y: 11 };
  },
  /** Ticket hall at the bottom, one platform for each line above it, and a passage over the tracks at the west end. */
  stop(z, d, r) {
    const { w, h } = z, L = z.lines = d.lines; z.fill(0, 0, w, h, G.VOID, B.WALL); z.fill(1, 3, w - 2, h - 4, G.TILE, 0); const ex = w >> 1; for (const i of [-1, 0]) z.set(ex + i, h - 1, G.TILE, 0); z.exit = { x: ex, y: h - 1 }; z.start = { x: ex, y: h - 4 }; const thing = (k, x, y, o) => place(z, k, x, y, B.LOW, { v: r.int(0, 3), ...o });
    z.bays = []; L.forEach((id, j) => { const y = 4 + j * 14; z.fill(1, y, w - 2, 4, G.RAIL, B.LOW); z.fill(2, y, 5, 4, G.CONC, 0); for (let x = 8; x < w - 2; x++) z.deco[z.i(x, y + 4)] = DC.EDGE; z.bays.push({ line: id, y, x0: 9, x1: w - 3 }); for (let x = 12; x < w - 8; x += 11) { thing('pillar', x, y + 9); if ((x / 11 | 0) & 1) thing('bench', x + 5, y + 9); } thing('vendin', w - 5, y + 9); thing('mapb', 10, y + 9); z.marks[z.id + ':' + id] = { x: ex, y: y + 7 }; });
    const y0 = 4 + L.length * 14 + 1; for (let x = 6; x < w - 6; x += 3) if (Math.abs(x - ex) > 1) thing('ticketg', x, y0); for (let x = 8; x < w - 8; x += 9) thing(r.pick(['kiosk', 'vendin', 'ticket', 'plant', 'bench', 'locker']), x, y0 + 5 + (x & 3)); thing('ticket', ex - 9, y0 + 3); thing('mapb', ex + 8, y0 + 3); z.marks[z.id] = { x: ex, y: y0 + 4 }; z.rooms0 = 1;
  },
  /** Inside a train. The doors are on the south side and only mean something when it has stopped. */
  car(z, d) { const { w, h } = z; z.fill(0, 0, w, h, G.VOID, B.WALL); z.fill(1, 3, w - 2, h - 5, G.TILE, 0); z.exit = { x: -1, y: -1 }; z.start = { x: w >> 1, y: 5 }; for (let x = 3; x < w - 6; x += 12) { for (const i of [0, 4]) { z.fill(x + i, 3, 3, 1, null, B.LOW); z.obj('sofa', (x + i) * TS + 24, 3 * TS + 14, {}); } } z.train = d.train; z.marks[z.id] = z.start; },
  // rooms + corridors dungeon, flavoured by theme
  dungeon(z, d, r) {
    const { w, h } = z; z.fill(0, 0, w, h, G.VOID, B.WALL); const rooms = [], fl = d.floor ?? G.CONC, n = d.rooms || 9; const carveR = (x, y, a, b) => z.fill(x, y, a, b, fl, 0);
    for (let t = 0; t < 400 && rooms.length < n; t++) { const a = r.int(14, 24), b = r.int(11, 18), x = r.int(2, w - a - 3), y = r.int(4, h - b - 4); if (rooms.some(q => x < q.x + q.w + 3 && q.x < x + a + 3 && y < q.y + q.h + 5 && q.y < y + b + 5)) continue; rooms.push({ x, y, w: a, h: b, cx: x + (a >> 1), cy: y + (b >> 1) }); }
    rooms.sort((a, b) => b.y + b.h - a.y - a.h); const ord = [rooms.shift()]; while (rooms.length) { const l = ord[ord.length - 1]; rooms.sort((a, b) => Math.hypot(a.cx - l.cx, a.cy - l.cy) - Math.hypot(b.cx - l.cx, b.cy - l.cy)); ord.push(rooms.shift()); }
    for (const q of ord) carveR(q.x, q.y, q.w, q.h); const cor = (a, b) => { let x = a.cx, y = a.cy; while (x !== b.cx) { z.fill(x - 2, y - 2, 5, 5, fl, 0); x += Math.sign(b.cx - x); } while (y !== b.cy) { z.fill(x - 2, y - 2, 5, 5, fl, 0); y += Math.sign(b.cy - y); } }; for (let i = 1; i < ord.length; i++) cor(ord[i - 1], ord[i]); if (ord.length > 5) cor(ord[1], ord[4]);
    const q = ord[0]; z.exit = { x: q.cx, y: q.y + q.h }; z.set(q.cx, q.y + q.h, fl, 0); z.start = { x: q.cx, y: q.y + q.h - 2 }; z.rooms = ord; const last = ord[ord.length - 1]; z.marks.boss = { x: last.cx, y: last.cy }; z.marks.mid = { x: ord[ord.length >> 1].cx, y: ord[ord.length >> 1].cy };
    const P = { hospital: ['bed', 'locker', 'cart', 'debris'], sewer: ['pipe', 'debris', 'barrel'], station: ['pillar', 'bench', 'vendin', 'bin', 'debris'], shrine: ['lantern', 'statue', 'candle'], organic: ['growth', 'bonepile', 'growth'], cave: ['crystal', 'rock', 'stalag'], lab: ['locker', 'crate', 'pipe', 'cart'], school: ['desk', 'locker', 'debris'] }[d.theme || 'sewer'];
    ord.forEach((q, i) => { if (!i) return; for (let k = 0; k < q.w * q.h * .03; k++) { const tx = q.x + r.int(0, q.w - 1), ty = q.y + r.int(1, q.h - 1); if (Math.abs(tx - q.cx) < 2 || Math.abs(ty - q.cy) < 2 || !z.free(tx - 1, ty - 2, 4, 4)) continue; place(z, r.pick(P), tx, ty, B.SOLID, { v: r.int(0, 3) }); } });
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (!z.b(x, y)) { const v = r.next(); z.deco[z.i(x, y)] = v < .02 ? DC.CRACK : v < .028 && d.theme !== 'station' ? DC.BLOOD : v < .04 && d.theme === 'cave' ? DC.PEBBLE : 0; }
  },
  // long underground platforms joined by concourses
  station(z, d, r) {
    const { w, h } = z; z.fill(0, 0, w, h, G.VOID, B.WALL); const n = d.floors || 3, fh = Math.floor((h - 6) / n), xs = [];
    for (let f = 0; f < n; f++) { const y = h - 4 - (f + 1) * fh + 3, a = fh - 4; z.fill(3, y, w - 6, a, G.TILE, 0); if (f % 2) { const ry = y + (a >> 1) - 1; z.fill(3, ry, w - 6, 3, G.RAIL, B.LOW); for (const bx of [8, w >> 1, w - 11]) z.fill(bx, ry, 3, 3, G.CONC, 0); if (!d.noTrain) { z.fill(14, ry + 1, 18, 1, null, B.SOLID); z.obj('train', 23 * TS, (ry + 2) * TS + 8, { w: 18 * TS }); } } for (let x = 7; x < w - 6; x += 8) { place(z, 'pillar', x, y + 2); if (f % 2 === 0) place(z, r.pick(['bench', 'vendin', 'bin', 'ticket']), x + 3, y + 1, B.LOW); } const sx = f % 2 ? 6 : w - 9; if (f < n - 1) { z.fill(sx, y - 5, 3, 6, G.STONE, 0); } xs.push({ x: w >> 1, y: y + a - 2 }); z.marks['f' + (f + 1)] = { x: w >> 1, y: y + a - 2 }; }
    const yb = h - 4 - fh + 3 + fh - 4; z.exit = { x: w >> 1, y: yb }; z.set(z.exit.x, z.exit.y, G.TILE, 0); z.start = { x: w >> 1, y: yb - 2 }; z.marks.boss = xs[n - 1]; z.marks.mid = xs[n >> 1]; z.rooms = xs.map(q => ({ x: 6, y: q.y - fh + 7, w: w - 12, h: fh - 6, cx: q.x, cy: q.y - 2 }));
  },
  arena(z, d, r) { const { w, h } = z; z.fill(0, 0, w, h, G.VOID, B.WALL); for (let y = 3; y < h - 1; y++) for (let x = 1; x < w - 1; x++) { const a = (x - w / 2) / (w / 2 - 1), b = (y - h / 2 - 1) / (h / 2 - 2); if (a * a + b * b < 1) z.set(x, y, d.floor ?? G.STONE, 0); } z.exit = { x: w >> 1, y: h - 2 }; for (let j = 1; j < 5; j++) z.set(w >> 1, h - 1 - j, d.floor ?? G.STONE, 0); z.start = { x: w >> 1, y: h - 5 }; z.marks.boss = { x: w >> 1, y: (h >> 1) - 3 }; z.marks.mid = z.marks.boss; },
};
export function buildInterior(d) {
  const k = d.grow === 0 ? [1, 1] : GROW[d.gen || 'room'] || [1, 1], w0 = d.w || 16, h0 = d.h || 12, z = new Zone(d.id, d.name, Math.round(w0 * k[0]), Math.round(h0 * k[1]), { indoor: true, light: d.light ?? .75, wall: d.wall || 'plaster', theme: d.theme, w0, h0, dungeon: /^(dungeon|station|arena)$/.test(d.gen || 'room'), kind: d.gen || 'room' }); const r = new Rng(hashStr(d.id) + (d.seed || 0));
  const R = { id: d.id, name: d.name, safe: (d.gen === 'room' || d.gen === 'mall') && !d.unsafe, civ: d.civ || 0, level: d.level || [1, 1], mobs: d.mobs, pvp: d.pvp, music: d.music, boss: d.boss, density2: d.count }; z.regions.push(R); z.reg.fill(1); IN[d.gen || 'room'](z, d, r);
  z.portals.push({ x: z.exit.x, y: z.exit.y, to: null, name: 'Exit', exit: 1 }); if (d.train) z.portals.pop(); for (const B1 of z.bays || []) for (let x = B1.x0 + 5; x < B1.x1 - 4; x += 12) z.portals.push({ x, y: B1.y + 3, to: null, train: B1.line, name: 'the train' }); if (d.train) for (let x = 8; x < z.w - 4; x += 12) { z.set(x, z.h - 2, G.TILE, 0); z.set(x + 1, z.h - 2, G.TILE, 0); z.portals.push({ x, y: z.h - 2, to: null, off: d.train, name: 'the platform' }); } for (const D of d.doors || []) { const q = z.marks[D.at], f = z.freeNear(q.x + (D.dx || 0), q.y), x = f.x / TS | 0, y = f.y / TS | 0; z.portals.push({ x, y, to: D.to, name: D.name, req: D.req, inner: 1 }); z.obj(D.prop || 'gate', x * TS + 8, y * TS + 14, {}); } for (const m in d.marks || {}) z.marks[m] = { ...d.marks[m], x: Math.round(d.marks[m].x * z.w / w0), y: Math.round(d.marks[m].y * z.h / h0) }; for (const m in z.marks) { const q = z.marks[m], p = z.freeNear(q.x, q.y); q.px = p.x; q.py = p.y; } finish(z); return z;
}
/** The next door to take from one place toward another, however many rooms lie between. */
export function hop(zones, from, to) { if (from === to) return null; const seen = new Set([from]), q = (zones[from]?.portals || []).filter(p => p.to).map(p => [p.to, p]); while (q.length) { const [id, first] = q.shift(); if (id === to) return first; if (seen.has(id)) continue; seen.add(id); for (const p of zones[id]?.portals || []) if (p.to && !seen.has(p.to)) q.push([p.to, first]); } return null; }
export function buildWorld(pack) {
  const zones = {}; zones.world = buildOverworld(pack.world); for (const d of [...pack.interiors, ...carsOf(pack)]) zones[d.id] = buildInterior(d);
  for (const id in zones) for (const p of zones[id].portals) if (p.to && p.to !== 'world' && zones[p.to] && p.tx === undefined && !(p.to === id)) { const t = zones[p.to], back = t.portals.find(q => q.to === null); if (back) { back.to = id; back.tx = p.x * TS + 8; back.ty = (p.y + 1) * TS + 10; } const s = t.freeNear(t.start.x, t.start.y); p.tx = s.x; p.ty = s.y; }
  return zones;
}
/** Resolve "zone:mark" or "mark" to a position. */
export function resolveMark(zones, ref) { if (!ref) return null; if (typeof ref === 'object') return ref; const k = ref.indexOf('/'); const z = k > 0 ? zones[ref.slice(0, k)] : zones.world, m = z?.marks[k > 0 ? ref.slice(k + 1) : ref]; return m ? { zone: z.id, x: m.px, y: m.py } : null; }
