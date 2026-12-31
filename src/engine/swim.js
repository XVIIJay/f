// Water people can get into. Keep walking at a bank and you wade in; run at it and you dive. In the water both arms and both legs
// are busy, so nothing that needs a hand happens there. Rivers are crossed, not fought in.
import { clamp, roomy } from './util.js'; import { B, TS } from './world.js'; import { limbsOf } from './limbs.js';
/** How deep somebody floats, and how deep they go when they duck under. */
export const DEEP = 15, UNDER = 40, WADE = { wadein: 22, divein: 20, climbo: 22 };
const BUSY = p => p.act || p.dodge || p.dash || p.channel || p.guard || p.stagger > 0 || p.hold || p.heldBy || p.cmbBy || p.finBy || p.fin || p.fly || p.thrown || p.carry || p.drive || p.jack || p.pull || p.blackout || p.fold || p.retchT > 0 && p.wade || p.st.stun || p.st.frozen || p.st.awe || p.st.ko;
/** Where the surface is on somebody who is part way in or out, t from 0 to 1. Above zero is off the ground. */
export function depth(anim, t) { if (anim === 'divein') return t < .45 ? 11 * Math.sin(t / .45 * Math.PI) : -DEEP - 24 * Math.sin((t - .45) / .55 * Math.PI) * (1 - t) * 1.6; if (anim === 'wadein') return -DEEP * clamp((t - .25) / .6, 0, 1) ** 1.3; return -DEEP * (1 - clamp((t - .08) / .42, 0, 1)); }
/** How fast: worse with an arm or a leg out, worse still with nothing left. */
export const strokeK = p => .56 * (1 - .14 * ['armL', 'armR', 'legL', 'legR'].filter(k => p.lost?.[k] === 1 || p.body?.[k] <= 22).length) * (p.stm < 2 ? .7 : 1);
export const swim = {
  wetAt(z, x, y) { return z.id === 'world' && z.b(x / TS | 0, y / TS | 0) === B.WATER; },
  /** Everything about being at, in, or on the way out of the water. Runs before anything else somebody does. */
  shore(p) {
    const z = this.zones[p.zone], T = this.tick; if (p.wade && (p.thrown || p.heldBy || p.finBy || p.cmbBy || p.down || p.dead || p.zone !== p.wade.z)) { p.wade = null; p.z = 0; }
    if (p.wade) { const W = p.wade, u = Math.min(1, ++W.t / W.n), k = W.k === 'climbo' ? clamp((u - .42) / .45, 0, 1) : clamp((u - .12) / .5, 0, 1), s = k * k * (3 - 2 * k); p.x = W.x0 + (W.x1 - W.x0) * s; p.y = W.y0 + (W.y1 - W.y0) * s; p.z = depth(W.k, u); p.vx = p.vy = 0; p.stagger = 0; if (W.t === W.hit) this.fx(p, { e: 'splash', id: p.id, x: W.k === 'climbo' ? W.x0 : W.x1, y: W.k === 'climbo' ? W.y0 : W.y1, n: W.k === 'divein' ? 3 : W.k === 'wadein' ? 2 : 1 }); if (u >= 1) { p.wade = null; p.x = W.x1; p.y = W.y1; p.sw = W.k === 'climbo' ? 0 : 1; p.z = p.sw ? -DEEP : 0; if (p.act?.wade) p.act = null; if (!p.sw) this.addStatus(p, 'soaked', 7); else this.count(p, 'swims'); } return; }
    const wet = !p.fly && !p.thrown && !p.drive && this.wetAt(z, p.x, p.y); if (!wet) { if (p.sw) { p.sw = 0; if (p.z < 0) p.z = 0; } } else if (!p.sw && !p.heldBy && !p.finBy && !p.cmbBy) { p.sw = 1; p.z = -DEEP; }
    if (p.sw && (p.down || p.dead || p.st.ko || p.blackout)) { /* the current puts them on the bank */ p.sw = 0; p.z = 0; const q = z.freeNear(p.x / TS | 0, p.y / TS | 0, 70); p.x = q.x; p.y = q.y; p.warp = (p.warp || 0) + 1; return; }
    const I = p.in, l = Math.hypot(I.mx, I.my); if (p.sw) { p.guard = false; p.amp = p.amp && !!p.maxCe; delete p.st.burn; if (T % 30 === 0) this.addStatus(p, 'soaked', 5); const to = p.dodge ? -UNDER : p.moving ? -DEEP + 4 : -DEEP; p.z = (p.z || 0) + (to - (p.z || 0)) * .4; if (p.channel) this.stopChannel(p); if (p.dodge && p.dodge.t === 1) this.fx(p, { e: 'splash', id: p.id, x: p.x, y: p.y, n: 1 }); }
    if (!(l > .3) || BUSY(p) || p.down || p.dead || z.id !== 'world') { p.bank = 0; return; } const X = I.mx / l, Y = I.my / l, b = z.b((p.x + X * 12) / TS | 0, (p.y + Y * 11) / TS | 0);
    if (p.sw ? b !== 0 : b !== B.WATER) { p.bank = 0; return; } if (++p.bank < (p.sw ? 3 : p.run ? 3 : 7)) return; p.bank = 0;
    for (let d = p.sw ? 12 : p.run ? 26 : 16; d <= 44; d += 2) { const x = p.x + X * d, y = p.y + Y * d; if (p.sw ? !roomy(z, x, y) : [[-5, -3], [5, -3], [-5, 3], [5, 3], [0, 0]].some(([i, j]) => !this.wetAt(z, x + i, y + j))) continue; return this.wade(p, p.sw ? 'climbo' : p.run ? 'divein' : 'wadein', x, y); }
  },
  wade(p, k, x, y) { const n = WADE[k], a = Math.atan2(y - p.y, x - p.x); p.wade = { k, t: 0, n, hit: Math.round(n * (k === 'climbo' ? .2 : k === 'divein' ? .47 : .45)), x0: p.x, y0: p.y, x1: x, y1: y, z: p.zone }; if (p.channel) this.stopChannel(p); p.guard = false; p.face = a; this.setDir(p, a); p.act = { kind: 'X', t: 0, w: 1, a: 1, end: n + 1, ang: a, anim: k, m: {}, wade: 1 }; return true; },
  /** What can still be done with all of you busy staying up. */
  afloat(p, m) {
    if (p.wade) return false; if (['dodge', 'use', 'reinf'].includes(m.a)) return true; if (m.a === 'skill') { const s = p.skillMap[p.ch.bar[m.i | 0]]; if (s && (!limbsOf(s) || s.do.some(d => d.k === 'lift' || d.k === 'toggle' && d.st === 'fly'))) return true; } if (m.a === 'L' || m.a === 'H') return false; this.deny(p, 'Not while you are swimming'); return false;
  },
};

