// Deterministic world map shared by the server and every client.
export const TS = 16, W = 160, H = 120;
export const T = { SAND: 0, MUD: 1, COBBLE: 2, PLANK: 3, DEEP: 4, WALL: 5, ROCK: 6, KELP: 7, SHALLOW: 8, TILE: 9, CORAL: 10, HOUSE: 11, DARK: 12, ROAD: 13 };
const SOLID = new Set([T.DEEP, T.WALL, T.ROCK, T.KELP, T.CORAL, T.HOUSE]);
export const REGIONS = [
  { id: 'quay', name: 'Lamplight Quay', x: 12, y: 44, w: 38, h: 34, safe: 1, ground: T.COBBLE },
  { id: 'rows', name: 'Ropewalk Rows', x: 52, y: 44, w: 42, h: 34, ground: T.PLANK },
  { id: 'stacks', name: 'The Kelp Stacks', x: 12, y: 6, w: 66, h: 34, ground: T.MUD },
  { id: 'chapel', name: 'The Drowned Chapel', x: 84, y: 8, w: 34, h: 30, ground: T.TILE, dark: .35 },
  { id: 'terminus', name: 'The Terminus', x: 121, y: 7, w: 32, h: 33, ground: T.TILE, dark: .45 },
  { id: 'cistern', name: 'The Cistern', x: 12, y: 84, w: 36, h: 28, ground: T.DARK, dark: .6 },
  { id: 'yard', name: "The Breakers' Yard", x: 52, y: 84, w: 54, h: 30, ground: T.SAND },
  { id: 'lip', name: 'The Trench Lip', x: 110, y: 44, w: 42, h: 70, ground: T.MUD, dark: .15 },
];
export const PIT = { x: 66 * TS, y: 104 * TS, r: 88 };
export const SPAWN = { quay: [31, 65], yard: [86, 93], lip: [120, 55] };

function rng(seed) { return () => { seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
export { rng };

function build() {
  const r = rng(90210), t = new Uint8Array(W * H).fill(T.DEEP), objs = [], spawns = [];
  const set = (x, y, v) => { if (x >= 0 && y >= 0 && x < W && y < H) t[y * W + x] = v; };
  const get = (x, y) => t[y * W + x];
  const rect = (x, y, w, h, v) => { for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) set(i, j, v); };
  const keep = new Uint8Array(W * H); // tiles that must stay open
  const open = (x, y, w, h, v) => { for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) { if (v !== undefined) set(i, j, v); keep[j * W + i] = 1; } };
  // seabed everywhere inside a ragged shoreline
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const e = Math.min(x, y, W - 1 - x, H - 1 - y), n = Math.sin(x * .31) + Math.sin(y * .37 + x * .11);
    if (e > 4 + n) set(x, y, T.SAND); else if (e > 3 + n) set(x, y, T.SHALLOW);
  }
  for (const g of REGIONS) for (let y = g.y; y < g.y + g.h; y++) for (let x = g.x; x < g.x + g.w; x++) {
    const e = Math.min(x - g.x, y - g.y, g.x + g.w - 1 - x, g.y + g.h - 1 - y);
    if (e > 1 || r() < .5) set(x, y, g.ground);
  }
  // walled places
  const walls = (g, gaps) => { for (let x = g.x; x < g.x + g.w; x++) { set(x, g.y, T.WALL); set(x, g.y + g.h - 1, T.WALL); } for (let y = g.y; y < g.y + g.h; y++) { set(g.x, y, T.WALL); set(g.x + g.w - 1, y, T.WALL); } gaps.forEach(([x, y, w, h]) => open(x, y, w, h, g.ground)); };
  const R = Object.fromEntries(REGIONS.map(g => [g.id, g]));
  walls(R.chapel, [[99, 37, 5, 1], [84, 20, 1, 4]]);
  walls(R.cistern, [[28, 84, 5, 1], [47, 96, 1, 5]]);
  // roads
  open(12, 60, 140, 4, T.ROAD); open(29, 36, 4, 52, T.ROAD); open(99, 37, 5, 26, T.ROAD); open(119, 18, 4, 36, T.ROAD); open(126, 14, 22, 18); open(84, 60, 4, 34, T.PLANK); open(46, 96, 44, 4, T.PLANK); open(76, 20, 9, 4, T.MUD); open(119, 50, 4, 14, T.MUD); open(136, 62, 5, 32, T.MUD); open(20, 12, 4, 26, T.MUD);
  // streets
  open(16, 54, 32, 3, T.COBBLE); open(16, 68, 32, 3, T.COBBLE); open(56, 52, 34, 3, T.PLANK); open(56, 70, 34, 3, T.PLANK); open(70, 46, 3, 30, T.PLANK);
  // clearings: chapel nave, final arena, reef, pit, cistern hall
  open(92, 14, 18, 14); open(128, 90, 22, 20, T.MUD); open(126, 68, 10, 10); open(58, 96, 16, 16); open(18, 90, 24, 16); open(84, 88, 8, 8); open(116, 48, 10, 10); open(16, 9, 10, 8); open(82, 104, 16, 8);
  // hull houses
  const house = (x, y, v) => { for (let j = y; j < y + 4; j++) for (let i = x; i < x + 6; i++) if (keep[j * W + i]) return; rect(x, y + 1, 6, 3, T.HOUSE); objs.push({ k: 'house', x: x * TS, y: (y + 4) * TS, v }); };
  let v = 0;
  for (const y of [47, 50, 57, 64, 71, 74]) for (const x of [14, 21, 34, 41]) house(x, y, v++);
  for (const y of [47, 55, 64, 73]) for (const x of [54, 62, 75, 88]) house(x, y, v++);
  // modern wreckage. (x, y) is the top-left tile; the sprite's base sits on the bottom edge
  const block = (k, x, y, w, h, v) => { for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) if (SOLID.has(get(i, j))) return; rect(x, y, w, h, T.ROCK); for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) keep[j * W + i] = 1; objs.push({ k, x: (x + w / 2) * TS, y: (y + h) * TS - 1, v }); };
  [[52, 59, 0], [66, 59, 1], [81, 59, 2], [95, 59, 3], [108, 59, 0], [56, 68, 2], [84, 68, 1], [40, 79, 3], [124, 46, 1], [146, 66, 2]].forEach(([x, y, v]) => block('car', x, y, 3, 1, v));
  [[20, 53, 0], [28, 56, 2], [47, 53, 1], [27, 69, 3], [60, 51, 0], [74, 51, 1], [86, 51, 2], [68, 69, 3], [81, 69, 0], [61, 60, 1], [124, 34, 2], [148, 34, 0]].forEach(([x, y, v]) => block('vend', x, y, 1, 1, v));
  [[54, 86, 0], [62, 88, 1], [70, 86, 2], [94, 87, 3], [54, 92, 2], [76, 102, 0], [99, 100, 1], [99, 106, 2], [70, 111, 3], [92, 112, 1]].forEach(([x, y, v]) => block('container', x, y, 5, 2, v));
  [[126, 11, 0], [138, 11, 1], [126, 34, 1], [138, 34, 0]].forEach(([x, y, v]) => block('wagon', x, y, 8, 2, v));
  // chapel pillars
  for (let y = 13; y < 32; y += 5) for (const x of [89, 112]) { set(x, y, T.WALL); objs.push({ k: 'pillar', x: x * TS + 8, y: y * TS + 16 }); }
  for (const [x, y] of [[18, 88], [24, 94], [36, 94], [42, 88], [24, 104], [36, 104]]) { if (!keep[y * W + x]) set(x, y, T.WALL); }
  // scatter
  const free = (x, y) => !keep[y * W + x] && !SOLID.has(get(x, y));
  const inR = (g, x, y) => x >= g.x && y >= g.y && x < g.x + g.w && y < g.y + g.h;
  for (let y = 5; y < H - 5; y++) for (let x = 5; x < W - 5; x++) {
    if (!free(x, y)) continue;
    const c = r(), g = REGIONS.find(g => inR(g, x, y))?.id, clump = Math.sin(x * .55) * Math.cos(y * .47) + Math.sin(x * .21 + y * .33);
    const P = (k, tile) => { set(x, y, tile); objs.push({ k, x: x * TS + 8, y: y * TS + 15, v: r() * 4 | 0 }); };
    if (g === 'stacks') { if (clump > .75 && c < .5) P('kelp', T.KELP); else if (c < .02) P('kelp', T.KELP); }
    else if (g === 'lip') { if (clump > .9 && c < .5) P('coral', T.CORAL); else if (c < .02) P('rock', T.ROCK); }
    else if (g === 'yard') { if (c < .018) P('ribs', T.ROCK); else if (c < .035) P('crates', T.ROCK); }
    else if (g === 'rows') { if (c < .015) P('crates', T.ROCK); }
    else if (!g) { if (clump > .95 && c < .55) P('rock', T.ROCK); else if (c < .015) P('coral', T.CORAL); }
  }
  // lamps along streets
  for (const [x, y] of [[18, 53], [27, 53], [38, 53], [46, 53], [18, 67], [27, 67], [38, 67], [46, 67], [27, 59], [36, 59], [48, 59], [98, 45], [105, 45], [83, 87], [92, 87], [34, 82], [118, 59], [56, 51], [72, 45], [90, 51], [56, 69], [73, 69], [90, 69], [66, 59], [86, 59], [124, 16], [149, 16], [124, 32], [136, 32], [149, 32], [118, 22], [118, 34]]) objs.push({ k: 'lamp', x: x * TS + 8, y: y * TS + 14, lit: 1 });
  // interactables: [type, x, y]
  const uses = [];
  const use = (t, x, y) => { set(x, y, SOLID.has(get(x, y)) ? T.MUD : get(x, y)); for (let i = objs.length - 1; i >= 0; i--) if (objs[i].k !== 'house' && Math.abs(objs[i].x - x * TS - 8) < 10 && Math.abs(objs[i].y - y * TS - 15) < 10) objs.splice(i, 1); uses.push({ id: uses.length, t, x: x * TS + 8, y: y * TS + 8 }); };
  [[60, 53], [74, 58], [82, 71]].forEach(p => use('lamp', ...p));
  [[36, 14], [52, 30], [66, 16], [44, 24]].forEach(p => use('trace', ...p));
  use('ledger', 30, 92);
  [[78, 98], [95, 98], [88, 110], [76, 90], [100, 90]].forEach(p => use('crate', ...p));
  [[72, 8], [114, 34], [44, 108], [103, 111], [149, 48]].forEach(p => use('page', ...p));
  const gather = { fibre: [R.stacks, 16], iron: [R.rows, 6], sand: [R.yard, 12] };
  for (const [k, [g, c]] of Object.entries(gather)) for (let i = 0, tries = 0; i < c && tries < 900; tries++) { const x = g.x + 2 + (r() * (g.w - 4) | 0), y = g.y + 2 + (r() * (g.h - 4) | 0); if (free(x, y) || (k === 'iron' && !SOLID.has(get(x, y)))) { use('n_' + k, x, y); i++; } }
  [[108, 48], [106, 56], [108, 70], [54, 80], [70, 81]].forEach(p => use('n_iron', ...p));
  use('chest', 14, 108); use('chest', 115, 11); use('chest', 74, 37); use('chest', 146, 110);
  // enemy camps: [type, cx, cy, count, radius] in tiles
  [['gutter', 64, 54, 4, 6], ['gutter', 82, 67, 4, 6], ['gutter', 96, 104, 5, 6], ['thug', 78, 53, 2, 4], ['lurcher', 40, 16, 4, 7], ['lurcher', 58, 26, 4, 7], ['eelhound', 66, 12, 3, 6], ['eelhound', 48, 32, 2, 5], ['drifter', 70, 32, 3, 5], ['drifter', 88, 30, 2, 3],
   ['thug', 24, 99, 4, 5], ['thug', 38, 98, 3, 4], ['harpooner', 98, 95, 3, 5], ['harpooner', 76, 110, 3, 4], ['patrol', 113, 66, 3, 4], ['patrol', 126, 62, 3, 4], ['patrol', 40, 92, 2, 3], ['brute', 102, 32, 1, 2], ['brute', 143, 72, 2, 5], ['shade', 142, 84, 3, 5], ['shade', 120, 92, 3, 5], ['brute', 118, 106, 2, 4], ['commuter', 129, 28, 2, 3], ['commuter', 145, 28, 2, 3], ['commuter', 127, 17, 2, 2]]
    .forEach(([type, x, y, count, rad]) => spawns.push({ type, x: x * TS, y: y * TS, count, rad: rad * TS }));
  [['verger', 101, 19], ['marrow', 90, 108], ['thorne', 30, 100], ['matriarch', 131, 73], ['ninth', 139, 100], ['train', 137, 21]].forEach(([type, x, y]) => spawns.push({ type, x: x * TS, y: y * TS, count: 1, rad: 0 }));
  [[40, 69], [42, 70], [47, 69]].forEach(([x, y]) => spawns.push({ type: 'dummy', x: x * TS + 8, y: y * TS + 8, count: 1, rad: 0 }));
  return { t, objs, spawns, uses };
}
export const MAP = build();
export const tileAt = (px, py) => { const x = px / TS | 0, y = py / TS | 0; return px < 0 || py < 0 || x >= W || y >= H ? T.DEEP : MAP.t[y * W + x]; };
export const solidAt = (px, py) => SOLID.has(tileAt(px, py));
export const regionAt = (px, py) => { const x = px / TS, y = py / TS; return REGIONS.find(g => x >= g.x && y >= g.y && x < g.x + g.w && y < g.y + g.h) || null; };
// Move a small foot box with wall sliding. Used by the server and by client prediction, so both agree.
export function moveBox(o, dx, dy, r = 5) {
  const hit = (x, y) => solidAt(x - r, y - 3) || solidAt(x + r, y - 3) || solidAt(x - r, y + 3) || solidAt(x + r, y + 3);
  const steps = Math.max(1, Math.ceil(Math.max(Math.abs(dx), Math.abs(dy)) / 6)); dx /= steps; dy /= steps; let blocked = false;
  for (let i = 0; i < steps; i++) { if (!hit(o.x + dx, o.y)) o.x += dx; else blocked = true; if (!hit(o.x, o.y + dy)) o.y += dy; else blocked = true; }
  return blocked;
}
