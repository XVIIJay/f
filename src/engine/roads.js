// One road network for the whole map, and how to drive on it. Junctions are nodes; every stretch between two of them is an edge in
// each direction, and a car is always at a place along an edge or on the curve that joins one edge to the next. It is never anywhere
// else, so it cannot end up on a pavement, in the wrong lane or facing the wrong way.
import { angDiff, clamp } from './util.js'; import { TICK } from './rules.js'; import { onTrack } from './trains.js'; import { lightOf } from './streets.js';
const TS = 16, ROAD = 4, HALF = 36;
/** Highway numbers: how far a lane is from the middle, and how fast one drives there. */
const HW = { off: 17, top: 150, r: 46 };
export function roadGraph(z, nets, tracks = []) {
  const nodes = [], edges = [], at = (x, y) => z.g(Math.floor(x / TS), Math.floor(y / TS)) === ROAD && !z.b(Math.floor(x / TS), Math.floor(y / TS));
  const clear = (a, b, off) => { const L = Math.hypot(b.x - a.x, b.y - a.y), X = (b.x - a.x) / L, Y = (b.y - a.y) / L; let bad = 0; for (let s = 24; s < L - 24; s += TS) for (const o of [-off, off]) if (!at(a.x + X * s - Y * o, a.y + Y * s + X * o)) bad++; return bad < 3; };
  const link = (a, b, o) => { for (const [p, q] of [[a, b], [b, a]]) { const len = Math.hypot(q.x - p.x, q.y - p.y), dx = (q.x - p.x) / len, dy = (q.y - p.y) / len, e = { i: edges.length, a: p, b: q, dx, dy, len, ax: Math.abs(dy) > Math.abs(dx) ? 'v' : 'h', cars: [], xing: [], ...o }; for (const t of tracks) { const y = (t.y + 2) * TS; if (e.ax === 'v' && (y - p.y) * (y - q.y) < 0) e.xing.push({ s: Math.abs(y - p.y), t, x: p.x, y }); } edges.push(e); p.out.push(e); q.in.push(e); } edges.at(-1).rev = edges.at(-2); edges.at(-2).rev = edges.at(-1); };
  const node = o => { const n = { i: nodes.length, out: [], in: [], ...o }; nodes.push(n); return n; };
  for (const N of nets) if (!N.foot) { for (const L of N.J) for (const J of L) if (J.real) J.node = node({ x: J.x, y: J.y, r: N.cross + (N.lights ? 58 : 44), J, N }); for (let i = 0; i < N.V.length; i++) for (let j = 0; j < N.H.length; j++) for (const [a, b] of [[1, 0], [0, 1]]) { const p = N.J[i][j].node, q = N.J[i + a]?.[j + b]?.node; if (p && q && clear(p, q, N.off)) link(p, q, { off: N.off, top: N.top, N }); } }
  for (const L of z.links || []) { const near = p => { let b = null, d = 40; for (const n of nodes) if (n.J) { const q = Math.hypot(n.x - p[0], n.y - p[1]); if (q < d) { d = q; b = n; } } return b; }, A = near(L.pts[0]), B = near(L.pts.at(-1)); if (!A || !B) continue; let p = A; for (let k = 1; k < L.pts.length; k++) { const q = k === L.pts.length - 1 ? B : node({ x: L.pts[k][0], y: L.pts[k][1], r: HW.r, bend: 1 }); link(p, q, { off: HW.off, top: HW.top, hw: 1 }); p = q; } }
  /* nobody drives into a street that goes nowhere */ let cut = 1; while (cut) { cut = 0; for (const n of nodes) if (!n.dead && n.out.filter(e => !e.dead).length < 2) { n.dead = 1; cut = 1; for (const e of [...n.out, ...n.in]) e.dead = 1; } }
  const G = { nodes, edges: edges.filter(e => !e.dead) }; for (const n of nodes) { n.out = n.out.filter(e => !e.dead); n.in = n.in.filter(e => !e.dead); n.busy = new Set(); }
  /* where to look for a road near somebody */ G.grid = new Map(); for (const e of G.edges) for (let s = 0; s <= e.len; s += 120) { const k = (Math.floor((e.a.x + e.dx * s) / 512)) * 4096 + Math.floor((e.a.y + e.dy * s) / 512); let c = G.grid.get(k); if (!c) G.grid.set(k, c = new Set()); c.add(e); } return G;
}
export const edgesNear = (G, x, y, r) => { const out = new Set(); for (let j = Math.floor((y - r) / 512); j <= Math.floor((y + r) / 512); j++) for (let i = Math.floor((x - r) / 512); i <= Math.floor((x + r) / 512); i++) for (const e of G.grid.get(i * 4096 + j) || []) out.add(e); return [...out]; };
/** The place s along an edge, in its left lane, `side` pixels further out into the road. */
export const spot = (e, s, side = 0) => { const o = e.off - side; return { x: e.a.x + e.dx * s + e.dy * o, y: e.a.y + e.dy * s - e.dx * o }; };
const heading = e => Math.atan2(e.dy, e.dx), from = e => Math.min(e.a.r, e.len * .45), to = e => e.len - Math.min(e.b.r, e.len * .45);
/** The curve from the end of one edge to the start of the next. */
function curve(e, n) {
  const A = spot(e, to(e)), B = spot(n, from(n)), det = e.dx * n.dy - e.dy * n.dx; let C; if (Math.abs(det) > .2) { const t = ((B.x - A.x) * n.dy - (B.y - A.y) * n.dx) / det; C = { x: A.x + e.dx * t, y: A.y + e.dy * t }; } else C = { x: (A.x + B.x) / 2, y: (A.y + B.y) / 2 };
  /* 1 = across the oncoming lane, -1 = round the near corner, 0 = straight on. Straight up to the corner, then the bend itself, tight or wide */
  const turn = Math.abs(det) < .4 ? 0 : det > 0 ? 1 : -1, near = (p, q) => { const L = Math.hypot(q.x - p.x, q.y - p.y) || 1, k = turn ? Math.min(L, turn < 0 ? 20 : 54) / L : .3; return { x: q.x + (p.x - q.x) * k, y: q.y + (p.y - q.y) * k }; }, P = near(A, C), Q = near(B, C), pts = [A]; for (let i = 0; i <= 10; i++) { const t = i / 10; pts.push({ x: (1 - t) ** 2 * P.x + 2 * t * (1 - t) * C.x + t * t * Q.x, y: (1 - t) ** 2 * P.y + 2 * t * (1 - t) * C.y + t * t * Q.y }); } pts.push(B);
  const T = [0]; for (let i = 1; i < pts.length; i++) T.push(T[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y)); const len = T.at(-1);
  return { e, n, len, turn, pos(d) { let i = 1; while (i < pts.length - 1 && T[i] < d) i++; const p = pts[i - 1], q = pts[i], u = clamp((d - T[i - 1]) / (T[i] - T[i - 1] || 1), 0, 1); return { x: p.x + (q.x - p.x) * u, y: p.y + (q.y - p.y) * u, a: Math.hypot(q.x - p.x, q.y - p.y) > .5 ? Math.atan2(q.y - p.y, q.x - p.x) : heading(i > 6 ? n : e) }; } };
}
/** Who is in a junction, or promised the way through it. Cars that have left the world are forgotten here. */
const inside = J => { for (const q of J.busy) if (q.gone || q.node !== J) J.busy.delete(q); return J.busy; };
export const roads = {
  setupRoads() { this.roads = roadGraph(this.zones.world, this.nets, this.pack.world.tracks); },
  /** Put a car where it says it is: on the nearest stretch of road going its way. */
  onto(c) { const A = c.vert === undefined ? c.a : this.wants(c); let b = null, bd = 90; for (const e of edgesNear(this.roads, c.x, c.y, 200)) { if (Math.abs(angDiff(heading(e), A)) > .8) continue; const s = (c.x - e.a.x) * e.dx + (c.y - e.a.y) * e.dy; if (s < -20 || s > e.len + 20) continue; const S = clamp(s, from(e), to(e)), q = spot(e, S), d = Math.hypot(q.x - c.x, q.y - c.y); if (d < bd) { bd = d; b = e; c.s = S; } } if (!b) return false; this.takeEdge(c, b); return true; },
  takeEdge(c, e) { c.held = 0; c.e = e; c.k = null; c.n = null; c.vert = e.ax === 'v' ? 1 : 0; c.dir = (e.ax === 'v' ? e.dy : e.dx) > 0 ? 1 : -1; const O = e.b.out.filter(n => n !== e.rev); /* mostly straight on */ const straight = O.filter(n => n.dx * e.dx + n.dy * e.dy > .7); c.n = (straight.length && Math.random() < .55 ? straight : O)[Math.random() * (straight.length && c.rush ? straight.length : O.length) | 0] || O[0] || null; if (c.n && straight.length && Math.random() < .5) c.n = straight[0]; c.kv = c.n ? curve(e, c.n) : null; if (!c.n) c.gone = 1; },
  /** Who is where, once a tick. */
  sortRoads() { for (const e of this.roads.edges) if (e.cars.length) e.cars.length = 0; for (const c of this.cars) { if (c.gone || !c.net || c.fly || c.by) { if (c.node) { c.node.busy.delete(c); c.node = null; } continue; } if (!c.e && !this.onto(c)) { c.net = null; continue; } if (!c.k) c.e.cars.push(c); } for (const e of this.roads.edges) if (e.cars.length > 1) e.cars.sort((a, b) => a.s - b.s); },
  /** May this car go into the junction at the end of its road now? */
  mayEnter(c) {
    if (c.held > 260 && c.e.b.out.length > 2) { /* tired of waiting for this street: take another */ c.held = 0; const O = c.e.b.out.filter(n => n !== c.e.rev && n !== c.n); if (O.length) { c.n = O[Math.random() * O.length | 0]; c.kv = curve(c.e, c.n); } }
    const e = c.e, J = e.b, k = c.kv, rush = c.rush > this.tick; if (J.bend) return true; if (rush) return true; const real = J.J && !(J.J.objs.length && J.J.objs.every(o => o.dmg?.s === 3)), lit = real && J.N.lights;
    if (lit) { const l = lightOf(J.J.seed, e.ax, this.time), room = to(e) - c.s; if (l === 'r' || l === 'a' && room > c.sp * .3) return false; }
    else if (e.ax === 'v' && c.stopped !== J) { /* a stop sign means stop */ if (c.sp > 5 || to(e) - c.s > 10) return false; c.stopT = (c.stopT || 0) + 1; if (c.stopT < 22) return false; c.stopT = 0; c.stopped = J; }
    for (const q of inside(J)) { if (q === c || q.gone) continue; const o = q.kv; if (!o || o.e === e) continue; const facing = o.e.dx * e.dx + o.e.dy * e.dy < -.7; if (facing && k.turn !== 1 && o.turn !== 1) continue; /* two turning across each other would meet in the middle: the second waits until the first is past it */ if (facing && k.turn === 1 && o.turn === 1 && q.k && q.kd > q.k.len * .5) continue; if (o.n !== k.n && o.turn === -1 && k.turn === -1) continue; return false; }
    if (k.turn === 1 || !lit && e.ax === 'v') for (const o of J.in) { if (o === e || k.turn !== 1 && o.ax === e.ax || lit && o.ax !== e.ax) continue; const q = o.cars.at(-1); if (q && q.sp > 24 && to(o) - q.s < 120 && !(q.kv?.turn === 1 && k.turn === 1 && o.ax === e.ax)) return false; }
    /* never stop on top of a crossing: only go if there is room on the far side */ let due = 0; for (const q of inside(J)) if (q !== c && q.kv?.n === c.n) due++; const f = c.n.cars[0], room = (f ? f.s : to(c.n) + 74) - from(c.n) - due * 78; return room >= 74;
  },
  /** Anything alive, or anything left standing, in front of the bonnet. Returns how much room there is. */
  inTheWay(c, A) {
    const X = Math.cos(A), Y = Math.sin(A); let room = 1e9, who = 0; this.near('world', c.x + X * 62, c.y + Y * 56, 60, q => {
      if (q === c || q.gone || q.dead && q.kind !== 'p' || q.kind === 'b' || q.drive || q.fly || q.id === c.jackBy) return; const car = q.ob === 'car'; if (q.kind === 'o' && !car || car && (q.wreck ? 0 : q.e)) return; const dx = q.x - c.x, dy = q.y - c.y, f = dx * X + dy * Y, s = Math.abs(-dx * Y + dy * X), going = !car && (q.kind === 'c' || q.kind === 'n') && (q.mx || q.my); if (f < 12 || f > 118 || s > (car ? 26 : going && f > 24 ? 34 : 20)) return; const r = f - HALF - (car ? HALF : 12); if (r < room) { room = r; who = car ? 1 : 2; } });
    const z = this.zones.world; for (const d of [44, 58]) if (z.b(Math.floor((c.x + X * d) / TS), Math.floor((c.y + Y * d) / TS)) && d - HALF - 8 < room) { room = d - HALF - 8; who = 1; } return { room, who };
  },
  tickCar(c) {
    if (!c.e) return; const T = this.tick, e = c.e, k = c.k, J = e.b, rush = c.rush > T, top = c.jackBy ? 46 : (k ? Math.min(k.n.top, e.top) * (k.turn ? .52 : .9) : e.top) * (rush ? 1.7 : 1) * (.9 + (c.id % 5) * .04); let room = 1e9;
    const A = k ? k.pos(c.kd).a : heading(e), W = this.inTheWay(c, A);
    if (k) { const f = k.n.cars[0]; if (f && f !== c) room = k.len - c.kd + f.s - from(k.n) - HALF * 2 - 4; for (const q of inside(J)) if (q !== c && q.k && q.kd > c.kd && (q.kv.n === k.n || q.kv.e === e && q.kd < k.len * .7)) room = Math.min(room, q.kd - c.kd - HALF * 2 - 4); }
    else { const L = e.cars, f = L[L.indexOf(c) + 1], end = to(e) - c.s; if (f) room = f.s - c.s - HALF * 2 - 6; else for (const q of inside(J)) if (q !== c && q.k && q.kv.e === e && q.kd < 170) room = Math.min(room, end + q.kd - HALF * 2 - 6);
      c.wait = 0; if (c.node === J) { /* already promised the way through */ } else if (end < 190 && !this.mayEnter(c)) { if (end < room) { room = end - 1; c.wait = 1; c.held = end < 12 ? (c.held || 0) + 1 : 0; } } else if (end < 60) { c.node = J; J.busy.add(c); } for (const x of e.xing) { const d = x.s - 62 - c.s; if (d > -20 && d < 200 && onTrack(x.t, this.time).some(q => Math.abs(q.x - x.x) < 900 && (x.x - q.x) * q.dir > -420)) room = Math.min(room, Math.max(0, d)); } }
    if (W.who === 2 && !rush) room = Math.min(room, W.room); else if (W.who === 1) { /* round it, if nothing is coming */ const ease = !k && !c.wait && e.len > 200; if (ease && c.sp < 12) { const O = e.rev?.cars.some(q => { const s = e.len - q.s; return s > c.s - 60 && s < c.s + 330; }); if (!O || (c.stuckT || 0) > 240) c.pass = T + 100; } if (!(c.pass > T)) room = Math.min(room, W.room); }
    const want = c.pass > T && !k ? e.off * 1.7 : 0; c.side = (c.side || 0) + clamp(want - (c.side || 0), -1.3, 1.3) * (c.sp > 6 || want ? 1 : .2);
    const v = room >= 1e8 ? top : Math.min(top, room <= 2 ? 0 : Math.sqrt(2 * 230 * Math.max(0, room - 2))); c.sp = v > c.sp ? Math.min(v, c.sp + 4.2) : Math.max(v, c.sp - 13); if (c.pass > T) c.sp = Math.min(c.sp, 54);
    if (c.sp < 2) { c.stuckT = (c.stuckT || 0) + 1; if (W.who === 2 && !c.wait) { if (c.stuckT % 90 === 50) this.fx(c, { e: 'honk', x: c.x, y: c.y - 24 }); if (c.stuckT % 60 === 40) this.near('world', c.x + Math.cos(A) * 50, c.y + Math.sin(A) * 46, 40, q => { if (q.kind === 'c' && !q.trapped) { q.leg = q.goal = null; q.hurry = T + 60; } }); } /* boxed in for good: they get out and walk, once nobody is looking */ if (c.stuckT > 1500 && !this.playerNear('world', c.x, c.y, 430)) c.gone = 1; } else c.stuckT = 0;
    let d = c.sp / TICK; if (!k && c.s + d >= to(e)) { d -= to(e) - c.s; c.s = to(e); if (!c.kv) { c.gone = 1; return; } c.k = c.kv; c.kd = 0; c.node = J; J.busy.add(c); } if (c.k) { c.kd += d; if (c.kd >= c.k.len) { const n = c.k.n, over = c.kd - c.k.len; J.busy.delete(c); c.node = null; this.takeEdge(c, n); c.s = from(n) + over; if (c.stopped !== J) c.stopped = null; } } else c.s += d;
    let p; if (c.k) { p = c.k.pos(c.kd); c.side *= .9; } else { p = spot(c.e, c.s, c.side); p.a = heading(c.e) + clamp((want - c.side) * .012, -.3, .3); } c.x = p.x; c.y = p.y; c.a += angDiff(c.a, p.a) * .5; if (c.sp > 55) this.carHits(c, c.a, null);
  },
  /** Traffic turns up just out of sight, already on its way. */
  spawnCar(p) {
    const E = edgesNear(this.roads, p.x, p.y, 520); for (let t = 0; t < 10 && E.length; t++) { const e = E[Math.random() * E.length | 0], s = from(e) + Math.random() * Math.max(0, to(e) - from(e) - 60), q = spot(e, s), d = Math.hypot(q.x - p.x, q.y - p.y); if (d < 300 || d > 560 || this.playerNear('world', q.x, q.y, 292) || this.zones.world.b(q.x / TS | 0, q.y / TS | 0) || this.cars.some(o => !o.gone && Math.hypot(o.x - q.x, o.y - q.y) < 130)) continue; const c = this.addCar({ net: e.N || 1, x: q.x, y: q.y, a: heading(e), sp: e.top * .7, drv: this.someone() }); c.s = s; this.takeEdge(c, e); return c; } return null;
  },
};
