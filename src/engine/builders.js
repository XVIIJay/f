// Putting it back up. A ruin is cleared, then a crew arrives with timber and brick and works on it where everybody can see.
// They can be frightened off, which stops the clock, and what they have put up is not strong enough to survive another fight.
import { clamp } from './util.js';
export const STAGES = 6, CREW = [3, 6], SHY = 230;
export const stageOf = (q, now) => clamp(Math.floor((now - q.b) / (q.t - q.b) * STAGES), 0, STAGES - 1);
const front = o => o.y + 9, MALLET = { id: 'mallet', cat: 'blunt', shape: 'hammer', c: '#a9aeba', g: '#7a5233', len: 9 }, LOAD = [{ id: 'plank', cat: 'polearm', shape: 'staff', c: '#b0834a', len: 13 }, { id: 'brick', cat: 'blunt', shape: 'brick', c: '#a8553a', len: 5 }];
export const builders = {
  /** Once a second for every site: raise it a stage, keep a crew there while somebody is near enough to see. */
  tickSite(id, k, q, o, now) {
    if (q.b === undefined) q.b = now; const mid = { zone: id, x: o.x + o.w / 2, y: front(o) }, seen = this.playerNear(id, mid.x, mid.y, 620), crew = [...(q.crew || [])].map(i => this.ents.get(i)).filter(e => e && !e.dead && !e.gone);
    if (crew.some(e => e.panic > this.tick) || seen && this.fighting(id, mid, SHY)) { q.b += 1000; q.t += 1000; q.idle = 1; } else q.idle = 0;
    const st = stageOf(q, now); if (q.h?.[0] !== st) { q.h = [st]; (this.wreckQ ||= []).push([id, +k]); this.reWreck(id, k, q); }
    if (!seen) { for (const e of crew) e.gone = 1; q.crew = []; return; }
    const want = clamp(Math.round(o.w / 42), ...CREW); if (crew.length < want && !q.idle) { const side = Math.random() < .5 ? -1 : 1, e = this.spawnCiv(id, side < 0 ? o.x - 26 : o.x + o.w + 26, front(o) + 8); if (e) { Object.assign(e.app, { hat: 3, hatC: '#f0c030', jk: 6, jkC: '#e8762a', pt: 0, ptC: '#4a5a7a', sh: 4, shC: '#6b4a35', bk: 0 }); e.job = { k: +k, n: 0, s: 'fetch' }; e.idle = 0; crew.push(e); } } q.crew = crew.map(e => e.id);
  },
  fighting(id, m, r) { let f = 0; this.near(id, m.x, m.y, r, e => { if (e.kind !== 'c' && e.kind !== 'o' && e.combatT > this.tick - 60) f = 1; }); return f; },
  /** Out of materials: to the pile. Loaded: to the wall. At the wall: put it in. */
  work(e) {
    const J = e.job, T = this.tick, z = this.zones[e.zone], q = this.wrecks[e.zone]?.[J.k], o = z.objs[J.k]; if (!q || q.s !== 4 || !o) { this.carryTool(e, null); e.job = null; e.pose = null; return; }
    const pile = { x: J.k + e.id & 1 ? o.x + 10 : o.x + o.w - 10, y: front(o) + 15 }, spot = () => ({ x: o.x + 14 + Math.random() * (o.w - 28), y: front(o) + 1 }); if (J.s === 'work') { e.mx = e.my = 0; e.dir = 1; e.pose = 'hammer'; if ((T + e.id) % 15 === 0) this.fx(e, { e: 'tap', x: e.x + 4, y: e.y - 16 }, 260); if (T > J.until) { J.s = 'fetch'; J.to = null; e.pose = null; this.carryTool(e, null); } return; }
    const to = J.to ||= J.s === 'fetch' ? pile : spot(), d = Math.hypot(to.x - e.x, to.y - e.y); if (d < 9 || (J.t = (J.t || 0) + 1) > 260) { J.t = 0; J.to = null; if (J.s === 'fetch') { J.s = 'carry'; this.carryTool(e, LOAD[Math.random() * 2 | 0]); } else { J.s = 'work'; J.until = T + 70 + Math.random() * 80; this.carryTool(e, MALLET); } return; } this.go(e, Math.atan2(to.y - e.y, to.x - e.x), J.s === 'carry' ? .5 : .7);
  },
  carryTool(e, w) { if ((e.weapon?.id || null) === (w?.id || null)) return; e.weapon = w; e.wcat = 'fist'; this.redescribe(e); },
  /** Half-built and hit again: all of it comes down, on whoever is under it. */
  caveIn(id, k, q, o, now) {
    const st = q.h?.[0] || 0; for (const i of q.crew || []) { const e = this.ents.get(i); if (e) { e.job = null; e.pose = null; this.carryTool(e, null); e.panic = this.tick + 260; e.pA = Math.atan2(e.y - o.y + 60, e.x - o.x - o.w / 2) + (Math.random() - .5) * .6; } } q.crew = [];
    const x = o.x + o.w / 2; this.fx({ zone: id, x, y: o.y }, { e: 'cavein', x, y: o.y, w: o.w, h: o.h, n: st, d: o.d }, 800); this.later(9, () => this.near(id, x, o.y - 6, o.w / 2 + 60, e => { if (e.kind === 'o' || e.kind === 'b' || e.dead || e.ifr > 0 || e.immortal || e.x < o.x - 14 || e.x > o.x + o.w + 14 || e.y < o.y - o.d - 10 || e.y > o.y + 42) return; this.hurt(e, e.maxHp * (.06 + st * .02) * (e.boss ? .3 : e.kind === 'c' ? 3 : 1), null, {}); e.stagger = Math.max(e.stagger || 0, 20); }));
  },
  /** A building coming down next door is enough. */
  shake(id, o, now) { for (const k in this.wrecks[id]) { const q = this.wrecks[id][k], b = this.zones[id].objs[k]; if (q.s === 4 && b !== o && Math.hypot(b.x + b.w / 2 - o.x - o.w / 2, b.y - o.y) < 150 + (b.w + o.w) / 2) this.fellAgain(id, k, q, b, now); } },
};
