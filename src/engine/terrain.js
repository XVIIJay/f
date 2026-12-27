// A world that breaks. Buildings, trees and street furniture take damage, collapse, and are rebuilt in real time.
import { TS, footOf } from './world.js';
import { clamp, dist } from './util.js';
const MIN = 60000;                                  // real milliseconds, not game time
export const REBUILD = { hurt: 12 * MIN, down: 20 * MIN, prop: 10 * MIN, scar: 10 * MIN };
const HP = { rock: 60, boulder: 80, car: 55, torii: 90, lantern: 18, lamp: 16, vend: 30, bench: 14, bush: 8, stump: 30, bin: 10, planter: 14, signpost: 12, mail: 12, bike: 8, pot: 6 };
const FIXED = new Set(['board', 'altar', 'forge', 'dummy', 'weights', 'ticket', 'gate', 'stairs', 'wardrobe', 'locker']); // things people need
/** Which tiles an object occupies. */
export function footprint(o) { if (o.k === 'bld') { const x = o.x / TS | 0, y = (o.y - o.d) / TS | 0, L = []; for (let j = 0; j < o.d / TS; j++) for (let i = 0; i < o.w / TS; i++) L.push([x + i, y + j]); return L; } const [fw, fh] = footOf(o.k), ty = Math.floor((o.y - 14) / TS), x0 = Math.round(o.x / TS - fw / 2), L = []; for (let j = 0; j < fh; j++) for (let i = 0; i < fw; i++) L.push([x0 + i, ty - j]); return L; }
/** tile index -> object index, built once per zone. */
export function tileObjs(z) { if (z.tobj) return z.tobj; const M = z.tobj = new Map(); z.objs.forEach((o, i) => { if (FIXED.has(o.k)) return; for (const [x, y] of footprint(o)) if (z.in(x, y) && [1, 4].includes(z.b(x, y))) M.set(z.i(x, y), i); }); return M; }
/** Put an object into a damage state. Shared by server and client, and safe to repeat. s: 0 whole, 1 cracked, 2 holed, 3 down, 4 being rebuilt */
export function setWreck(z, i, s, holes) { const o = z.objs[i]; if (!o) return; tileObjs(z); const was = o.dmg?.s || 0; o.dmg = s ? { s, h: holes || [] } : null; const open = s === 3, wasOpen = was === 3; if (open === wasOpen && z.wreckB?.has(i) === open) return; z.wreckB ||= new Map(); if (open) { const keep = []; for (const [x, y] of footprint(o)) if (z.in(x, y) && z.tobj.get(z.i(x, y)) === i) { keep.push([z.i(x, y), z.block[z.i(x, y)]]); z.block[z.i(x, y)] = 0; } z.wreckB.set(i, keep); } else { for (const [t, b] of z.wreckB.get(i) || []) z.block[t] = b; z.wreckB.delete(i); } }
export const clearWrecks = z => { for (const o of z.objs) if (o.dmg) { const i = z.objs.indexOf(o); setWreck(z, i, 0); } };
export const terrain = {
  setupTerrain(saved) { this.wrecks = {}; this.scars = []; for (const id in this.zones) clearWrecks(this.zones[id]); const now = Date.now(); for (const id in saved?.w || {}) if (this.zones[id]) for (const i in saved.w[id]) { const q = saved.w[id][i]; if (q.t > now) { (this.wrecks[id] ||= {})[i] = q; setWreck(this.zones[id], +i, q.s, q.h); } } for (const s of saved?.s || []) if (s.t > now && this.zones[s.z]) this.scars.push(s); this.wreckV = {}; },
  terrainSave() { return { w: this.wrecks, s: this.scars }; },
  maxHp: o => o.k === 'bld' ? 70 + o.w * o.d / 256 * 4 : HP[o.k] ?? 26,
  /** Hit the scenery. Returns true if something gave way completely, so whatever hit it can keep going. */
  smash(zone, x, y, pow, r = 12, a = 0) {
    const z = this.zones[zone]; if (!z || z.indoor || pow < 4) return false; const M = tileObjs(z), seen = new Set(); let through = false; for (let j = Math.floor((y - r) / TS); j <= Math.floor((y + r) / TS); j++) for (let i = Math.floor((x - r) / TS); i <= Math.floor((x + r) / TS); i++) { if (!z.in(i, j)) continue; const k = M.get(z.i(i, j)); if (k !== undefined) seen.add(k); }
    for (const k of seen) { const o = z.objs[k], W = this.wrecks[zone] ||= {}, q = W[k] ||= { s: 0, hp: this.maxHp(o), h: [], t: 0 }; if (q.s === 3) continue; if (q.s === 4) { q.s = 1; q.hp = this.maxHp(o) * .5; } q.hp -= pow; const full = this.maxHp(o), bld = o.k === 'bld', keep = bld && (z.regionAt(x, y)?.safe || z.portals.some(p => p.x * TS >= o.x - TS && p.x * TS <= o.x + o.w && p.y * TS >= o.y - o.d - TS && p.y * TS <= o.y + TS)); // doors people need stay standing
      if (bld && pow > 14 && q.h.length < 7) q.h.push([Math.round(clamp(x - o.x, 9, o.w - 9)), Math.round(clamp(8 + Math.random() * Math.min(38, o.h - 20) + (o.y - y < TS ? 0 : 6), 7, o.h - 8)), Math.round(clamp(6 + pow / 7, 7, 19))]);
      const s = q.hp <= 0 ? (keep ? 2 : 3) : bld ? (q.h.length > 1 || q.hp < full * .5 ? 2 : 1) : q.s; if (q.hp <= 0 && keep) q.hp = 1; const now = Date.now(); q.t = now + (bld ? s === 3 ? REBUILD.down : REBUILD.hurt : REBUILD.prop); if (!s) { q.s = 0; continue; } const fell = s === 3 && q.s !== 3; q.s = s; setWreck(z, k, s, q.h); this.wreckV[zone] = (this.wreckV[zone] || 0) + 1; this.wreckD = 1; (this.wreckQ ||= []).push([zone, k]); this.fx({ zone, x, y }, { e: 'wreck', x: fell ? (bld ? o.x + o.w / 2 : o.x) : x, y: fell ? o.y : y, k: bld ? 'bld' : o.k, w: bld ? o.w : 18, h: bld ? o.h : 26, s, a, p: Math.round(pow) }, 700); if (fell) through = true; }
    return through;
  },
  /** Marks left in the ground: craters and cuts. */
  scarGround(zone, x, y, r, k = 'crater', a = 0) { const z = this.zones[zone]; if (!z || z.b(x / TS | 0, y / TS | 0) === 2) return; const s = { id: this.nid++, z: zone, x: Math.round(x), y: Math.round(y), r: Math.round(r), k, a: Math.round(a * 100) / 100, t: Date.now() + REBUILD.scar }; this.scars.push(s); const L = this.scars.filter(q => q.z === zone); if (L.length > 90) this.scars.splice(this.scars.indexOf(L[0]), 1); (this.scarQ ||= []).push(s); this.wreckD = 1; },
  /** Once a second: rebuild what is due. Nothing is rebuilt on top of somebody. */
  tickTerrain() {
    const now = Date.now(); for (const id in this.wrecks) { const z = this.zones[id], W = this.wrecks[id]; for (const k in W) { const q = W[k], o = z.objs[k]; if (q.s === 3 && o.k === 'bld' && q.t - now < 4 * MIN && !this.stoodIn(id, o)) { q.s = 4; q.h = []; setWreck(z, +k, 4, []); (this.wreckQ ||= []).push([id, +k]); } if (q.t > now) continue; if (q.s === 3 && this.stoodIn(id, o)) { q.t = now + 5000; continue; } delete W[k]; setWreck(z, +k, 0); (this.wreckQ ||= []).push([id, +k]); this.wreckD = 1; } }
    if (this.scars.length && this.scars[0].t < now) this.scars = this.scars.filter(s => s.t > now);
  },
  stoodIn(zone, o) { const F = footprint(o); if (!F.length) return false; const X = F.map(q => q[0]), Y = F.map(q => q[1]), x0 = Math.min(...X) * TS - 6, y0 = Math.min(...Y) * TS - 6, x1 = Math.max(...X) * TS + 22, y1 = Math.max(...Y) * TS + 22; return this.inZone(zone).some(e => e.kind !== 'o' && !e.gone && e.x > x0 && e.x < x1 && e.y > y0 && e.y < y1); },
  /** Tell each player about scenery damage in their zone: everything on arrival, then only changes. */
  sendTerrain(p) { const L = this.wreckQ, S = this.scarQ; if (p.wz !== p.zone) { p.wz = p.zone; const W = this.wrecks[p.zone] || {}; p.send({ t: 'wreck', z: p.zone, full: 1, o: Object.keys(W).filter(k => W[k].s).map(k => [+k, W[k].s, W[k].h]), c: this.scars.filter(s => s.z === p.zone) }); return; } if (!L?.length && !S?.length) return; const o = (L || []).filter(q => q[0] === p.zone).map(([, k]) => { const q = this.wrecks[p.zone]?.[k]; return [k, q?.s || 0, q?.h || []]; }), c = (S || []).filter(s => s.z === p.zone); if (o.length || c.length) p.send({ t: 'wreck', z: p.zone, o, c }); },
  /** Somebody moving far too fast meets a wall. */
  slam(e, v, a) {
    if (e.slamT > this.tick) return false; e.slamT = this.tick + 5; const by = this.ents.get(e.thrown?.by ?? e.lastBy), pow = v / 7 * (e.boss ? 1.3 : 1), x = e.x + Math.cos(a) * 13, y = e.y + Math.sin(a) * 13, through = this.smash(e.zone, x, y, pow, 13, a); this.fx(e, { e: 'slam', x: e.x + Math.cos(a) * 8, y: e.y - 8, a, p: Math.round(pow), id: e.id }, 600); this.scarGround(e.zone, e.x, e.y, clamp(8 + pow / 6, 9, 26)); const dmg = clamp(v / 420, .4, 2.6) * (e.thrown?.dmg || 1) * (e.kind === 'p' && by?.kind !== 'p' ? .5 : 1); if (by && by !== e && this.canHurt(by, e)) this.hit(by, e, { dmg, phys: 1, type: 'blunt', heavy: 1, down: !through, unseen: 1, face: .5, crash: 1 }); else this.hurt(e, e.maxHp * .04, null, {}); if (through) { e.vx = Math.cos(a) * v * .72; e.vy = Math.sin(a) * v * .72; return true; } e.vx = -Math.cos(a) * 40; e.vy = -Math.sin(a) * 40; e.thrown = null; e.stagger = Math.max(e.stagger || 0, 22); return false;
  },
  /** Send someone flying: they keep their speed, bowl others over, and go through things. */
  launch(by, e, a, f, dmg = 1) { if (e.overwhelm) return; f *= e.boss ? .42 : 1; e.thrown = { by: by?.id, t0: this.tick, t: Math.round(clamp(f / 38, 9, 34)), dmg }; if (by && f > 190 && by !== e) { this.count(by, 'launched'); by.chase = { id: e.id, until: this.tick + 52, n: 0 }; } e.stagger = Math.max(e.stagger || 0, e.boss ? 8 : Math.round(clamp(f / 34, 12, 34))); e.vx = Math.cos(a) * f; e.vy = Math.sin(a) * f; e.act = e.boss ? e.act : null; },
  distTo: (a, b) => dist(a, b),
};
