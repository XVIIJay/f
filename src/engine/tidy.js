// The last look round before anybody moves in: things stand where somebody would have put them.
// Street furniture keeps off the carriageway, and out of the picture of it: a tall thin post south of a street would be drawn
// straight across it, so posts go where only pavement lies behind them. What people make and carry is found where people are.
import { TS, G, B, DC, footOf, footX } from './world.js';
import { hash2 } from './util.js';
/** Rows of ground a post covers up behind it. */
const POST = { lamp: 4, signpost: 3, signal: 5, stopsign: 4, lantern: 2, flag: 4 };
const KERB = /^(lamp|signpost|vend|bin|planter|bench|kiosk|mail|bike|stall|board|wanted|crate|barrel|cart|lantern|statue|gold|oak|cherry|maple|pine|pot)$/;
/** What needs company, and how near: a path, a building, or something it belongs to. */
const NEEDS = { bench: [2, 3, /^(fountain|tent|fire)$/], kiosk: [1, 3, /^stall$/], vend: [1, 3, /^(stall|tent)$/], bin: [1, 3, /^(bench|vend|stall|kiosk)$/], planter: [1, 3, null], bike: [2, 4, null], mail: [2, 4, null], signpost: [2, 4, null], stall: [2, 4, null], board: [2, 5, null], pot: [2, 4, null], crate: [2, 5, /^(tent|stall|cart|fire)$/], barrel: [2, 5, /^(tent|stall|cart|fire)$/], cart: [2, 6, /^(tent|stall|hay)$/], hay: [2, 7, /^(cart|scare)$/], lantern: [2, 4, /^(torii|grave|altar)$/], statue: [2, 4, /^(torii|grave|altar)$/] };
let PATH = null;
const paint = d => d === DC.CROSSH || d === DC.CROSSV || d === DC.LANEH || d === DC.LANEV;
export const onRoad = (z, x, y) => z.in(x, y) && (z.g(x, y) === G.ROAD || paint(z.deco[z.i(x, y)]) && z.g(x, y) !== G.CONC);
/** Is the ground a post at (x, y) hides from the camera free of road? */
export const clearBehind = (z, k, x, y) => { for (let j = 0; j < (POST[k] || 1); j++) if (onRoad(z, x, y - j)) return false; return true; };
const tileOf = o => [Math.floor(o.x / TS - (footOf(o.k)[0] % 2 ? 0 : .5)), Math.floor((o.y - 14) / TS)];
function feet(z, o, f) { const [w, d] = footOf(o.k), [tx, ty] = tileOf(o), x0 = footX(o.k, tx); for (let j = 0; j < Math.max(1, d); j++) for (let i = 0; i < Math.max(1, w); i++) if (z.in(x0 + i, ty - j)) f(x0 + i, ty - j); }
export function tidy(z, routes) {
  PATH ||= new Set([G.WALK, G.PLAZA, G.STONE, G.BRIDGE, G.CONC, G.GRAVEL, G.WOOD, G.TILE]);
  const gone = new Set(), blk = o => { const [tx, ty] = tileOf(o); return z.b(tx, ty); }, lift = o => feet(z, o, (x, y) => { const i = z.i(x, y); if (z.block[i] === B.LOW || z.block[i] === B.SOLID) z.block[i] = 0; });
  const fits = (k, x, y) => { const [w, d] = footOf(k), x0 = footX(k, x); if (!z.in(x0, y - d + 1) || !z.in(x0 + w - 1, y) || !z.free(x0, y - d + 1, w, d)) return false; for (let i = 0; i < w; i++) if (onRoad(z, x0 + i, y) || !clearBehind(z, k, x0 + i, y)) return false; return true; };
  const put = (o, x, y, b) => { const [w, d] = footOf(o.k); o.x = (footX(o.k, x) + w / 2) * TS; o.y = y * TS + 14; z.fill(footX(o.k, x), y - d + 1, w, d, null, b || B.LOW); };
  const drop = o => { lift(o); gone.add(o); };
  // --- streets
  const lamps = z.objs.filter(o => o.k === 'lamp').map(o => o), close = (o, x, y) => lamps.some(q => q !== o && !gone.has(q) && Math.abs(q.x / TS - x) < 4 && Math.abs(q.y / TS - y) < 4);
  for (const o of z.objs) if (o.k === 'car' || o.k === 'carv') { /* parked half on the pavement: the kerb steps back and makes a bay of it */ let road = 0, walk = 0, cross = 0; feet(z, o, (x, y) => { for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) { const d = z.in(x + i, y + j) ? z.deco[z.i(x + i, y + j)] : 0; if (d === DC.CROSSH || d === DC.CROSSV) cross = 1; } }); if (cross && !o.wreck) { drop(o); continue; } feet(z, o, (x, y) => { const g = z.g(x, y); if (g === G.ROAD) road++; else if (g === G.WALK) walk++; }); if (road && walk && !o.wreck) feet(z, o, (x, y) => { if (z.g(x, y) === G.WALK) { z.ground[z.i(x, y)] = G.ROAD; z.deco[z.i(x, y)] = 0; } }); }
  for (const o of z.objs) {
    if (!KERB.test(o.k)) continue; let bad = false; const [tx, ty] = tileOf(o); feet(z, o, (x, y) => { if (onRoad(z, x, y) || !clearBehind(z, o.k, x, y)) bad = true; }); if (!bad) continue;
    const was = blk(o); lift(o); let at = null; const g0 = z.g(tx, ty); for (let q = 1; q < 13 && !at; q++) for (let j = -q; j <= q && !at; j++) for (let i = -q; i <= q; i++) { if (Math.max(Math.abs(i), Math.abs(j)) !== q) continue; const x = tx + i, y = ty + j, g = z.g(x, y); if (!(g === g0 || g === G.WALK || g === G.PLAZA) || !fits(o.k, x, y)) continue; if (o.k === 'lamp' && (close(o, x, y) || ![[1, 0], [-1, 0], [0, 1], [2, 0], [-2, 0], [0, 2]].some(([a, b]) => z.g(x + a, y + b) === G.ROAD))) continue; at = [x, y]; break; }
    if (at) put(o, at[0], at[1], was); else gone.add(o);
  }
  // --- everywhere else
  const near = new Map(); for (const o of z.objs) { if (gone.has(o)) continue; if (o.k === 'bld') { for (let y = (o.y - o.d) / TS - 8 >> 3; y <= o.y / TS + 8 >> 3; y++) for (let x = o.x / TS - 8 >> 3; x <= (o.x + o.w) / TS + 8 >> 3; x++) { const k = x * 4096 + y; (near.get(k) || near.set(k, []).get(k)).push(o); } } else if (/^(tent|fire|stall|cart|fountain|torii|grave|altar|hay|scare|vend|bench|kiosk)$/.test(o.k)) { const cx = o.x / TS >> 3, cy = o.y / TS >> 3; for (let y = cy - 1; y <= cy + 1; y++) for (let x = cx - 1; x <= cx + 1; x++) { const k = x * 4096 + y; (near.get(k) || near.set(k, []).get(k)).push(o); } } }
  const path = (x, y, m) => { for (let j = -m; j <= m; j++) for (let i = -m - 1; i <= m + 1; i++) { if (!z.in(x + i, y + j)) continue; const k = z.i(x + i, y + j); if (routes?.[k] || PATH.has(z.ground[k])) return true; } return false; };
  const company = (o, [m, b, re]) => { const [x, y] = tileOf(o); if (path(x, y, m)) return true; for (const q of near.get((x >> 3) * 4096 + (y >> 3)) || []) { if (q === o || gone.has(q)) continue; if (q.k === 'bld') { const dx = Math.max(q.x / TS - x, 0, x - (q.x + q.w) / TS), dy = Math.max((q.y - q.d) / TS - y, 0, y - q.y / TS); if (Math.max(dx, dy) <= b) return true; } else if (re?.test(q.k) && Math.hypot(q.x / TS - x, q.y / TS - y) < 5) return true; } return false; };
  const added = []; for (const o of z.objs) {
    const N = NEEDS[o.k]; if (gone.has(o) || !N || company(o, N)) continue; const [x, y] = tileOf(o), h = hash2(x, y, 77), g = z.g(x, y); drop(o);
    /* what grows there instead */ const L = g === G.GRASS || g === G.FOREST || g === G.MOSS ? ['bush', 'bush', 'stump', 'rock', 0] : g === G.CURSED ? ['rock', 'growth', 0] : g === G.SAND ? ['rock', 0, 0] : ['rock', 'stump', 'bush', 0], k = L[h % L.length]; if (!k) continue; const [w, d] = footOf(k); if (!z.free(footX(k, x), y - d + 1, w, d)) continue; const q = { k, x: 0, y: 0, v: h >> 5 & 3 }; put(q, x, y, B.SOLID); added.push(q);
  }
  z.objs = z.objs.filter(o => !gone.has(o)); z.objs.push(...added); return gone.size;
}
