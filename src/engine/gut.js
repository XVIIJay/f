// What a blow to the stomach leaves behind. The pain comes first: bent over, both arms round it, everything swimming. Then the
// blood, a mouthful at a time, and if it was bad enough all of it at once. Every bit that comes up is health that is gone.
// It passes by itself. Healing, a bandage's worth of rest or a doctor makes it pass sooner; swinging and sprinting do not.
import { clamp } from './util.js'; import { TICK } from './rules.js';
const RETCH = 38, HOLDS = 18, green = e => e.kind === 'p' && e.lvl < 8;
export const gut = {
  /** `n` is how badly it went in: 20 is a wince, 60 will come back up, 100 is as bad as it gets. */
  rupture(e, n, src) {
    if (!(n >= 12) || e.dead || e.down || e.spar || e.immortal || e.overwhelm || e.untouch || e.kind === 'o' || e.kind === 'c' || e.mob?.beast || e.app?.fauna) return false; if (e.boss) n *= .5; if (green(e)) n = Math.min(n, 30);
    const B = e.belly, was = B?.p || 0; if (B) { B.p = Math.min(100, Math.max(B.p, n) + Math.min(B.p, n) * .3); B.next = Math.min(B.next, 30); } else e.belly = { p: Math.min(100, n), next: 26 + Math.round(Math.random() * 18), k: 0, up: 0 }; if (src) e.belly.by = src.id; if (e.kind === 'p' && was < 45 && e.belly.p >= 45) this.toast(e, 'Something has burst in there. Get out, or get it seen to.', 'bad'); this.count(src || e, 'ruptures'); return true;
  },
  /** Is there room to be sick right now, or is somebody already doing something worse to them? */
  sickly: e => !(e.finBy || e.fin || e.cmbBy || e.heldBy || e.hold || e.fold || e.thrown || e.pinned || e.blackout || e.drive || e.jack || e.swim || e.dodge || e.ifr > 0 || e.st.ko || e.st.stun || e.st.frozen),
  retching(e) { return e.retchT > this.tick; },
  /** Blood lost through the mouth. New players are left standing. */
  bringUp(e, k, n) { const by = this.ents.get(e.belly?.by), low = green(e) ? e.maxHp * .15 : 0; let d = e.maxHp * k * (e.boss ? .2 : 1); if (low) d = Math.min(d, Math.max(0, e.hp - low)); if (e.blood !== undefined) e.blood = Math.max(0, e.blood - n * 1.4); if (d > 0) this.hurt(e, d, by, { dot: 'belly' }); },
  tickBelly(e) {
    const B = e.belly; if (!B) return; if (e.dead || e.down || e.wiped || e.duel && e.spar) { e.belly = null; delete e.st.belly; e.retchT = 0; return; }
    const T = this.tick, strain = e.act?.kind === 'H' || e.kind === 'p' && e.run && e.moving; B.p -= (e.channel ? 3.4 : strain ? 1.3 : 2.1) / TICK; if (e.st.mend || e.st.regen) B.p -= 6 / TICK; if (B.p <= 0) { e.belly = null; delete e.st.belly; e.retchT = 0; return; } e.st.belly = Math.max(2, Math.round(B.p / 2.1 * TICK));
    if (e.retchT > T) { e.mx = e.my = 0; e.guard = false; const at = e.retchT - T; if (at === RETCH - 12) { this.fx(e, { e: 'retch', id: e.id, x: e.x, y: e.y - 14, a: e.face || 0, n: B.p > 70 ? 3 : 2 }, 600); this.bringUp(e, .045 + B.p * .0005, 5); if (e.belly) { B.up++; B.p -= 14; } } return; }
    B.next -= strain ? 1.6 : 1; if (B.next > 0) return; if (!this.sickly(e)) { B.next = 8; return; } B.next = Math.round(TICK * (2.2 + Math.random() * 1.6) * (1.5 - B.p / 200)); if (B.p < 12) return; B.k++;
    /* a mouthful, and each one costs a little more than the last. Bad enough, and it stops being a mouthful */
    if (B.p >= 45 && B.k > 1 && Math.random() < .22 + B.p * .004 + B.k * .03 - B.up * .16) { e.retchT = T + RETCH; e.act = e.channel ? e.act : null; if (e.channel) this.stopChannel(e); e.guard = false; e.dash = null; e.vx = e.vy = 0; e.stagger = Math.max(e.stagger || 0, e.boss ? RETCH >> 1 : RETCH); if (e.boss) e.retchT = T + (RETCH >> 1) + 10; return; }
    this.fx(e, { e: 'cough', id: e.id, x: e.x, y: e.y - 22, a: e.face || 0, n: B.p > 45 ? 2 : 1, g: 1 }); this.bringUp(e, .008 + Math.min(.016, B.k * .002) + B.p * .00006, 1);
  },
  /** Medicine, reversal and doctors all reach it through the same door. */
  easeBelly(e, n) { if (e.belly) { e.belly.p -= n; if (e.belly.p <= 0) { e.belly = null; delete e.st.belly; } } },
  /** The arms go round it whenever they are not needed for something else. */
  clutching(e) { return e.belly?.p > HOLDS; },
};
/** How bad a blow with this much strength behind it is for a stomach. */
export const ruptureOf = (r, bf, full) => clamp((r - 1.05) * 38 + (bf ? 32 : 0) + (full ? 10 : 0), 0, 100);
