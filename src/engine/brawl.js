// What a fist does when it lands properly: folding people in half, breaking their footing, leaving them dazed or out cold.
import { clamp } from './util.js';
import { TICK } from './rules.js';
import { has } from './combat.js';
const AIM = (a, b) => Math.atan2(b.y - a.y, b.x - a.x);
export const brawl = {
  /** Footing. Every blow chips at it; when it goes, everything lands harder until they find it again. */
  unbalance(t, by, force, tech) {
    if (t.overwhelm || t.dead || t.down || t.fold || t.kind === 'c' || t.sgLock > this.tick || !by) return; const g = clamp(force * 7.5 * clamp(this.ratio(by, t, 'str'), .5, 2.4), 1.5, 48) * (tech ? .55 : 1) * (t.boss ? .34 : 1) * (t.kind === 'p' && by.kind !== 'p' ? .5 : 1) * (t.guard ? .6 : 1); t.sg = (t.sg || 0) + g; t.sgT = this.tick; if (t.sg < 100) return;
    t.sg = 0; t.sgLock = this.tick + 9 * TICK; t.guard = false; t.act = t.boss && t.act?.kind === 'S' ? t.act : null; const n = t.boss ? 30 : 42; t.stagger = Math.max(t.stagger || 0, n); t.exposeT = Math.max(t.exposeT || 0, this.tick + n + 6); this.fx(t, { e: 'reel', id: t.id, x: t.x, y: t.y }); this.count(by, 'staggered'); if (has(t, 'daze')) this.sleepNow(t, by); else if (Math.random() < .3) this.addStatus(t, 'daze', 3, by);
  },
  /** Lights out, briefly. Struggle to come round sooner. Nobody can be put under twice in a row. */
  sleepNow(t, by, sec) { if (t.dead || t.down || t.spar || t.koT > this.tick || t.finBy) return false; if (t.boss || t.overwhelm || t.kind === 'p' && t.lvl < 5) { this.addStatus(t, 'daze', 3.5, by); return false; } const r = by ? this.ratio(by, t, 'str') : 1, s = sec || clamp(1.3 * r, 1.4, t.kind === 'p' ? 2.6 : 4.5); t.koT = this.tick + 16 * TICK; t.act = t.dodge = t.dash = null; t.guard = false; if (t.hold) this.letGo(t); if (t.channel) this.stopChannel(t); t.st.ko = Math.round(s * TICK); t.st.stun = Math.max(t.st.stun || 0, t.st.ko); this.fx(t, { e: 'ko', id: t.id, x: t.x, y: t.y, t: t.st.ko }); if (by) this.count(by, 'kos'); return true; },
  wake(t, n) { if (!t.st.ko) return; t.st.ko -= n; t.st.stun = Math.min(t.st.stun || 0, Math.max(1, t.st.ko)); if (t.st.ko <= 1) { delete t.st.ko; delete t.st.stun; t.ifr = Math.max(t.ifr || 0, 12); t.stagger = 0; } },
  /** Bare hands, a heavy blow, and enough strength behind it. */
  tryGut(e, t, a) { if (a.kind !== 'H' || a.cat !== 'fist') return false; e.fistT = this.tick; if (t.guard || !this.foldable(t)) return false; const r = this.ratio(e, t, 'str'), full = (a.chg || 0) > 20; if (r < (full ? 1 : 1.12)) return false; if (Math.random() > clamp((r - 1) * .5 + .16 + (full ? .34 : 0), 0, .92) * (e.kind === 'p' ? 1 : .35)) return false; return this.gut(e, t, 0, full); },
  foldable(t) { return !(t.dead || t.down || t.fold || t.finBy || t.cmbBy || t.heldBy || t.overwhelm || t.kind === 'c' || t.kind === 'o' || t.untouch || t.mob?.beast); },
  gut(e, t, bf, full) {
    if (t.dead || t.down || t.finBy || t.cmbBy || t.overwhelm || t.kind === 'c') return false; const r = this.ratio(e, t, 'str') * (bf ? 1.45 : 1) * (full ? 1.2 : 1) * (t.boss ? .62 : 1), A = AIM(e, t), z = this.zones[e.zone], n = Math.round(clamp(8 + 6 * r, 10, bf ? 32 : 26)), L = t.spar ? 0 : Math.min(4, (r < 1.5 ? 0 : r < 2.1 ? 1 : r < 2.9 ? 2 : 3) + (bf ? 1 : 0)), x = e.x + Math.cos(A) * 15, y = e.y + Math.sin(A) * 11; if (!z.solid(x, y)) { t.x = x; t.y = y; }
    const F = t.fold = { t: n, n, a: A, r }; t.act = t.dodge = t.dash = t.thrown = null; t.guard = false; if (t.channel) this.stopChannel(t); t.vx = t.vy = 0; t.stagger = n + 6; t.face = A + Math.PI; this.setDir(t, t.face); e.act = { kind: 'X', t: 0, w: 1, a: 1, end: n + 9, ang: A, anim: 'gut', m: {} }; e.vx = e.vy = 0; e.face = A; this.setDir(e, A);
    this.fx(t, { e: 'gut', id: t.id, by: e.id, x: t.x, y: t.y, a: A, n: L, bf: bf ? 1 : 0, r: Math.round(r * 10) / 10 }, 700); if (t.stm !== undefined) { t.stm = Math.max(0, t.stm - 22 - 12 * r); t.stWait = 50; } if (L) { this.hurt(t, Math.min(t.hp * .5, t.maxHp * .01 * L * (t.boss ? .3 : 1)), e, { dot: 'gut' }); if (t.body) this.wear(t, 'torso', 5 + 5 * L); this.addStatus(t, 'bleed', 1 + L, e); } this.unbalance(t, e, 1.5 + r, 0); this.count(e, 'guts');
    this.later(n, () => { if (t.fold !== F) return; t.fold = null; if (t.dead || t.down || t.zone !== e.zone) return; if (L) this.fx(t, { e: 'cough', id: t.id, x: t.x, y: t.y - 14, a: A + Math.PI, n: L }); this.launch(e, t, A, clamp(165 * r ** 1.3, 120, 1300), 1 + .12 * L); if (bf) { this.addStatus(t, 'daze', clamp(2.5 + 1.5 * r, 4, 8), e); if (r > 1.9 && Math.random() < .5) this.later(14, () => this.sleepNow(t, e)); } }); return true;
  },
  tickBrawl(e) { if (e.fold) { e.vx = e.vy = 0; e.mx = e.my = 0; e.stagger = Math.max(e.stagger || 0, 2); if (--e.fold.t < -10) e.fold = null; } if (e.sg && e.sgT < this.tick - 45) e.sg = Math.max(0, e.sg - 14 / TICK); },
};
