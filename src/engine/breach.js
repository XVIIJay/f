// Walls indoors are only as strong as whoever hits them. Fast enough and you come out the other side: into the next room, or the street.
import { TS, B } from './world.js';
import { clamp } from './util.js'; import { setWreck } from './terrain.js';
export const HOLE_MS = 12 * 60000, THROUGH = 200, OUTSIDE = 250;
/** Open or close a wall tile. Shared by server and client, and safe to repeat. */
export function punch(z, i, g, out) { const H = z.holed ||= new Map(); if (H.has(i)) return false; H.set(i, { b: z.block[i], g: z.ground[i], to: g, out: out ?? null, t: Date.now() + HOLE_MS }); z.block[i] = 0; z.ground[i] = g; return true; }
export function mendWall(z, i) { const q = z.holed?.get(i); if (!q) return false; z.block[i] = q.b; z.ground[i] = q.g; z.holed.delete(i); return true; }
export const mendAll = z => { for (const i of [...(z.holed?.keys() || [])]) mendWall(z, i); };
export const breach = {
  /** Where this flight would come out, or null if the wall wins. */
  breachPlan(e, v, a) {
    const z = this.zones[e.zone]; if (!z.indoor || e.overwhelm || v < THROUGH) return null; const ca = Math.cos(a), sa = Math.sin(a), T = [], seen = new Set(); let wall = 0, land = null, floor = z.ground[z.i(e.x / TS | 0, e.y / TS | 0)];
    for (let d = 3; d <= TS * 11; d += 3) { const x = e.x + ca * d, y = e.y + sa * d, i = Math.floor(x / TS), j = Math.floor(y / TS); if (!z.in(i, j)) break; const b = z.b(i, j); if (!b) { if (T.length && ![[-6, -4], [6, -4], [-6, 4], [6, 4]].some(([p, q]) => z.solid(x + p, y + q))) { land = { x, y }; break; } continue; } const k = z.i(i, j); if (seen.has(k)) continue; seen.add(k); T.push([i, j]); if (b === B.WALL || b === B.CLIFF) wall = 1; }
    if (!T.length) return null; if (!land && (v < OUTSIDE || !this.mayLeave(e, z))) return null; return { T, wall, land, floor, out: !land, a };
  },
  /** Story fights, spars and contests stay where they are being held. */
  mayLeave(e, z) { const by = e.thrown?.by && this.ents.get(e.thrown.by); if (by && (by.boss || by.bossOf || by.quest || by.raid || by.exam || by.ritual)) return false; /* and neither does whoever came to fight them */ return !(z.id === 'arena' || e.quest || e.bossOf || e.exam || e.ritual || e.raid || e.duel || e.spar || e.owner || e.boss) && !!this.outsideOf(z, 0); },
  /** The street on the side of the building you left by. `b` is the building itself, `s` the side. */
  outsideOf(z, a) {
    const q = z.portals.find(p => p.exit && p.to), P = q && this.zones[q.to], D = P?.portals.find(p => p.to === z.id); if (!D) return null; const dx = D.x * TS + 8, dy = D.y * TS + 8, ca = Math.cos(a), sa = Math.sin(a), o = P.objs.find(o => o.k === 'bld' && dx >= o.x - 4 && dx <= o.x + o.w + 4 && dy >= o.y - o.d - TS && dy <= o.y + TS); let x = dx + ca * 40, y = dy + sa * 40, wx = dx, wy = dy;
    if (o) { if (Math.abs(ca) > Math.abs(sa) * .8) { x = ca > 0 ? o.x + o.w + 14 : o.x - 14; y = o.y - Math.min(o.d * .5, 24); wx = ca > 0 ? o.x + o.w - 6 : o.x + 6; wy = y; } else { x = clamp(dx + ca * 60, o.x + 12, o.x + o.w - 12); y = sa > 0 ? o.y + 16 : o.y - o.d - 14; wx = x; wy = sa > 0 ? o.y - 6 : o.y - o.d + 6; } }
    const f = P.freeNear(clamp(x / TS | 0, 1, P.w - 2), clamp(y / TS | 0, 1, P.h - 2), 9); return P.solid(f.x, f.y) ? null : { zone: P.id, x: f.x, y: f.y, wx, wy, b: o, s: Math.abs(ca) > Math.abs(sa) * .8 ? ca > 0 ? 'r' : 'l' : sa > 0 ? 'f' : 'b' };
  },
  breakOut(e, p, v, a) {
    const z = this.zones[e.zone], ca = Math.cos(a), sa = Math.sin(a), side = Math.abs(ca) > Math.abs(sa), pow = Math.round(v / 4); if (p.wall) { const last = p.T[p.T.length - 1], door = new Set(z.portals.map(q => z.i(q.x, q.y))); for (const [i, j] of p.T) for (const [m, n] of side ? [[i, j], [i, j - 1]] : [[i, j], [i + 1, j]]) { if (!z.in(m, n) || !z.b(m, n) || door.has(z.i(m, n))) continue; const k = z.i(m, n), out = p.out && (side ? i === last[0] : j === last[1]) ? a : null; if (punch(z, k, p.floor, out)) (this.holeQ ||= []).push([e.zone, k]); } }
    this.fx(e, { e: 'wreck', x: e.x + ca * 14, y: e.y + sa * 14, k: p.wall ? 'bld' : 'desk', w: 16, h: 40, s: 1, a, p: pow }, 700); if (e.thrown) e.thrown.t = Math.max(e.thrown.t, 9); if (p.wall && e.thrown?.by) { const by = this.ents.get(e.thrown.by); if (by?.kind === 'p') this.count(by, 'walls'); }
    if (p.land) { e.x = p.land.x; e.y = p.land.y; e.warp = (e.warp || 0) + 1; this.fx(e, { e: 'wreck', x: e.x, y: e.y, k: 'bld', w: 16, h: 30, s: 1, a, p: pow }, 700); } else this.stepOutside(e, z, a, v); e.vx = ca * v * .74; e.vy = sa * v * .74; return true;
  },
  /** Hit by something far beyond you, a building is not where you are any more. */
  hurlOut(e, a, v) { const z = this.zones[e.zone], ca = Math.cos(a), sa = Math.sin(a), H = e.thrown, T = [], seen = new Set(); let wall = 0; for (let d = 3; d < TS * 60; d += 3) { const i = Math.floor((e.x + ca * d) / TS), j = Math.floor((e.y + sa * d) / TS); if (!z.in(i, j)) break; if (!z.b(i, j)) { if (wall && T.length > 1 && !z.g(i, j)) break; continue; } const k = z.i(i, j); if (seen.has(k)) continue; seen.add(k); if (T.length < 26) T.push([i, j]); wall = 1; } if (!T.length) return false; const floor = z.ground[z.i(e.x / TS | 0, e.y / TS | 0)]; if (!this.breakOut(e, { T, wall, land: null, floor, out: 1, a }, v, a)) return false; e.vx = ca * v * .86; e.vy = sa * v * .86; e.thrown = { ...H, t: Math.max(H.t, 36) }; e.stagger = Math.max(e.stagger, H.t); return true; },
  stepOutside(e, z, a, v = 0) { const o = this.outsideOf(z, a); if (!o) return false; const from = z.freeNear((e.x - Math.cos(a) * 26) / TS | 0, (e.y - Math.sin(a) * 26) / TS | 0, 5); e.zone = o.zone; e.x = o.x; e.y = o.y; e.warp = (e.warp || 0) + 1; e.route = null; e.domIn = undefined; if (e.home) e.home = { x: o.x, y: o.y }; if (e.kind === 'p') { e.act = e.channel = null; e.portalT = this.tick + 20; e.known.clear(); e.send({ t: 'zone', zone: e.zone, x: e.x, y: e.y, hole: 1 }); } if (v) { this.smash(o.zone, o.wx, o.wy, clamp(v / 9, 16, 240), v > 1400 ? 22 : 12, a); this.leaveHole(o, z, from); this.fx(e, { e: 'wreck', x: o.wx, y: o.wy, k: 'bld', w: 20, h: 40, s: 1, a, p: Math.round(v / 4) }, 700); } return true; },
  /** The wall they went through, seen from the street. It stays open as long as the damage does, and it goes both ways. */
  leaveHole(o, z, from) {
    const P = this.zones[o.zone], b = o.b, k = b ? P.objs.indexOf(b) : -1; if (k < 0) return; const W = this.wrecks[P.id] ||= {}, q = W[k] ||= { s: 0, hp: this.maxHp(b), h: [], t: 0 }; if (q.s > 2) return; const X = o.s === 'r' ? b.w - 11 : o.s === 'l' ? 11 : clamp(o.wx - b.x, 18, b.w - 18), Y = o.s === 'b' ? b.h - 8 : o.s === 'f' ? 15 : clamp(Math.round(b.y - o.y) + 13, 15, Math.max(15, b.h * .6)), near = h => h.length < 4 ? Math.hypot(h[0] - X, h[1] - Y) < 34 : Math.hypot(h[4] - (o.x - b.x), h[5] - (o.y - b.y)) < 26;
    q.h = q.h.filter(h => !near(h)); while (q.h.length > 6) q.h.splice(Math.max(0, q.h.findIndex(h => h.length < 4)), 1); q.h.push([Math.round(X), Y, o.s === 'b' ? 11 : 17, z.id, Math.round(o.x - b.x), Math.round(o.y - b.y), Math.round(from.x), Math.round(from.y)]); q.s = 2; q.t = Math.max(q.t, Date.now() + HOLE_MS); setWreck(P, k, 2, q.h); this.wreckV[P.id] = (this.wreckV[P.id] || 0) + 1; this.wreckD = 1; (this.wreckQ ||= []).push([P.id, k]);
  },
  /** The nearest opening somebody could climb back in by. */
  wayNear(p, r = 34) { const z = this.zones[p.zone]; let b = null, d = r; for (const L of z.ways?.values() || []) for (const w of L) { const q = Math.hypot(w.x - p.x, w.y - p.y); if (q < d) { d = q; b = w; } } return b; },
  climbIn(p, w) {
    const z = this.zones[w.to], D = this.zones[p.zone].portals.find(q => q.to === w.to); if (!z || p.duel || p.portalT > this.tick) return false; if (D?.req?.lvl > p.lvl) { this.toast(p, `A barrier turns you away. (Level ${D.req.lvl})`, 'bad'); return true; }
    ((p.hostCh || p.ch).door ||= {})[w.to] = { zone: p.zone, x: w.x, y: w.y, px: Math.round(p.x), py: Math.round(p.y) }; const f = z.solid(w.ix, w.iy) ? z.freeNear(w.ix / TS | 0, w.iy / TS | 0, 6) : { x: w.ix, y: w.iy }; this.fx(p, { e: 'step', x: p.x, y: p.y, tx: w.x, ty: w.y - 10, id: p.id }); this.moveTo(p, w.to, f.x, f.y); p.bump = 0; return true;
  },
  /** Holes can be walked through, too. */
  useHole(p) { const z = this.zones[p.zone]; if (!z.holed?.size || p.portalT > this.tick || p.thrown || p.duel || p.heldBy || p.cmbBy) return; const q = z.holed.get(z.i(p.x / TS | 0, p.y / TS | 0)); if (q && q.out !== null) { const at = p.zone; this.later(1, () => { if (p.zone === at && !p.dead && this.players.has(p.id)) this.stepOutside(p, z, q.out); }); } },
  tickHoles() { const now = Date.now(); for (const id in this.zones) { const z = this.zones[id]; if (!z.holed?.size) continue; for (const [i, q] of [...z.holed]) { if (q.t > now) continue; const x = (i % z.w) * TS + 8, y = (i / z.w | 0) * TS + 8; if (this.inZone(id).some(e => e.kind !== 'o' && e.kind !== 'b' && !e.gone && Math.abs(e.x - x) < 22 && Math.abs(e.y - y) < 22)) continue; mendWall(z, i); (this.holeQ ||= []).push([id, i]); } } },
  holesOf(id) { return [...(this.zones[id].holed || [])].map(([i, q]) => [i, q.to]); },
};
