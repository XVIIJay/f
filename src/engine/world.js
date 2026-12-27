// Deterministic world builder. A content pack describes regions/landmarks/routes; this turns them into tiles.
// Server and every client run it from the same pack + seed, so maps never travel over the wire.
import { Rng, noise, rnd2, clamp, hashStr } from './util.js';
export const TS = 16;
export const G = { VOID: 0, GRASS: 1, FOREST: 2, DIRT: 3, ROAD: 4, WALK: 5, PLAZA: 6, SAND: 7, WATER: 8, WOOD: 9, TATAMI: 10, TILE: 11, CONC: 12, CURSED: 13, STONE: 14, GRAVEL: 15, BRIDGE: 16, RAIL: 17, FLESH: 18, DRY: 19, ROCK: 20, MOSS: 21 };
export const B = { FREE: 0, SOLID: 1, WATER: 2, CLIFF: 3, LOW: 4, WALL: 5 };
export const DC = { NONE: 0, LANEH: 1, LANEV: 2, CROSSH: 3, CROSSV: 4, FLOWER: 5, TUFT: 6, CRACK: 7, LEAF: 8, BLOOD: 9, DRAIN: 10, PEBBLE: 11, PETAL: 12, SIGIL: 13, LINE: 14, MUSH: 15 };
export class Zone {
  constructor(id, name, w, h, o = {}) { this.id = id; this.name = name; this.w = w; this.h = h; this.ground = new Uint8Array(w * h); this.block = new Uint8Array(w * h); this.deco = new Uint8Array(w * h); this.reg = new Uint8Array(w * h); this.objs = []; this.portals = []; this.marks = {}; this.regions = [null]; Object.assign(this, { indoor: false, light: 1, wall: 'concrete' }, o); }
  i(x, y) { return y * this.w + x; }
  in(x, y) { return x >= 0 && y >= 0 && x < this.w && y < this.h; }
  g(x, y) { return this.in(x, y) ? this.ground[y * this.w + x] : 0; }
  b(x, y) { return this.in(x, y) ? this.block[y * this.w + x] : 1; }
  set(x, y, g, b) { if (!this.in(x, y)) return; const i = y * this.w + x; if (g !== undefined && g !== null) this.ground[i] = g; if (b !== undefined) this.block[i] = b; }
  fill(x, y, w, h, g, b) { for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) this.set(i, j, g, b); }
  free(x, y, w = 1, h = 1) { for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) if (this.b(i, j)) return false; return true; }
  solid(px, py) { const b = this.b(Math.floor(px / TS), Math.floor(py / TS)); return b !== 0; }
  shotBlocked(px, py) { const b = this.b(Math.floor(px / TS), Math.floor(py / TS)); return b === 1 || b === 3 || b === 5; }
  regionAt(px, py) { return this.regions[this.reg[clamp(Math.floor(py / TS), 0, this.h - 1) * this.w + clamp(Math.floor(px / TS), 0, this.w - 1)]] || this.regions[1]; }
  /** Move a small body with wall sliding. Mutates e. */
  move(e, dx, dy, r = 5) {
    const hit = (x, y) => this.solid(x - r, y - 3) || this.solid(x + r, y - 3) || this.solid(x - r, y + 3) || this.solid(x + r, y + 3);
    let bumped = false; const n = Math.max(1, Math.ceil(Math.max(Math.abs(dx), Math.abs(dy)) / 6)); dx /= n; dy /= n;
    for (let k = 0; k < n; k++) { const stuck = hit(e.x, e.y); if (dx) { if (stuck || !hit(e.x + dx, e.y)) e.x += dx; else bumped = true; } if (dy) { if (stuck || !hit(e.x, e.y + dy)) e.y += dy; else bumped = true; } }
    e.x = clamp(e.x, 8, this.w * TS - 8); e.y = clamp(e.y, 8, this.h * TS - 8); return bumped;
  }
  freeNear(tx, ty, max = 14) { for (let r = 0; r <= max; r++) for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) { if (Math.max(Math.abs(i), Math.abs(j)) !== r) continue; if (this.in(tx + i, ty + j) && !this.b(tx + i, ty + j) && !this.b(tx + i, ty + j + 1) | 0 && this.g(tx + i, ty + j)) return { x: (tx + i) * TS + 8, y: (ty + j) * TS + 8 }; } return { x: tx * TS + 8, y: ty * TS + 8 }; }
  los(a, b) { const d = Math.hypot(b.x - a.x, b.y - a.y), n = Math.ceil(d / 10); for (let i = 1; i < n; i++) if (this.shotBlocked(a.x + (b.x - a.x) * i / n, a.y + (b.y - a.y) * i / n)) return false; return true; }
  obj(k, x, y, o) { const q = { k, x, y, ...o }; this.objs.push(q); return q; }
  /** Bounded A*; returns waypoints in px or null. */
  path(a, b, limit = 1400) {
    const W = this.w, sx = a.x / TS | 0, sy = a.y / TS | 0, t = this.freeNear(b.x / TS | 0, b.y / TS | 0, 4), gx = t.x / TS | 0, gy = t.y / TS | 0; if (sx === gx && sy === gy) return [];
    const open = [[0, sy * W + sx]], cost = new Map([[sy * W + sx, 0]]), from = new Map(); let n = 0, best = sy * W + sx, bh = 1e9;
    const push = q => { open.push(q); let i = open.length - 1; while (i) { const p = (i - 1) >> 1; if (open[p][0] <= open[i][0]) break; [open[p], open[i]] = [open[i], open[p]]; i = p; } };
    const pop = () => { const r = open[0], l = open.pop(); if (open.length) { open[0] = l; let i = 0; for (;;) { let c = i * 2 + 1; if (c >= open.length) break; if (c + 1 < open.length && open[c + 1][0] < open[c][0]) c++; if (open[i][0] <= open[c][0]) break; [open[c], open[i]] = [open[i], open[c]]; i = c; } } return r; };
    while (open.length && n++ < limit) { const c = pop()[1], x = c % W, y = c / W | 0; const h0 = Math.abs(x - gx) + Math.abs(y - gy); if (h0 < bh) { bh = h0; best = c; } if (x === gx && y === gy) break; const g0 = cost.get(c); for (const [i, j, w] of [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, 1.41], [1, -1, 1.41], [-1, 1, 1.41], [-1, -1, 1.41]]) { const nx = x + i, ny = y + j; if (this.b(nx, ny) || (i && j && (this.b(x + i, y) || this.b(x, y + j)))) continue; const k = ny * W + nx, g = g0 + w; if (g < (cost.get(k) ?? 1e9)) { cost.set(k, g); from.set(k, c); push([g + Math.hypot(nx - gx, ny - gy), k]); } } }
    const out = []; let c = best; while (from.has(c)) { out.push({ x: (c % W) * TS + 8, y: (c / W | 0) * TS + 8 }); c = from.get(c); } return out.reverse();
  }
}
const SIGNS = 12;
function building(z, x, y, w, d, h, style, r, o = {}) { // x,y = top-left tile of footprint
  z.fill(x, y, w, d, G.CONC, B.SOLID);
  return z.obj('bld', x * TS, (y + d) * TS, { w: w * TS, d: d * TS, h, style, v: r.int(0, 9999), sign: o.sign, lit: r.next(), door: o.door ?? (w >> 1), ...(o.name ? { name: o.name } : {}) });
}
const place = (z, k, tx, ty, solid = B.SOLID, o = {}) => { if (!z.in(tx, ty) || z.b(tx, ty)) return false; if (solid) z.set(tx, ty, null, solid); z.obj(k, tx * TS + 8, ty * TS + 14, o); return true; };

const GEN = {
  city(z, R, r) {
    const { x, y, w, h } = R, st = R.style || 'downtown', res = st === 'residential' || st === 'traditional', sw = R.street || (res ? 4 : 6), bw = R.block || (res ? 17 : 21), bh = res ? 9 : 8, base = res ? (st === 'traditional' ? G.GRAVEL : G.GRASS) : G.PLAZA;
    z.fill(x, y, w, h, base, 0); for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) if (z.in(x + i, y + j)) z.deco[z.i(x + i, y + j)] = base === G.GRASS && r.chance(.05) ? DC.TUFT : 0;
    const road = st === 'traditional' ? G.STONE : G.ROAD, side = st === 'traditional' ? G.STONE : G.WALK;
    const sx = bw + sw, sy = bh + sw;
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      const a = i % sx, b = j % sy, vx = a < sw, vy = b < sw; if (!vx && !vy) continue;
      const ex = vx && (a === 0 || a === sw - 1), ey = vy && (b === 0 || b === sw - 1); const isRoad = (vx && !ex) || (vy && !ey); z.set(x + i, y + j, isRoad ? road : side, 0);
      const k = z.i(x + i, y + j); z.deco[k] = 0; if (road !== G.ROAD) continue;
      if (isRoad) { const m = sw >> 1; if (vx && !vy && a === m && !ex) z.deco[k] = DC.LANEV; if (vy && !vx && b === m && !ey) z.deco[k] = DC.LANEH; if (!res) { if (vx && !ex && !vy && (b === sw || b === sy - 1)) z.deco[k] = DC.CROSSV; if (vy && !ey && !vx && (a === sw || a === sx - 1)) z.deco[k] = DC.CROSSH; } if (r.chance(.004)) z.deco[k] = DC.DRAIN; if (r.chance(.012)) z.deco[k] = z.deco[k] || DC.CRACK; }
    }
    if (!res) for (let q = 0; q < (R.scramble ? 1 : 0); q++) { // signature multi-way crossing
      const cx = x + Math.floor(w / sx / 2) * sx, cy = y + Math.floor(h / sy / 2) * sy; z.fill(cx - 5, cy - 4, sw + 10, sw + 8, G.ROAD, 0); for (let j = -4; j < sw + 4; j++) for (let i = -5; i < sw + 5; i++) { const k = z.i(cx + i, cy + j); z.deco[k] = j < -1 || j > sw ? DC.CROSSV : i < -2 || i > sw + 1 ? DC.CROSSH : 0; } z.marks[R.id + ':cross'] = { x: cx + 3, y: cy + 3 }; }
    R._cells = [];
    for (let j = 0; j * sy + sw + bh <= h; j++) for (let i = 0; i * sx + sw + bw <= w; i++) R._cells.push([x + i * sx + sw, y + j * sy + sw, bw, bh]);
  },
  cityFill(z, R, r) {
    const st = R.style || 'downtown', res = st === 'residential' || st === 'traditional';
    for (const [bx, by, bw, bh] of R._cells || []) {
      if (!res && r.chance(.1)) { // pocket park
        z.fill(bx, by, bw, bh, G.GRASS); for (let k = 0; k < 9; k++) { const tx = bx + r.int(1, bw - 2), ty = by + r.int(1, bh - 1); if (z.free(tx - 1, ty - 1, 3, 2)) place(z, r.pick(['cherry', 'oak', 'bush']), tx, ty); } place(z, 'bench', bx + 4, by + bh - 2, B.LOW); continue; }
      let x = bx; while (x < bx + bw - 3) { let w = r.int(4, res ? 6 : 7); w = Math.min(w, bx + bw - x); if (bx + bw - x - w < 4 && bx + bw - x - w > 0) w = Math.min(bx + bw - x, 9); if (w < 4) break; const d = res ? r.int(3, 4) : r.int(3, 5), y = by + bh - d - (res ? 2 : 1);
        if (z.free(x, y, w, d) && !(R.ruin && r.chance(.25))) { building(z, x, y, w - (res ? 1 : 0), d, res ? r.int(24, 32) : r.pick([38, 44, 52, 58]) + (st === 'downtown' ? r.int(0, 2) * 7 : 0), R.ruin ? 'ruin' : st === 'residential' ? 'house' : st === 'traditional' ? 'machiya' : st === 'industrial' ? 'warehouse' : r.chance(.45) ? 'shop' : 'office', r, { sign: r.int(0, SIGNS) });
          if (res && r.chance(.6)) place(z, r.pick(['bush', 'pot', 'bike', 'mail']), x + w - 1, y + d - 1, B.LOW); if (res && r.chance(.35)) place(z, r.pick(['oak', 'cherry', 'pine']), x + 1, y - 1); }
        x += w; }
    }
    const { x, y, w, h } = R; for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { const tx = x + i, ty = y + j, g = z.g(tx, ty); if (g === G.WALK && !z.b(tx, ty)) { const up = z.g(tx, ty - 1), dn = z.g(tx, ty + 1), lf = z.g(tx - 1, ty), rt = z.g(tx + 1, ty); if (((tx + ty * 3) % 9 === 0) && (up === G.ROAD || dn === G.ROAD || lf === G.ROAD || rt === G.ROAD)) { const k = r.next(); place(z, k < .62 ? 'lamp' : k < .7 ? 'bin' : k < .8 ? 'vend' : k < .9 ? 'planter' : 'signpost', tx, ty, k < .62 || k > .9 ? B.LOW : B.SOLID); } } else if (g === G.ROAD && !z.b(tx, ty) && !z.deco[z.i(tx, ty)] && r.chance(R.ruin ? .008 : .0045) && z.free(tx, ty, 3, 2) && z.g(tx + 2, ty) === G.ROAD && z.g(tx + 2, ty + 1) === G.ROAD) { z.fill(tx, ty, 3, 1, null, B.LOW); z.obj('car', tx * TS + 24, ty * TS + 15, { v: r.int(0, 9), wreck: !!R.ruin }); } }
  },
  forest(z, R, r) { wild(z, R, r, { dens: R.density ?? .55, tree: R.trees || ['canopy'], floor: R.floor ?? G.FOREST }); },
  meadow(z, R, r) { wild(z, R, r, { dens: R.density ?? .12, tree: R.trees || ['oak', 'cherry'], floor: R.floor ?? G.GRASS }); },
  mountain(z, R, r) { wild(z, R, r, { dens: R.density ?? .3, tree: R.trees || ['pine'], floor: R.floor ?? G.DRY, cliff: R.cliff ?? .5 }); },
  coast(z, R, r) { wild(z, R, r, { dens: .03, tree: ['palm'], floor: G.SAND }); },
  campus(z, R, r) {
    const { x, y, w, h } = R; each(z, R, (tx, ty, i) => { z.ground[i] = G.GRASS; z.block[i] = 0; z.deco[i] = r.chance(.05) ? DC.TUFT : r.chance(.02) ? DC.FLOWER : 0; });
    const cx = x + (w >> 1), cy = y + (h >> 1); z.fill(cx - 3, y + 6, 6, h - 6, G.STONE, 0); z.fill(x + 6, cy - 2, w - 12, 5, G.STONE, 0); z.fill(cx - 11, cy - 6, 22, 13, G.STONE, 0);
    for (let i = 0; i < 4; i++) { z.obj('torii', cx * TS, (y + h - 4 - i * 7) * TS, { v: 0, s: 1 }); z.set(cx - 3, y + h - 5 - i * 7, null, B.LOW); z.set(cx + 2, y + h - 5 - i * 7, null, B.LOW); }
    R._ring = { x: cx, y: cy }; for (const [dx, dy] of [[-10, -6], [9, -6], [-10, 5], [9, 5]]) place(z, 'lantern', cx + dx, cy + dy, B.LOW);
    // training field
    const fx = x + w - 30, fy = y + h - 24; z.fill(fx, fy, 24, 16, G.DIRT, 0); for (let i = 0; i < 24; i++) { z.deco[z.i(fx + i, fy)] = DC.LINE; z.deco[z.i(fx + i, fy + 15)] = DC.LINE; } for (let i = 0; i < 4; i++) place(z, 'dummy', fx + 4 + i * 5, fy + 4, B.LOW); place(z, 'weights', fx + 3, fy + 12, B.LOW); place(z, 'weights', fx + 7, fy + 12, B.LOW); z.marks[R.id + ':field'] = { x: fx + 12, y: fy + 9 }; z.marks[R.id + ':yard'] = { x: cx, y: cy + 2 }; z.marks[R.id + ':gate'] = { x: cx, y: y + h - 3 };
  },
  campusFill(z, R, r) { const { x, y, w, h } = R; for (let k = 0; k < w * h * .02; k++) { const tx = x + r.int(1, w - 3), ty = y + r.int(2, h - 2); if ([G.GRASS].includes(z.g(tx, ty)) && z.free(tx - 1, ty - 2, 4, 4) && z.g(tx, ty + 1) === G.GRASS) place(z, r.pick(R.trees || ['cherry', 'pine', 'maple', 'bush', 'rock']), tx, ty); } for (let j = y + 8; j < y + h - 6; j += 7) for (const s of [-4, 3]) place(z, 'lantern', x + (w >> 1) + s, j, B.LOW); },
  water(z, R) { each(z, R, (tx, ty, i, e) => { if (e > noise(tx / 5, ty / 5, 91) * 3) { z.ground[i] = G.WATER; z.block[i] = B.WATER; z.deco[i] = 0; } else if (e > -1.5) { z.ground[i] = G.SAND; z.block[i] = 0; } }); },
};
function each(z, R, f) { for (let j = 0; j < R.h; j++) for (let i = 0; i < R.w; i++) { const x = R.x + i, y = R.y + j; if (z.in(x, y)) f(x, y, z.i(x, y), Math.min(i, j, R.w - 1 - i, R.h - 1 - j)); } }
function wild(z, R, r, o) {
  const s = hashStr(R.id); each(z, R, (x, y, i, e) => {
    if (e < 3 && rnd2(x >> 1, y >> 1, s) > (e + 1) / 4 + noise(x / 4, y / 4, s) * .4) return; // ragged border
    const n = noise(x / 9, y / 9, s), m = noise(x / 17, y / 17, s + 4); z.ground[i] = m > .72 && o.floor !== G.SAND && o.floor !== G.CURSED ? (o.floor === G.DRY ? G.ROCK : G.DIRT) : o.floor; z.block[i] = 0;
    z.deco[i] = 0; const q = rnd2(x, y, s + 9); if (q < .06) z.deco[i] = DC.TUFT; else if (q < .075) z.deco[i] = DC.FLOWER; else if (q < .085) z.deco[i] = DC.PEBBLE; else if (q < .092 && o.floor === G.FOREST) z.deco[i] = DC.MUSH;
    if (o.cliff) { const c = noise(x / 12, y / 9, s + 21) + noise(x / 5, y / 5, s + 22) * .12; if (c > 1.02 - o.cliff * .55) { z.block[i] = B.CLIFF; z.deco[i] = 0; z.ground[i] = G.ROCK; } }
    R._n = R._n || s;
  });
  R._wild = o;
}
function wildFill(z, R, r) {
  const o = R._wild, s = R._n || 1; for (let y = R.y + 1; y < R.y + R.h; y += 2) for (let x = R.x + ((y >> 1) & 1); x < R.x + R.w - 1; x += 2) {
    if (z.b(x, y) || z.b(x + 1, y) || z.b(x, y - 1) === B.CLIFF) continue; const g = z.g(x, y); if (g !== o.floor && g !== G.DIRT && g !== G.ROCK) continue; if (z.reg[z.i(x, y)] !== R._idx) continue;
    const n = noise(x / 11, y / 11, s + 40) * .8 + rnd2(x, y, s) * .2; if (z._route[z.i(x, y)]) continue;
    if (n < o.dens && n < .92 && o.dens > .25) { z.set(x, y, null, B.SOLID); z.set(x + 1, y, null, B.SOLID); z.obj(o.tree[Math.floor(rnd2(x, y, s + 1) * o.tree.length)], x * TS + 16, y * TS + 14, { v: rnd2(x, y, s + 2) * 4 | 0 }); }
    else if (rnd2(x, y, s + 3) < (o.dens < .25 ? o.dens * .35 : .035)) { if (z.free(x - 1, y - 1, 3, 3)) place(z, r.pick([...o.tree, 'rock', 'bush', 'stump', 'rock']), x, y, B.SOLID, { v: r.int(0, 3) }); }
  }
}
export function buildOverworld(def) {
  const z = new Zone('world', def.name, def.w, def.h), r = new Rng(def.seed || 7);
  z.fill(0, 0, z.w, z.h, G.GRASS, 0); z._route = new Uint8Array(z.w * z.h);
  const list = [{ id: 'wilds', name: def.wildName, gen: 'forest', x: 0, y: 0, w: z.w, h: z.h, ...def.wild }, ...def.regions].map(q => ({ ...q }));
  list.forEach((R, k) => { R._idx = z.regions.length; z.regions.push(R); if (R.gen !== 'water' || R.named) each(z, R, (x, y, i) => { z.reg[i] = R._idx; }); (GEN[R.gen] || GEN.meadow)(z, R, r); });
  // sea border
  if (def.sea) for (let y = 0; y < z.h; y++) for (let x = 0; x < z.w; x++) { const e = Math.min(def.sea.e ? z.w - 1 - x : 99, def.sea.s ? z.h - 1 - y : 99) - def.sea.n - noise(x / 9, y / 9, 5) * 9, i = z.i(x, y), R = z.regions[z.reg[i]]; if (R.gen === 'city' || R.gen === 'campus') continue; if (e < 0) { z.set(x, y, G.WATER, B.WATER); z.deco[i] = 0; } else if (e < 4) { z.set(x, y, G.SAND, 0); z.deco[i] = 0; } }
  for (const p of def.rivers || []) carve(z, p.pts, p.w || 5, (i, x, y, e) => { const R = z.regions[z.reg[i]]; z.ground[i] = G.WATER; z.block[i] = B.WATER; z.deco[i] = 0; });
  for (const p of def.routes || []) carve(z, p.pts, p.w || 3, (i, x, y, e) => { z._route[i] = 1; const g = z.ground[i]; if (z.block[i] === B.WATER) { z.ground[i] = G.BRIDGE; z.block[i] = 0; z.deco[i] = 0; return; } if (z.block[i] === B.CLIFF) z.block[i] = 0; if (g === G.ROAD || g === G.WALK || g === G.PLAZA || g === G.STONE) return; z.ground[i] = p.g ?? G.DIRT; z.deco[i] = 0; z.block[i] = 0; }, p.wob ?? 2.2);
  for (const L of def.landmarks || []) landmark(z, L, r);
  for (const R of list) { if (R._cells) GEN.cityFill(z, R, r); else if (R.gen === 'campus') GEN.campusFill(z, R, r); }
  for (const R of list) if (R._wild) wildFill(z, R, r);
  for (const m in def.marks || {}) z.marks[m] = def.marks[m];
  // props: chests, altars, crafting etc. are entities; here only reserve free ground around marks
  for (const m in z.marks) { const q = z.marks[m], p = z.freeNear(q.x, q.y); q.px = p.x; q.py = p.y; }
  for (const p of z.portals) for (let j = 0; j < 2; j++) if (z.b(p.x, p.y + 1 + j) && z.b(p.x, p.y + 1 + j) !== B.WATER) z.set(p.x, p.y + 1 + j, null, 0);
  delete z._route; finish(z); return z;
}
function carve(z, pts, w, f, wob = 3) {
  for (let k = 0; k < pts.length - 1; k++) { const [x0, y0] = pts[k], [x1, y1] = pts[k + 1], n = Math.ceil(Math.hypot(x1 - x0, y1 - y0) * 1.5), px = -(y1 - y0), py = x1 - x0, m = Math.hypot(px, py) || 1; for (let i = 0; i <= n; i++) { const t = i / n, s = Math.sin(t * Math.PI) * (noise(t * n / 26, k, 31) - .5) * wob * 5, cx = x0 + (x1 - x0) * t + px / m * s, cy = y0 + (y1 - y0) * t + py / m * s; for (let j = -w; j <= w; j++) for (let q = -w; q <= w; q++) if (q * q + j * j <= w * w / 4 + .6) { const x = Math.round(cx + q), y = Math.round(cy + j); if (z.in(x, y)) f(z.i(x, y), x, y); } } }
}
function landmark(z, L, r) {
  const { x, y, w = 8, d = 5, h = 48, style = 'office' } = L; const pad = L.pad ?? 1;
  for (let j = -1; j < d + 3; j++) for (let i = -pad; i < w + pad; i++) { const t = z.i(x + i, y + j); if (!z.in(x + i, y + j)) continue; if (z.block[t] && z.block[t] !== B.WATER) z.block[t] = 0; if (j >= d && L.ground !== undefined) { z.ground[t] = L.ground; z.deco[t] = 0; z.block[t] = 0; } }
  if (L.kind === 'prop') { place(z, L.prop, x, y, L.solid ?? B.SOLID, L.o); z.marks[L.id] = { x, y: y + 2 }; return; }
  if (L.kind === 'arch') { z.obj('torii', x * TS, y * TS, { v: 1, s: 1 }); z.set(x - 3, y - 1, null, B.LOW); z.set(x + 2, y - 1, null, B.LOW); z.marks[L.id] = { x, y: y + 1 }; return; }
  if (L.kind === 'cave') { z.fill(x, y, w, d, G.ROCK, B.CLIFF); const cx = x + (w >> 1); z.obj('cave', cx * TS + 8, (y + d) * TS, { v: L.v || 0 }); z.marks[L.id] = { x: cx, y: y + d + 1 }; for (let j = 0; j < 3; j++) for (let i = -1; i <= 1; i++) z.set(cx + i, y + d + j, G.DIRT, 0); if (L.to) z.portals.push({ x: cx, y: y + d - 1, to: L.to, name: L.name, req: L.req }); return; }
  building(z, x, y, w, d, h, style, r, { sign: L.sign, name: L.name, door: L.door ?? w >> 1 }); const dx = x + (L.door ?? w >> 1); z.marks[L.id] = { x: dx, y: y + d + 1 };
  for (let j = 0; j < 2; j++) z.set(dx, y + d + j, null, 0); if (L.to) z.portals.push({ x: dx, y: y + d - 1, to: L.to, name: L.name, req: L.req });
}
function finish(z) { // object lookup by chunk for the renderer
  z.objs.sort((a, b) => a.y - b.y); z.chunks = new Map(); for (const o of z.objs) { const k = (o.x >> 8) + ',' + (o.y >> 8); let c = z.chunks.get(k); if (!c) z.chunks.set(k, c = []); c.push(o); }
}
// ---------------------------------------------------------------- interiors
const IN = {
  room(z, d, r) { const { w, h } = z; z.fill(0, 0, w, h, G.VOID, B.WALL); z.fill(1, 3, w - 2, h - 4, d.floor ?? G.WOOD, 0); const ex = w >> 1; z.set(ex, h - 1, d.floor ?? G.WOOD, 0); z.exit = { x: ex, y: h - 1 }; z.start = { x: ex, y: h - 3 }; for (const f of d.furn || []) { const [k, fx, fy, fw = 1] = f; for (let i = 0; i < fw; i++) z.set(fx + i, fy, null, k === 'rug' ? 0 : B.LOW); z.obj(k, fx * TS + 8 * fw, fy * TS + 14, { v: f[4] || 0, w: fw }); } },
  // rooms + corridors dungeon, flavoured by theme
  dungeon(z, d, r) {
    const { w, h } = z; z.fill(0, 0, w, h, G.VOID, B.WALL); const rooms = [], fl = d.floor ?? G.CONC, n = d.rooms || 9; const carveR = (x, y, a, b) => z.fill(x, y, a, b, fl, 0);
    for (let t = 0; t < 400 && rooms.length < n; t++) { const a = r.int(9, 15), b = r.int(8, 12), x = r.int(2, w - a - 3), y = r.int(4, h - b - 4); if (rooms.some(q => x < q.x + q.w + 3 && q.x < x + a + 3 && y < q.y + q.h + 5 && q.y < y + b + 5)) continue; rooms.push({ x, y, w: a, h: b, cx: x + (a >> 1), cy: y + (b >> 1) }); }
    rooms.sort((a, b) => b.y + b.h - a.y - a.h); const ord = [rooms.shift()]; while (rooms.length) { const l = ord[ord.length - 1]; rooms.sort((a, b) => Math.hypot(a.cx - l.cx, a.cy - l.cy) - Math.hypot(b.cx - l.cx, b.cy - l.cy)); ord.push(rooms.shift()); }
    for (const q of ord) carveR(q.x, q.y, q.w, q.h); const cor = (a, b) => { let x = a.cx, y = a.cy; while (x !== b.cx) { z.fill(x - 1, y - 1, 3, 3, fl, 0); x += Math.sign(b.cx - x); } while (y !== b.cy) { z.fill(x - 1, y - 1, 3, 3, fl, 0); y += Math.sign(b.cy - y); } }; for (let i = 1; i < ord.length; i++) cor(ord[i - 1], ord[i]); if (ord.length > 5) cor(ord[1], ord[4]);
    const q = ord[0]; z.exit = { x: q.cx, y: q.y + q.h }; z.set(q.cx, q.y + q.h, fl, 0); z.start = { x: q.cx, y: q.y + q.h - 2 }; z.rooms = ord; const last = ord[ord.length - 1]; z.marks.boss = { x: last.cx, y: last.cy }; z.marks.mid = { x: ord[ord.length >> 1].cx, y: ord[ord.length >> 1].cy };
    const P = { hospital: ['bed', 'locker', 'cart', 'debris'], sewer: ['pipe', 'debris', 'barrel'], station: ['pillar', 'bench', 'vendin', 'bin', 'debris'], shrine: ['lantern', 'statue', 'candle'], organic: ['growth', 'bonepile', 'growth'], cave: ['crystal', 'rock', 'stalag'], lab: ['locker', 'crate', 'pipe', 'cart'], school: ['desk', 'locker', 'debris'] }[d.theme || 'sewer'];
    ord.forEach((q, i) => { if (!i) return; for (let k = 0; k < q.w * q.h * .035; k++) { const tx = q.x + r.int(0, q.w - 1), ty = q.y + r.int(1, q.h - 1); if ((tx === q.cx || ty === q.cy) || !z.free(tx - 1, ty - 1, 3, 3)) continue; place(z, r.pick(P), tx, ty, B.SOLID, { v: r.int(0, 3) }); } });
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
  const z = new Zone(d.id, d.name, d.w || 16, d.h || 12, { indoor: true, light: d.light ?? .75, wall: d.wall || 'plaster', theme: d.theme, dungeon: d.gen !== 'room' }); const r = new Rng(hashStr(d.id) + (d.seed || 0));
  const R = { id: d.id, name: d.name, safe: d.gen === 'room' && !d.unsafe, level: d.level || [1, 1], mobs: d.mobs, pvp: d.pvp, music: d.music, boss: d.boss, density2: d.count }; z.regions.push(R); z.reg.fill(1); IN[d.gen || 'room'](z, d, r);
  z.portals.push({ x: z.exit.x, y: z.exit.y, to: null, name: 'Exit' }); for (const m in d.marks || {}) z.marks[m] = { ...d.marks[m] }; for (const m in z.marks) { const q = z.marks[m], p = z.freeNear(q.x, q.y); q.px = p.x; q.py = p.y; } finish(z); return z;
}
export function buildWorld(pack) {
  const zones = {}; zones.world = buildOverworld(pack.world); for (const d of pack.interiors) zones[d.id] = buildInterior(d);
  for (const id in zones) for (const p of zones[id].portals) if (p.to && p.to !== 'world' && zones[p.to] && p.tx === undefined) { const t = zones[p.to], back = t.portals.find(q => q.to === null); if (back) { back.to = id; back.tx = p.x * TS + 8; back.ty = (p.y + 1) * TS + 10; } const s = t.freeNear(t.start.x, t.start.y); p.tx = s.x; p.ty = s.y; }
  return zones;
}
/** Resolve "zone:mark" or "mark" to a position. */
export function resolveMark(zones, ref) { if (!ref) return null; if (typeof ref === 'object') return ref; const k = ref.indexOf('/'); const z = k > 0 ? zones[ref.slice(0, k)] : zones.world, m = z?.marks[k > 0 ? ref.slice(k + 1) : ref]; return m ? { zone: z.id, x: m.px, y: m.py } : null; }
