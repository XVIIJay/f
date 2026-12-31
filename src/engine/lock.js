// Keeping your eyes on somebody. A player can fix on one opponent; their blows, techniques, shots, dashes and anything they have
// summoned then follow that one. Without a lock, a blow still leans a little toward whoever it was plainly meant for.
// The server decides what a lock is worth: it has to be somebody who can be fought, seen, and is not too far away.
import { clamp, dist, angDiff } from './util.js'; import { TICK } from './rules.js'; import { has } from './combat.js';
const AIM = (a, b) => Math.atan2(b.y - a.y, b.x - a.x);
/** Reach in pixels; how fast a wind-up may turn, in radians a tick; how hard shots bend, in radians a second. Other players get half the attention. */
export const LOCK = { far: 720, turn: .5, turnP: .2, soft: .085, cone: .62, home: 2.6, homeP: 1.1, dash: .16, dashP: .07, reach: 46, lead: .6 };
export const locking = {
  /** Who this player has fixed on, if it still counts. */
  lockOf(p) { if (p.kind !== 'p' || !p.lk) return null; const t = this.ents.get(p.lk); return t && t !== p && !t.dead && !t.gone && t.zone === p.zone && !has(t, 'veil') && dist(p, t) < LOCK.far && this.canHurt(p, t) ? t : null; },
  /** Who a blow was plainly meant for: right there, and more or less where they are pointing. */
  meantFor(p, a) { if (p.kind !== 'p' || !p.sf) return null; const t = this.ents.get(p.sf); return t && t !== p && !t.dead && !t.gone && t.zone === p.zone && !has(t, 'veil') && dist(p, t) < 190 && Math.abs(angDiff(a, AIM(p, t))) < LOCK.cone && this.canHurt(p, t) ? t : null; },
  /** Where to point so that something thrown at this speed arrives with them. */
  lead(p, t, spd) { const s = Math.min(LOCK.lead, dist(p, t) / Math.max(60, spd)) * TICK * (t.kind === 'p' ? .55 : .95); return { x: t.x + clamp(t.pvx || 0, -26, 26) * s, y: t.y + clamp(t.pvy || 0, -26, 26) * s }; },
  /** Turn a wind-up toward them, up to the moment it lands. */
  track(e, a) {
    const S = a.kind === 'S'; if (e.kind !== 'p' || !S && a.kind !== 'L' && a.kind !== 'H' || (S ? a.hold ? a.fired : a.t >= a.w : a.t >= a.w)) return; const t = this.lockOf(e), q = t || !S && this.meantFor(e, a.ang); if (!q) return;
    const spd = t && (S ? a.sk.do.find(d => d.k === 'proj')?.spd : a.m.shot > 1 ? a.m.shot : 0), g = spd ? this.lead(e, t, spd) : q, cap = t ? t.kind === 'p' ? LOCK.turnP : LOCK.turn : LOCK.soft; a.ang += clamp(angDiff(a.ang, AIM(e, g)), -cap, cap); e.face = a.ang; this.setDir(e, a.ang); if (S && t) { a.tx = g.x; a.ty = g.y; }
  },
  /** A step that would fall just short is a longer step; one that would run past them stops. */
  closeIn(e, a, reach) { const t = this.lockOf(e); if (!t || a.m.shot || a.m.back || !(a.m.step >= 0 || a.m.step === undefined)) return; const d = dist(e, t), gap = d - reach * .8; if (a.t > a.w - 4 && a.t <= a.w && gap > 0 && gap < LOCK.reach) { const v = Math.min(gap, t.kind === 'p' ? 5 : 9); this.zones[e.zone].move(e, Math.cos(a.ang) * v, Math.sin(a.ang) * v); } return d < 15; },
  /** Bend something already on its way: a shot or a dash. `k` is the most it may turn this tick. */
  bend(own, o, a, k, kP) { const t = this.lockOf(own); if (!t || o.hits?.has(t.id)) return a; const d = angDiff(a, AIM(o, t)); if (Math.abs(d) > 1.5) return a; const m = t.kind === 'p' ? kP : k; return a + clamp(d, -m, m); },
};
