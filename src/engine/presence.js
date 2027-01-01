// What it does to people when somebody like that walks in. Presence in a fight is in pressure.js; this is the moment before one: turning
// round and finding them there. And then there is the one everybody means, whom most things would rather not meet at all.
import { clamp, dist } from './util.js'; import { TICK } from './rules.js'; import { has } from './combat.js';
/** How close counts, how long away counts as coming back, and how long before the same two can go through it again. */
export const LOOM = { r: 150, away: 12 * TICK, again: 75 * TICK, gap: 1.4, kneel: 2 }, FEAR = { r: 190, gap: .7, sec: 4 };
export const presence = {
  crowned(p) { return p?.kind === 'p' && this.titles?.strongest?.now?.id === (p.hostCh || p.ch)?.id; },
  /** Did they only just get here, and not on foot? */
  sudden(p) { return this.tick - (p.cameT ?? -1e9) < 14; },
  /** Every few ticks, for whoever could frighten somebody by being there. */
  tickPresence(p) {
    const T = this.tick; if (p.warp !== p.warp0 || p.dash || p.fly !== p.fly0) { p.warp0 = p.warp; p.fly0 = p.fly; p.cameT = T; } if (p.dead || p.down || p.wiped || p.blackout || p.finBy || p.heldBy || p.box || has(p, 'veil') || p.linger) return; const king = this.crowned(p), quick = this.sudden(p); let left = 6;
    this.near(p.zone, p.x, p.y, LOOM.r, o => {
      if (o === p || o.kind === 'o' || o.kind === 'b' || o.dead || o.down || o.owner || o.wiped || o.gone || o.duel) return; const S = o.met ||= new Map(), last = S.get(p.id) ?? -1e9; S.set(p.id, T); if (S.size > 12) for (const [k, t] of S) if (T - t > LOOM.again) S.delete(k); if (T - last < LOOM.away || left <= 0) return;
      const A = o.loomed ||= {}; if (A[p.id] > T || o.finBy || o.fin || o.heldBy || o.hold || o.box || o.ally === p.id || o.kind === 'p' && o.party && o.party === p.party || o.mob?.kit || o.overwhelm || o.ritual) return; const g = this.loomOn(p, o, king, quick); if (g < LOOM.gap) return; /* behind a wall is not in the room yet */ if (!this.zones[p.zone].los(p, o)) return void S.delete(p.id); left--; A[p.id] = T + LOOM.again; this.unnerve(o, p, g, king, quick);
    });
  },
  /** How far above them somebody is standing, as it feels from below. */
  loomOn(p, o, king, quick) { if (o.kind === 'c') return this.unseen(p) && !this.senses(o) ? 0 : king || quick || p.path === 'spirit' ? Math.max(0, (p.tier || 1) - 1) + (king ? 1 : 0) : 0; return this.gapTo(p, o) + (king ? .9 : 0) + (quick ? .4 : 0) - (o.boss ? 1.6 : 0); },
  /** Sweat first. Then, for some of them, the floor. */
  unnerve(o, p, g, king, quick) {
    const safe = !!this.zones[o.zone].regionAt(o.x, o.y)?.safe, fight = o.combatT > this.tick - 90, sec = clamp(2.5 + g * .6, 3, 6); this.fx(o, { e: 'nerves', id: o.id, x: o.x, y: o.y, t: Math.round(sec * TICK) }, 500); if (o.kind !== 'n') this.addStatus(o, 'nervous', sec); if (o.kind !== 'p' || !o.act) { const a = Math.atan2(p.y - o.y, p.x - o.x); if (!o.moving || quick) { o.face = a; this.setDir(o, a); } }
    const k = clamp((g - LOOM.kneel) * .15 + (king ? .12 : 0), 0, .6) * (quick ? 1.5 : king ? .8 : .45) * (fight ? .4 : 1) * (o.kind === 'p' ? .7 : 1); if (o.kind === 'n' || o.boss || o.kind === 'p' && (safe || !this.canHurt(p, o)) || Math.random() >= k) return false;
    o.lockIm = 0; this.stopChannel?.(o); this.addStatus(o, 'awe', o.kind === 'p' ? clamp(.5 + g * .14, .6, 1.2) : clamp(1 + g * .3, 1.4, 3), p); if (!has(o, 'awe')) return false; o.bow = 1; o.vx = o.vy = 0; const a = Math.atan2(p.y - o.y, p.x - o.x); o.face = a; this.setDir(o, a); if (o.kind === 'p') { this.toast(o, 'They were not there a moment ago. Your knee is on the ground.', 'bad'); o.pr = Math.max(o.pr || 0, .7); } this.count(p, 'knelt'); return true;
  },
  // ---- the one everybody means
  /** Is there somebody near whom this one would rather not meet? Spirits, low grades and hired hands; never anything that can stand up to them, or was sent for them. */
  dreads(e) {
    if (e.kind !== 'm' || e.boss || e.hunter || e.owner || e.ally || e.quest || e.exam || e.askQ || e.ritual || e.wild || e.overwhelm || e.mob?.kit || e.keeps) return null; if (!this.titles?.strongest?.now) return null; const id = this.titles.strongest.now.id; let t = null; for (const p of this.players.values()) if ((p.hostCh || p.ch).id === id) { t = p; break; } if (!t || t.dead || t.down || t.wiped || t.zone !== e.zone || has(t, 'veil') || dist(t, e) > FEAR.r || (t.tier || 1) - (e.tier || 1) < FEAR.gap) return null; return t;
  },
  /** What they do about it: most run, some cannot. True while it has hold of them. */
  cower(e) {
    const T = this.tick; if (!(e.scared?.until > T)) { if ((T + e.id) % 8) return false; const p = this.dreads(e); if (!p) { e.scared = null; return false; } const first = !e.scared; e.scared = { by: p.id, until: T + FEAR.sec * TICK, stay: first ? e.id % 10 < 3 : e.scared?.stay }; if (first) this.fx(e, { e: 'nerves', id: e.id, x: e.x, y: e.y, t: FEAR.sec * TICK }, 420); }
    const p = this.ents.get(e.scared.by); if (!p || p.zone !== e.zone || p.dead) { e.scared = null; return false; } e.tgt = 0; e.guard = false; const d = dist(e, p), a = Math.atan2(e.y - p.y, e.x - p.x); if (d > FEAR.r * 1.5) { e.scared = null; return false; } if (e.act) { e.mx = e.my = 0; return true; } if (e.scared.stay && d > 34 && !(e.hurtT > 0) || e.bump > 5) { e.mx = e.my = 0; this.setDir(e, a + Math.PI); e.pose = null; e.cowT = T + 10; if (e.bump > 5) { e.bump = 0; e.scared.stay = false; } return true; } if (e.hurtT > 0) e.scared.stay = false; this.go(e, a + Math.sin(e.id) * .5, 1.3); return true;
  },
};
