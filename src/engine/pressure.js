// Presence. When somebody far above you stops holding back, your body knows before you do.
import { clamp, dist } from './util.js';
import { TICK } from './rules.js';
import { has } from './combat.js';
const R = 270;
export const pressure = {
  /** Are they letting it out? Bosses in a fight, a passenger wearing a body, an open domain, or a deliberate flare. */
  radiates(e) { return !e.dead && !e.down && !e.blackout && !!(e.hostCh || e.flareT > this.tick || e.boss && e.combatT > this.tick - 200 || this.domains.some(d => d.own === e.id)); },
  will(e) { return (e.kind === 'p' ? Math.min(1.2, (e.ch.attr?.control || 0) * .018) : 0) + (has(e, 'zone') ? 1.4 : 0) + (has(e, 'armor') ? 1 : 0) + (e.wild ? 9 : 0); },
  gapTo(src, o) { return (src.tier || 1) + (src.hostCh ? .6 : 0) - (o.tier || 1) - this.will(o); },
  /** The moment it hits: freeze, and if the difference is great enough, kneel. */
  dread(src, r = R, k = 1) {
    this.fx(src, { e: 'dread', x: src.x, y: src.y, r, id: src.id, c: src.hostCh ? '#c8102e' : src.techDef?.c || '#6a3a9a' }, 800); this.near(src.zone, src.x, src.y, r, o => { if (o === src || o.kind === 'o' || o.dead || o.down || o.finBy || o.fin || o.heldBy || o.owner === src.id || this.isAlly(src, o) && o.kind !== 'c') return; const A = o.awed ||= {}; if (A[src.id] > this.tick) return; const g = o.kind === 'c' ? 6 : this.gapTo(src, o) * k; if (g < 1.1 || o.boss && g < 3) return; A[src.id] = this.tick + 40 * TICK; this.overawe(o, src, g); });
  },
  overawe(o, src, g) { const sec = clamp(.5 + g * .42, .7, 3.4) * (o.boss ? .4 : src.kind === 'm' && o.kind === 'p' ? .55 : 1), bow = g >= 5 || g >= 2.6 && Math.random() < (g - 2) * .3; o.lockIm = 0; this.stopChannel?.(o); this.addStatus(o, 'awe', sec, src); if (!has(o, 'awe')) return; o.bow = bow ? 1 : 0; o.vx = o.vy = 0; const a = Math.atan2(src.y - o.y, src.x - o.x); o.face = a; this.setDir(o, a); if (o.kind === 'p') { this.toast(o, bow ? 'Your knees hit the ground before you decide anything.' : 'Your body will not move.', 'bad'); o.pr = 1; } },
  /** Hitting any action fights it off a little sooner. */
  steel(p) { if (!has(p, 'awe') || p.steelT > this.tick) return; p.steelT = this.tick + 4; p.st.awe = Math.max(0, p.st.awe - 3 - Math.round((p.ch.attr.control || 0) * .06)); },
  tickPressure(p) { // ten times a second or so, per player
    let best = 0, b = null; this.near(p.zone, p.x, p.y, R, o => { if (o === p || o.kind === 'o' || o.kind === 'c' || this.isAlly(o, p) || !this.radiates(o)) return; const g = this.gapTo(o, p) * (1 - dist(o, p) / R * .6); if (g > best) { best = g; b = o; } if (this.gapTo(o, p) >= 1.6 && dist(o, p) < 190 && !((p.awed ||= {})[o.id] > this.tick)) { p.awed[o.id] = this.tick + 45 * TICK; if (this.canHurt(o, p) || this.canHurt(p, o)) this.overawe(p, o, this.gapTo(o, p)); } });
    const want = b ? clamp(best / 4.5, 0, 1) : 0; p.pr = Math.round((p.pr || 0) * 70 + want * 30) / 100; if (p.pr < .03) p.pr = 0; p.prBy = b?.id || 0; if (p.pr > .3) this.addStatus(p, 'pressed', .6);
  },
};
