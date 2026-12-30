// Streets that make sense: signals at the big junctions, stop signs on the small ones, crossings on all of them, and people who
// stay on the pavement, wait for the light, and are on their way somewhere. The lights are a pure function of the clock.
import { clamp, dist, hash2 } from './util.js'; import { TICK } from './rules.js';
const TS = 16, ROAD = 4, WALK = 5, LANEH = 1, LANEV = 2, CROSSH = 3, CROSSV = 4, LOW = 4;
/** One full round of a signal, in seconds: each road gets its turn, with everybody stopped in between. */
export const CYCLE = { green: 10, amber: 2, clear: 1.5 }, ROUND = 2 * (CYCLE.green + CYCLE.amber + CYCLE.clear);
/** Every road grid in the world: where the roads run, how wide they are, and what stands at each junction. */
export function roadNets(z) {
  if (z.roads) return z.roads; const out = []; for (const R of z.regions) { if (!R?._cells?.length || !R._sw || R.ruin || R.style === 'traditional') continue; const nx = Math.floor((R.w - R._sw) / R._sx), ny = Math.floor((R.h - R._sw) / R._sy), sw = R._sw, half = sw / 2; if (nx < 1 || ny < 1) continue; const V = [], H = []; for (let i = 0; i <= nx; i++) V.push((R.x + i * R._sx + half) * TS); for (let j = 0; j <= ny; j++) H.push((R.y + j * R._sy + half) * TS); out.push({ R, V, H, off: R.metro ? 24 : sw > 5 ? 18 : 12, top: R.metro ? 128 : sw > 5 ? 108 : 82, want: R.metro ? 9 : sw > 5 ? 6 : 3, walk: 8 * (sw - 1), cross: 8 * (sw + 1), lights: sw > 5, J: [] }); } return z.roads = out;
}
/** Painted lines and street furniture. Added after everything else, so nothing already standing changes its place in the list. */
export function buildStreets(z) {
  const kept = Object.values(z.marks || {}); for (const N of roadNets(z)) for (let i = 0; i < N.V.length; i++) for (let j = 0; j < N.H.length; j++) {
    const X = N.V[i], Y = N.H[j], J = { i, j, x: X, y: Y, seed: hash2(i, j, X >> 4) % 1000 / 1000, objs: [] }; (N.J[i] ||= [])[j] = J; const at = (x, y) => z.i(Math.floor(x / TS), Math.floor(y / TS)), real = z.g(Math.floor(X / TS), Math.floor(Y / TS)) === ROAD; J.real = real; if (!real) continue;
    if (!N.lights) for (let k = -N.walk + TS; k <= N.walk - TS; k += TS) for (const s of [-1, 1]) { const a = at(X + k, Y + s * N.cross), b = at(X + s * N.cross, Y + k); if (z.ground[a] === ROAD && [0, LANEV, LANEH].includes(z.deco[a]) && z.ground[at(X + k, Y + s * (N.cross + TS))] === ROAD) z.deco[a] = CROSSV; if (z.ground[b] === ROAD && [0, LANEV, LANEH].includes(z.deco[b]) && z.ground[at(X + s * (N.cross + TS), Y + k)] === ROAD) z.deco[b] = CROSSH; }
    /* four posts, each on the far left of the road it speaks to */ for (const [vert, dir] of [[1, 1], [1, -1], [0, 1], [0, -1]]) { if (!N.lights && !vert) continue; const M = vert ? N.H : N.V, from = (vert ? j : i) - dir; if (from < 0 || from >= M.length) continue; const px = vert ? X + dir * (N.walk + 13) : X + dir * (N.lights ? N.cross : -N.cross), py = vert ? Y + dir * (N.lights ? N.cross : -N.cross) : Y - dir * (N.walk + 13), ox = vert ? dir : dir * (N.lights ? 1 : -1), oy = vert ? dir * (N.lights ? 1 : -1) : -dir; let tx = Math.floor(px / TS), ty = Math.floor(py / TS); /* a wide crossing pushes them outward */ for (let k = 0; k < 6 && z.in(tx, ty) && z.g(tx, ty) === ROAD; k++) k & 1 ? ty += oy : tx += ox; if (!z.in(tx, ty) || z.g(tx, ty) === ROAD) continue; if (kept.some(q => Math.abs(q.x - tx) < 2 && Math.abs(q.y - ty) < 2)) continue; const t = z.i(tx, ty), taken = z.block[t]; if (taken === 1 || taken === 2 || taken === 3) continue; const o = { k: N.lights ? 'signal' : 'stopsign', x: tx * TS + 8, y: ty * TS + 14, s: vert ? dir > 0 ? 'u' : 'd' : dir > 0 ? 'l' : 'r', ax: vert ? 'v' : 'h', sd: J.seed }; if (!taken) z.block[t] = LOW; z.objs.push(o); J.objs.push(o); }
  }
}
/** What the lights are showing. `ax` is the road: v runs up and down, h side to side. `t` is the world clock in seconds. */
export function lightOf(seed, ax, t) { const half = ROUND / 2, u = ((t + seed * ROUND) % ROUND + ROUND) % ROUND, k = ax === 'v' ? u : (u + half) % ROUND; return k < CYCLE.green ? 'g' : k < CYCLE.green + CYCLE.amber ? 'a' : 'r'; }
/** Seconds of walking left across the road that runs along `ax`, or 0 while its traffic is moving. */
export function walkLeft(seed, ax, t) { const half = ROUND / 2, o = ax === 'v' ? 'h' : 'v', u = ((t + seed * ROUND) % ROUND + ROUND) % ROUND, k = o === 'v' ? u : (u + half) % ROUND; return k < CYCLE.green + CYCLE.amber * .6 ? CYCLE.green + CYCLE.amber * .6 - k : 0; }
const dead = J => J.objs.length > 0 && J.objs.every(o => o.dmg?.s === 3);
export const streets = {
  netAt(x, y, m = 40) { return this.nets?.find(N => x > N.V[0] - N.walk - m && x < N.V.at(-1) + N.walk + m && y > N.H[0] - N.walk - m && y < N.H.at(-1) + N.walk + m) || null; },
  /** Must this car hold back for the junction ahead? Fills c.wait while it does. */
  holdAt(c) {
    const N = c.net; if (c.rush > this.tick || c.jackBy) return false; const M = c.vert ? N.H : N.V, at = c.vert ? c.y : c.x, line = N.cross + 48; let J = null, d = 1e9; for (let k = 0; k < M.length; k++) { const q = (M[k] - at) * c.dir - line; if (q > -14 && q < d) { const j = c.vert ? N.J[c.line]?.[k] : N.J[k]?.[c.line]; if (j?.real) { J = j; d = q; } } } if (!J || d > 74) return false; const broken = dead(J), ax = c.vert ? 'v' : 'h', back = c.vert ? c.dir > 0 ? J.j : J.j : 0; void back;
    if (N.lights && !broken) { const l = lightOf(J.seed, ax, this.time); if (l === 'g' || l === 'a' && d < c.sp * .32) return false; return d; }
    if (!N.lights && !c.vert && !broken) return false; /* the wider road has the right of way */ if (c.stopped === J) return false; if (d > 8 || c.sp > 6) return d; c.stopT = (c.stopT || 0) + 1; if (c.stopT < 24) return Math.min(d, 1); for (const q of this.cars) if (q !== c && !q.gone && q.net && !q.wait && q.vert !== c.vert && Math.abs(q.x - J.x) < 120 && Math.abs(q.y - J.y) < 110 && c.stopT < 150) return Math.min(d, 1); c.stopT = 0; c.stopped = J; return false;
  },
  // ---- on foot -------------------------------------------------------
  /** A corner of a junction: where a pavement meets a crossing. */
  corner(N, i, j, sx, sy) { return { x: N.V[i] + sx * N.walk, y: N.H[j] + sy * N.walk }; },
  nearCorner(N, x, y) { const near = (L, v) => { let b = 0; for (let k = 1; k < L.length; k++) if (Math.abs(L[k] - v) < Math.abs(L[b] - v)) b = k; return b; }, i = near(N.V, x), j = near(N.H, y); return { i, j, sx: x < N.V[i] ? -1 : 1, sy: y < N.H[j] ? -1 : 1 }; },
  onRoad(z, x, y) { return z.g(Math.floor(x / TS), Math.floor(y / TS)) === ROAD; },
  /** May somebody step off the kerb here? */
  mayCross(N, J, ax, e) {
    if (!J?.real) return true; const need = (N.walk * 2 + 10) / Math.max(24, (e.speed || 58) * (e.pace || .5)); const lit = N.lights && !dead(J); if (lit && !(walkLeft(J.seed, ax, this.time) > Math.min(need, CYCLE.green * .8))) return false; for (const c of this.cars || []) { if (c.gone || !(c.sp > 14) || lit && Math.hypot(c.x - e.x, c.y - e.y) > 120) continue; const dx = J.x - c.x, dy = J.y - c.y, X = Math.cos(c.a), Y = Math.sin(c.a), f = dx * X + dy * Y; if (ax === 'v' ? Math.abs(dx) < N.walk && f > -40 && f < 150 : Math.abs(dy) < N.walk && f > -40 && f < 150) return false; } return true;
  },
  /** Walk to (x, y) the way people do: along the pavement, over at the crossings. Returns true once there. */
  walkTo(e, x, y, k = .5) {
    const N = this.netAt(e.x, e.y), z = this.zones[e.zone], d = Math.hypot(x - e.x, y - e.y); e.pace = k; if (d < 16) { e.leg = null; return true; } if (!N || z !== this.zones.world || !this.netAt(x, y) || d < 90 && !this.roadBetween(z, e.x, e.y, x, y)) { e.leg = null; this.steer(e, x, y, k); return false; }
    let L = e.leg; if (!L || L.N !== N || Math.hypot(L.gx - x, L.gy - y) > 60) L = e.leg = { N, gx: x, gy: y, c: this.nearCorner(N, e.x, e.y), g: this.nearCorner(N, x, y), t: this.tick }; const C = L.c, G = L.g, off = ((e.id % 3) - 1) * (N.lights ? 4 : 2), P = this.corner(N, C.i, C.j, C.sx, C.sy); P.x += off; P.y += off;
    if (C.i === G.i && C.j === G.j && C.sx === G.sx && C.sy === G.sy) { if (Math.hypot(P.x - e.x, P.y - e.y) > 60 && !L.last && d > 60) { this.steer(e, P.x, P.y, k); if (Math.hypot(P.x - e.x, P.y - e.y) < 70) L.last = 1; } else this.steer(e, x, y, k); return false; }
    if (Math.hypot(P.x - e.x, P.y - e.y) > 11 && !L.go) { if (this.tick - L.t > 900) { e.leg = null; return false; } this.steer(e, P.x, P.y, k); return false; }
    /* standing at a corner: which way next? */ if (!L.go) { const O = [], J = N.J[C.i]?.[C.j]; if (C.i !== G.i) { const s = Math.sign(G.i - C.i); O.push(C.sx === s ? { i: C.i + s, j: C.j, sx: -s, sy: C.sy } : { i: C.i, j: C.j, sx: s, sy: C.sy, ax: 'v' }); } else if (C.sx !== G.sx) O.push({ i: C.i, j: C.j, sx: G.sx, sy: C.sy, ax: 'v' }); if (C.j !== G.j) { const s = Math.sign(G.j - C.j); O.push(C.sy === s ? { i: C.i, j: C.j + s, sx: C.sx, sy: -s } : { i: C.i, j: C.j, sx: C.sx, sy: s, ax: 'h' }); } else if (C.sy !== G.sy) O.push({ i: C.i, j: C.j, sx: C.sx, sy: G.sy, ax: 'h' }); const n = O.find(o => !o.ax) && (e.id & 1 || !O.find(o => o.ax && this.mayCross(N, J, o.ax, e))) ? O.find(o => !o.ax) : O.find(o => o.ax && this.mayCross(N, J, o.ax, e)); if (!n) { e.mx = e.my = 0; const w = O[0]; if (w) this.setDir(e, Math.atan2((w.sy - C.sy) || 0, (w.sx - C.sx) || 0)); L.t = this.tick; return false; } L.go = n; L.t = this.tick; }
    const n = L.go, Q = this.corner(N, n.i, n.j, n.sx, n.sy); if (n.ax === 'v') { Q.y += n.sy * 16 * (L.over ? 1 : 1); if (!L.over && Math.abs(e.y - Q.y) > 7) { this.steer(e, e.x, Q.y, k); return false; } L.over = 1; } else if (n.ax === 'h') { Q.x += n.sx * 16; if (!L.over && Math.abs(e.x - Q.x) > 7) { this.steer(e, Q.x, e.y, k); return false; } L.over = 1; } else { Q.x += off; Q.y += off; }
    if (Math.hypot(Q.x - e.x, Q.y - e.y) < 11 || this.tick - L.t > 1100) { L.c = { i: n.i, j: n.j, sx: n.sx, sy: n.sy }; L.go = null; L.over = 0; L.t = this.tick; return false; } this.steer(e, Q.x, Q.y, n.ax ? k * 1.15 : k); return false;
  },
  roadBetween(z, x0, y0, x1, y1) { const n = Math.ceil(Math.hypot(x1 - x0, y1 - y0) / 14); for (let i = 1; i < n; i++) if (this.onRoad(z, x0 + (x1 - x0) * i / n, y0 + (y1 - y0) * i / n)) return true; return false; },
  /** Somebody with somewhere to be: a few blocks away, then a pause, then somewhere else. */
  stroll(e) {
    const T = this.tick, N = this.netAt(e.x, e.y), z = this.zones[e.zone]; if (!N || e.zone !== 'world') return this.wander(e, .42); if (e.rest > T) { e.mx = e.my = 0; return; } if (e.bump > 26) { e.leg = null; e.goal = null; e.bump = 0; }
    if (!e.goal) { const c = this.nearCorner(N, e.x, e.y), r = () => Math.random(), i = clamp(c.i + (r() * 5 | 0) - 2, 0, N.V.length - 1), j = clamp(c.j + (r() * 5 | 0) - 2, 0, N.H.length - 1), a = this.corner(N, i, j, r() < .5 ? -1 : 1, r() < .5 ? -1 : 1), along = r() < .5; e.goal = { x: a.x + (along ? (r() - .5) * 110 : 0), y: a.y + (along ? 0 : (r() - .5) * 60) }; const f = z.freeNear(e.goal.x / TS | 0, e.goal.y / TS | 0, 5); if (this.onRoad(z, f.x, f.y) || z.solid(f.x, f.y)) { e.goal = { x: a.x, y: a.y }; } else e.goal = { x: f.x, y: f.y }; e.pace = .4 + (e.id % 7) * .035; }
    if (this.walkTo(e, e.goal.x, e.goal.y, .4 + (e.id % 7) * .035)) { e.goal = null; e.rest = T + 60 + Math.random() * 260; if (Math.random() < .3) e.dir = Math.random() * 4 | 0; }
  },
  /** A place on a pavement about this far from somebody, or null where there are none. */
  pavement(p, a, b) { const N = this.netAt(p.x, p.y, 420); if (!N) return null; const z = this.zones.world; for (let t = 0; t < 14; t++) { const v = Math.random() < .5, L = v ? N.V : N.H, l = L[Math.random() * L.length | 0], s = Math.random() < .5 ? -1 : 1, q = (Math.random() - .5) * 2 * b, x = v ? l + s * N.walk : p.x + q, y = v ? p.y + q : l + s * N.walk, d = Math.hypot(x - p.x, y - p.y); if (d < a || d > b || z.solid(x, y) || this.onRoad(z, x, y) || !this.netAt(x, y, 4)) continue; return { x, y }; } return null; },
};
void dist; void TICK; void WALK;
