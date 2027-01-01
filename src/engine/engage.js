// Being in a fight, and what it costs to leave one. It begins with the first real blow either way, it is with somebody in particular, and it ends when
// they are down, far behind, or nobody has touched anybody for a while. Until then you can move as you like; you just cannot simply be gone.
import { clamp, dist } from './util.js'; import { TICK, runK } from './rules.js';
/** How long after the last exchange it holds on (players, anybody else), how long while they are still coming, how far is away, and who is beneath notice. */
export const ENGAGE = { pvp: 10 * TICK, pve: 6 * TICK, chased: 12 * TICK, near: 240, away: 620, lost: 4 * TICK, beneath: 10, novice: 5, close: 3 * TICK };
/** What is left of a sprint going at somebody and going away from them; how much more the run costs; what every dash in a row adds. */
export const STRAIN = { run: .6, flee: .28, drain: 10, fleeDrain: 12.5, regen: .92, gap: 60, more: .24, most: 1.9, step: .7, blink: .5 };
export const engage = {
  /** A blow has landed. Both of them are in it now, whoever started. */
  clash(e, src) {
    const a = src.owner ? this.ents.get(src.owner) || src : src, b = e.owner ? this.ents.get(e.owner) || e : e; if (a === b || a.party && a.party === b.party) return; const ok = q => q.kind === 'p' || q.kind === 'm' || q.kind === 'n'; if (!ok(a) || !ok(b)) return; for (const [p, o] of [[a, b], [b, a]]) { if (p.kind !== 'p' || p.dead || p.down || p.wiped) continue; (p.eng ||= { foes: new Map(), hard: 0 }).foes.set(o.id, this.tick); p.eng.t = this.tick; if (!p.eng.hard) p.eng.hard = this.matters(p, o) ? 1 : 0; if (p.flyOn) this.touchDown(p, 1); } if (e === b && b.kind === 'p' && b.eng) b.struckT = this.tick;
  },
  /** Something far beneath them does not hold anybody, and somebody on their first day may run from whatever they like. */
  matters(p, o) { return o.kind === 'p' || p.lvl > ENGAGE.novice && (!!o.boss || o.lvl >= p.lvl - ENGAGE.beneath); },
  entangled(a, b) { return !!a.eng?.foes.has(b.id); },
  disengage(p) { if (!p?.eng) return; for (const id of p.eng.foes.keys()) { const o = this.ents.get(id); if (o?.eng) { o.eng.foes.delete(p.id); } } p.eng = null; p.fleeing = false; p.rushN = 0; },
  tickEngage(p) {
    const E = p.eng, T = this.tick; if (p.flyOn && T % 30 === 0 && !Object.values(p.skillMap || {}).some(s => p.ch.nodes['tech.' + s.id] && s.do?.some(d => d.k === 'toggle' && d.st === 'fly'))) this.touchDown(p); if (!E) return; if (p.dead || p.down || p.wiped) return this.disengage(p);
    if (T % 10 === 0) { let hard = 0, last = 0; for (const [id, t] of E.foes) { const o = this.ents.get(id), d = o && o.zone === p.zone ? dist(o, p) : 1e9, q = T - t, hold = o?.kind === 'p' ? ENGAGE.pvp : o?.tgt === p.id && d < ENGAGE.near ? ENGAGE.chased : ENGAGE.pve; if (!o || o.dead || o.gone || o.down || o.wiped || q > hold || d > ENGAGE.away && q > ENGAGE.lost) { E.foes.delete(id); continue; } if (this.matters(p, o)) hard = 1; const left = (1 - q / hold); if (left > last) last = left; } E.hard = hard; E.left = last; if (!E.foes.size) { p.eng = null; p.fleeing = false; return; } }
    p.fleeing = !!(E.hard && (p.mx || p.my) && this.leaving(p, Math.atan2(p.my, p.mx)));
  },
  /** Would going that way take them away from whoever is nearest? */
  leaving(p, ang) { if (!p.eng?.hard) return false; let b = null, bd = 1e9; for (const id of p.eng.foes.keys()) { const o = this.ents.get(id); if (!o || o.zone !== p.zone || o.dead) continue; const d = dist(o, p); if (d < bd) { bd = d; b = o; } } return !!b && (Math.cos(ang) * (p.x - b.x) + Math.sin(ang) * (p.y - b.y)) / Math.max(1, bd) > .25; },
  /** How much faster than a walk they are going. */
  sprint(p) { const k = runK(p.speed || 80); return p.eng?.hard ? 1 + (k - 1) * (p.fleeing ? STRAIN.flee : STRAIN.run) : k; },
  /** One dash is a dash. The fourth in a row is somebody trying to leave. */
  rushed(p) { return p.eng?.hard && this.tick - (p.rushT ?? -1e9) < STRAIN.gap ? p.rushN || 0 : 0; },
  effort(p) { return Math.min(STRAIN.most, 1 + Math.max(0, this.rushed(p) - 1) * STRAIN.more + (this.rushed(p) ? .1 : 0)); },
  spent(p) { if (p.kind !== 'p') return; p.rushN = this.rushed(p) + 1; p.rushT = this.tick; },
  tired(p) { return clamp(1.1 - this.rushed(p) * .1, .62, 1); },
  /** Somebody is right on top of them: not the moment for a door handle. Whoever has hold of somebody takes them along. */
  pinnedIn(p) { return !!(p.eng?.hard && !p.hold && !p.heldBy && !p.thrown && this.tick - (p.struckT ?? -1e9) < ENGAGE.close); },
  /** Feet on the ground again. Always possible, whatever else is wrong with them. */
  touchDown(p, forced) { if (!p.flyOn) return false; p.flyOn = 0; if (!p.flyBy) { p.fly = 0; if (p.zone) this.land(p); } this.fx(p, { e: 'buff', id: p.id, c: p.techDef?.c || '#8ac4ff' }); if (forced) this.toast(p, 'No flying in a fight.', ''); return true; },
  flip(p, s) { const d = s.do?.find(q => q.k === 'toggle'); if (!d) return false; if (d.st === 'fly') { if (p.flyOn) return this.touchDown(p); if (p.eng && p.ch.nodes['tech.' + s.id]) { this.deny(p, 'Not in the middle of a fight'); return true; } return false; } if (p.untouch) { p.untouch = false; this.fx(p, { e: 'buff', id: p.id, c: d.c || p.techDef?.c || '#8ac4ff' }); return true; } return false; },
};
