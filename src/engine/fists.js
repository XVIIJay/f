// Energy worn on the fists. The hand lands first and the energy is late: two blows out of one, and the second comes from inside. While it is on,
// some moves are thrown differently, a fist can be dragged along the ground on the way in, and a flash strike that catches has room to be something
// more than a flash. How much more depends on how strong the person is.
import { clamp, dist, angDiff } from './util.js'; import { TICK } from './rules.js'; import { needOf } from './limbs.js'; import { has } from './combat.js';
const AIM = (a, b) => Math.atan2(b.y - a.y, b.x - a.x), m = (anim, w, a, r, dmg, range, arc, o) => ({ anim, w, a, r, dmg, range, arc, ...o });
/** Ticks between the two blows, what the second costs, what wearing it costs, how hard the second is, how long a fist can be dragged, and what that is worth. */
export const FIST = { lag: 6, cost: 1.1, drain: .025, light: .38, heavy: .5, drag: 46, full: 22, odds: .12 };
/** What changes while it is on: the blow that ends a string, and the three heavy ones. `late` is what the second impact does. */
export const DIV = {
  l4: m('straight', 5, 3, 11, 1.7, 33, 1.6, { step: 60, knock: 26, name: 'Late Arrival', late: { k: .9, knock: 300 } }), n: m('straight', 12, 3, 15, 2.5, 36, 1.5, { step: 90, knock: 20, gb: 1, drag: 1, name: 'Two From One', late: { k: .85, knock: 430, crater: 1 } }),
  f: m('lungep', 8, 4, 13, 2.1, 35, 1.3, { step: 230, knock: 16, name: 'Out the Other Side', late: { k: .8, knock: 260, through: 100 } }), b: m('gpound', 10, 3, 16, 1.2, 40, 6.3, { knock: 24, name: 'Under Their Feet', late: { k: 1, ground: 92 } }),
};
/** What a flash strike can become. min: how strong, t: ticks before it lands, k: how much harder, f: how much further, up: it lifts. */
export const FORMS_OF = {
  snap: { name: 'One Inch', min: 0, t: 9, k: 1, f: .9, end: 'straight' }, hook: { name: 'Turning Hook', min: 0, t: 12, k: 1.03, f: 1, end: 'hookr' }, low: { name: 'Beneath the Ribs', min: 0, t: 11, k: 1.03, f: .85, end: 'gut' }, cross: { name: 'The Second Hand', min: 1.6, t: 12, k: 1.05, f: 1, end: 'p2' }, back: { name: 'Without Looking', min: 1.6, t: 13, k: 1.05, f: 1.05, end: 'backf' },
  rise: { name: 'Black Ascent', min: 2.6, t: 15, k: 1.1, f: .6, up: 1, end: 'p4' }, twin: { name: 'Both Hands', min: 2.6, t: 13, k: 1.1, f: 1.15, end: 'twinf' }, pass: { name: 'Already Behind You', min: 3.2, t: 16, k: 1.12, f: 1.1, end: 'backf' }, drop: { name: 'Falling Star', min: 3.4, t: 22, k: 1.16, f: .7, down: 1, end: 'dropf' },
  drag: { name: 'Knuckles on Stone', min: 4.2, t: 36, k: 1.3, f: 1.35, up: .5, end: 'p4' }, storm: { name: 'From Every Side', min: 4.6, t: 25, k: 1.22, f: 1.2, end: 'straight' }, orbit: { name: 'Closing Circle', min: 6, t: 34, k: 1.34, f: 1.3, end: 'straight' }, meteor: { name: 'Nothing Above You', min: 6.2, t: 30, k: 1.36, f: .9, down: 1, end: 'dropf' },
};
/** What they do on the way. u runs from 0 to 1, S keeps whatever the first step found out. */
const GO = {
  snap(s, e, t, u, S) { s.standOff(e, t, S.a, 15); s.strikeA(e, 'inch', u); }, hook(s, e, t, u, S) { const a = S.a + u * 6.28; s.standOff(e, t, S.a, 21); s.turnTo(e, a); s.strikeA(e, 'hookr', .2); if (u >= 1) s.turnTo(e, S.a); }, low(s, e, t, u, S) { s.standOff(e, t, S.a, 24 - u * 8); s.strikeA(e, 'coil', u); },
  cross(s, e, t, u, S, i) { s.standOff(e, t, S.a, 20); s.strikeA(e, i < 6 ? 'p1' : 'straight', i < 6 ? u * 2 : .1); if (i === 4) s.fx(t, { e: 'late', id: e.id, tid: t.id, x: t.x, y: t.y - 16, a: S.a, d: 1, k: 0, bf: 1 }); }, back(s, e, t, u, S) { s.standOff(e, t, S.a, 21); s.turnTo(e, S.a + Math.PI * (1 - u) * (u < .9 ? 1 : 0)); s.strikeA(e, 'backf', .15); },
  rise(s, e, t, u, S) { s.standOff(e, t, S.a, 17); s.strikeA(e, 'coil', u); }, twin(s, e, t, u, S) { s.standOff(e, t, S.a, 22 - u * 4); s.strikeA(e, 'twinf', .15); }, pass(s, e, t, u, S) { const k = Math.min(1, u * 2), x = t.x - Math.cos(S.a) * 22 * (1 - k * 2), y = t.y - Math.sin(S.a) * 18 * (1 - k * 2) + Math.sin(k * 3.14) * 9; s.slideTo(e, x, y); s.turnTo(e, k < 1 ? S.a : S.a + Math.PI); s.strikeA(e, k < 1 ? 'dodge' : 'backf', k < 1 ? 0 : .2); },
  drop(s, e, t, u, S) { s.standOff(e, t, S.a, 20 - u * 8); e.zTo = u < .75 ? 52 : 0; if (u >= .75) e.z = 52 * (1 - (u - .75) * 4); s.strikeA(e, 'dropf', u < .75 ? .1 : .5); },
  drag(s, e, t, u, S, i) { /* away first, and then back, low, with the knuckles in the road */ if (i <= 9) { if (i === 1) S.L = s.room4(e, S.a + Math.PI, 132); const k = 1 - (1 - i / 9) ** 2; s.standOff(e, t, S.a, 20 + S.L * k); s.strikeA(e, 'dodge', 0); return; } const k = ((i - 9) / (S.n - 9)) ** 1.5, d = 20 + S.L * (1 - k), bend = Math.sin(k * 3.14) * Math.min(.3, S.L / 400) * S.side; s.slideTo(e, t.x - Math.cos(S.a + bend) * d, t.y - Math.sin(S.a + bend) * d * .85); s.turnTo(e, S.a + bend); s.strikeA(e, 'drag', 0); s.furrow(e, S.a + bend, 1, i); },
  storm(s, e, t, u, S, i) { if (i % 5 === 1 && i < 22) { const a = S.a + (i / 5 | 0) * 1.9; s.blinkTo(e, t.x - Math.cos(a) * 24, t.y - Math.sin(a) * 20); s.turnTo(e, a); s.fx(t, { e: 'late', id: e.id, tid: t.id, x: t.x, y: t.y - 16, a, d: 2, k: 0, bf: 1 }); } if (i === 22) { s.blinkTo(e, t.x - Math.cos(S.a) * 20, t.y - Math.sin(S.a) * 17); s.turnTo(e, S.a); } s.strikeA(e, i < 22 ? i % 10 < 5 ? 'p1' : 'p2' : 'straight', i < 22 ? i % 5 / 5 : .1); },
  orbit(s, e, t, u, S, i) { const k = Math.min(1, u * 1.25), r = 20 + Math.sin(Math.min(1, k * 1.1) * 3.14) * 44, a = S.a + S.side * 6.28 * k; s.slideTo(e, t.x - Math.cos(a) * r, t.y - Math.sin(a) * r * .8); if (k < 1) { s.turnTo(e, a + S.side * 1.57); s.strikeA(e, 'drag', 0); s.furrow(e, a + S.side * 1.57, 1, i); } else { s.turnTo(e, S.a); s.strikeA(e, 'straight', .1); } },
  meteor(s, e, t, u, S) { s.standOff(e, t, S.a, 18 - u * 8); const up = u < .2 ? u * 5 : u < .72 ? 1 : 1 - (u - .72) / .28; e.zTo = 150; e.z = 150 * (u < .2 ? up : u < .72 ? 1 : up ** .5); if (u >= .97) e.zTo = e.z = 0; s.strikeA(e, 'dropf', u < .72 ? .1 : .5); },
};
export const fists = {
  // ---- wearing it
  /** On, with at least one hand that can carry it and nothing else in the way. */
  fisted(e) { const W = this.inHand(e); return !!e.div && !e.down && (!W || W.cat === 'fist') && this.able(e, 'h'); },
  toggleFists(p) {
    if (p.div) { p.div = 0; this.fx(p, { e: 'ignite', id: p.id, on: 0 }); return; } if (!p.d.U.has('divergent')) return this.deny(p, this.howTo(p, 'phys.delayed')); const W = this.inHand(p); if (W && W.cat !== 'fist') return this.deny(p, 'Your hands are full. It only works on bare fists'); if (!this.able(p, 'h')) return this.deny(p, 'You have no fist left to put it in'); if (!p.maxCe || p.ce < 4) return this.deny(p, 'Not enough energy'); p.div = 1; this.fx(p, { e: 'ignite', id: p.id, on: 1 }); this.count(p, 'fistsOn');
  },
  tickFists(p) { if (!p.div) return; const W = this.inHand(p); if (!p.d?.U.has('divergent') || p.dead || p.down || W && W.cat !== 'fist' || !this.able(p, 'h') || p.ce < 1 || p.hostCh && p.driver !== 'host') { p.div = 0; this.fx(p, { e: 'ignite', id: p.id, on: 0 }); return; } p.ce = Math.max(0, p.ce - FIST.drain * (p.combatT > this.tick - 90 ? 1.6 : 1)); },
  /** The blow this moment calls for is a different one while it is on. */
  fistMove(e, kind, dirKey, n) { if (!this.fisted(e)) return null; const q = kind === 'L' ? n % 4 === 3 ? DIV.l4 : null : dirKey === 'f' ? DIV.f : dirKey === 'b' ? DIV.b : n === 0 || n >= 3 ? DIV.n : null; return q && this.able(e, needOf(q.anim)) ? q : null; },
  // ---- the second blow
  /** Called when a hand has landed. What follows is already on its way. */
  afterFist(att, def, h, A) {
    if (!h.melee || !h.phys || h.echo || h.flash || h.crash || !this.fisted(att)) return; const a = h.act; if (a?.anim && !needOf(a.anim).includes('h') || a?.m?.leg) return; if (att.maxCe) { if (att.ce < FIST.cost) return; att.ce -= FIST.cost * (h.heavy ? 1.8 : 1); }
    if (a?.kind === 'B') { /* too fast for any of it to arrive: it all comes at the end */ const O = a.owed ||= new Map(); O.set(def, (O.get(def) || 0) + 1); return; } const L = a?.m?.late || {}, chg = 1 + (a?.chg || 0) / 28 * .5; if (L.ground) return; this.arrive2(att, def, A, { dmg: (h.dmg || 1) * (L.k || (h.heavy ? FIST.heavy : FIST.light)), heavy: h.heavy, knock: (L.knock || (h.heavy ? 130 : 26)) * chg, L });
  },
  arrive2(att, def, A, o) {
    const big = o.L?.knock || o.heavy ? 1 : 0; this.fx(def, { e: 'late', id: att.id, tid: def.id, x: def.x, y: def.y - 16, a: A, d: FIST.lag, k: o.k2 ?? (o.L?.knock ? 2 : big) }, 700); this.later(FIST.lag, () => {
      if (def.dead || def.gone || def.zone !== att.zone || !this.canHurt(att, def)) return; const soft = def.guard ? .55 : 1; this.hit(att, def, { dmg: o.dmg * soft, phys: 1, type: 'blunt', echo: 1, unseen: 1, heavy: o.heavy, ang: A, ox: def.x - Math.cos(A) * 9, oy: def.y - Math.sin(A) * 9, region: o.heavy ? 'torso' : undefined, knock: 0 }); this.count(att, 'echoes'); const F = (o.knock || 0) * clamp(this.ratio(att, def, 'str'), .6, 1.9); if (def.dead) { def.vx += Math.cos(A) * F; def.vy += Math.sin(A) * F; return; }
      if (F > 240 && !def.boss && !def.overwhelm && !def.finBy && !def.cmbBy && !def.heldBy) this.launch(att, def, A, clamp(F, 200, 900), .5); else if (F) this.knock(def, A, Math.min(F, 320) * (def.boss ? .3 : 1)); if (o.L?.crater && F > 420) this.scarGround(def.zone, def.x, def.y, clamp(F / 48, 9, 18));
      if (o.L?.through) this.near(def.zone, def.x, def.y, o.L.through, q => { if (q !== def && q !== att && this.canHurt(att, q) && Math.abs(angDiff(A, AIM(def, q))) < .5) { this.hit(att, q, { dmg: o.dmg * .7, phys: 1, type: 'blunt', echo: 1, knock: 160, ox: def.x, oy: def.y }); } });
    });
  },
  /** Into the ground instead of into somebody. The ground is late as well. */
  groundLate(e, a) { const L = a.m.late, x = e.x + Math.cos(a.ang) * 12, y = e.y + Math.sin(a.ang) * 9; if (e.maxCe) { if (e.ce < 3) return; e.ce -= 3; } this.fx(e, { e: 'late', id: e.id, x, y, a: a.ang, d: FIST.lag + 2, k: 3 }, 700); this.later(FIST.lag + 2, () => { if (e.gone || e.dead) return; this.scarGround(e.zone, x, y, 15); this.smash(e.zone, x, y, 20 + (e.tier || 1) * 6, 20, a.ang); this.near(e.zone, x, y, L.ground, o => { if (o === e || o.fly || !this.canHurt(e, o)) return; const A = Math.atan2(o.y - y, o.x - x); this.hit(e, o, { dmg: a.m.dmg * L.k * (1 + (a.chg || 0) / 40), phys: 1, type: 'blunt', echo: 1, heavy: 1, ox: x, oy: y, knock: 150, launch: 1 }); }); }); },
  /** Everything a flurry still owes, at once. */
  payUp(e, a) { const O = a.owed; if (!O) return; a.owed = null; for (const [t, n] of O) if (!t.dead && !t.gone && n > 1) this.arrive2(e, t, AIM(e, t), { dmg: Math.min(4.4, n * .17), heavy: n > 8, knock: n > 12 ? 420 : 120, k2: n > 12 ? 2 : 1, L: n > 12 ? { knock: 1, crater: 1 } : {} }); },
  // ---- a fist along the ground
  /** Winding up on the move: low, fast, and with the knuckles in the road. True while it goes on. */
  dragOn(e, a) {
    const I = e.in; if (!a.m.drag || e.kind !== 'p' || !e.holdH || a.t !== a.w - 1 || (a.dr || 0) >= FIST.drag || !(I?.mx || I?.my) && !a.dr || e.stm < 2) return false; if (!(I?.mx || I?.my)) return false; a.t--; a.dr = (a.dr || 0) + 1; a.chg = Math.min(28, (a.chg || 0) + 1); e.stm = Math.max(0, e.stm - .55); e.stWait = 20; const w = Math.atan2(I.my, I.mx); a.ang += clamp(angDiff(a.ang, w), -.13, .13); e.face = a.ang; this.setDir(e, a.ang); a.anim = 'drag';
    const v = clamp((e.speed || 80) * 1.55 * this.stat(e, 'speed') * (a.dr < 6 ? .5 + a.dr / 12 : 1), 60, 330), x = e.x, y = e.y; this.zones[e.zone].move(e, Math.cos(a.ang) * v / TICK, Math.sin(a.ang) * v / TICK); a.mv = [(e.x - x) * TICK, (e.y - y) * TICK]; this.furrow(e, a.ang, 0, a.dr); if (a.dr === FIST.full) this.fx(e, { e: 'charged', id: e.id }); return true;
  },
  /** Done dragging: what is left of the blow comes up from the ground. */
  dragOff(e, a) { if (!a.dr || a.up) return; a.up = 1; a.mv = null; a.anim = a.dr > 8 ? 'p4' : 'straight'; a.m = { ...a.m, step: 210, range: 40, late: { ...a.m.late, knock: 430 + a.dr * 6 } }; a.bonus = 1 + Math.min(.4, a.dr * .009); },
  /** What it leaves behind. */
  furrow(e, a, bf, i) { if (i % 2 === 0) this.fx(e, { e: 'furrow', id: e.id, x: Math.round(e.x), y: Math.round(e.y), a: Math.round(a * 100) / 100, bf: bf || (i > FIST.full ? 2 : 0) }, 620); if (i % 7 === 3) this.scarGround(e.zone, e.x - Math.cos(a) * 8, e.y - Math.sin(a) * 6, 13, 'cut', a); },
  // ---- what a flash can become
  /** Which one, for this person, this time. The strong ones come to the strong, and not always then. */
  sparkForm(e, t, f = {}) {
    if (e.kind === 'p' ? !this.fisted(e) : this.inHand(e) || !(e.tier >= 4) || Math.random() < .5) return null; if (!this.able(e, 'h') || t.overwhelm || t.finBy || t.fold || t.cmbBy || t.heldBy || e.hold || e.cmb?.form || t.fly || e.fly || this.zones[e.zone].train) return null; /* they came in dragging it already: nothing to add but the end */ if (f.dr) return { id: 'drag', ...FORMS_OF.drag, t: 0 };
    const s = (e.tier || 1) + (f.chg ? .5 : 0) + Math.min(.6, (e.chain || 0) * .3), L = Object.entries(FORMS_OF).filter(([k, q]) => q.min <= s && (q.t < 30 || !t.spar) && (k !== 'twin' || this.able(e, 'hh'))); let w = L.map(([, q]) => 1 + q.min * .9 * (f.chg ? 1.6 : 1)), r = Math.random() * w.reduce((a, b) => a + b, 0), i = 0; while (i < L.length - 1 && (r -= w[i]) > 0) i++; return { id: L[i][0], ...L[i][1] };
  },
  /** The way in. They are caught already; this is only how it arrives. */
  approach(e, t, V, then) {
    const S = { a: AIM(e, t), n: V.t, side: Math.random() < .5 ? 1 : -1 }, act = e.act = { kind: 'F', t: 0, w: 1, a: 1, end: V.t + 4, ang: S.a, anim: V.end, m: {}, p: 0, close: 1, form: V.id }; e.flashAt = this.tick; e.dash = e.dodge = null; e.vx = e.vy = 0; e.ifr = Math.max(e.ifr || 0, V.t + 4); t.act = t.channel = t.dash = t.dodge = null; t.guard = false; t.vx = t.vy = 0; t.stagger = Math.max(t.stagger || 0, V.t + 16); this.fx(t, { e: 'bfwind', id: e.id, tid: t.id, x: t.x, y: t.y, v: V.id, t: V.t, a: S.a }, 800);
    for (let i = 1; i <= V.t; i++) this.later(i, () => { if (act.off) return; if (e.act !== act || e.dead || e.down || e.gone || t.dead || t.gone || t.zone !== e.zone || t.finBy || !this.sameSpace(e, t)) { act.off = 1; act.mv = null; e.zTo = 0; if (e.act === act) e.act = null; return; } t.vx = t.vy = 0; t.stagger = Math.max(t.stagger || 0, 10); act.mv = null; GO[V.id](this, e, t, i / V.t, S, i); if (i < V.t) return; act.mv = null; e.zTo = 0; e.z = 0; then(); });
  },
  strikeA(e, anim, p) { if (!e.act) return; e.act.anim = this.fitted(e, anim); e.act.p = null; e.act.pr = p; }, turnTo(e, a) { e.face = a; if (e.act) e.act.ang = a; this.setDir(e, a); },
  /** At this distance from them, on this side. */
  standOff(e, t, a, d) { this.slideTo(e, t.x - Math.cos(a) * d, t.y - Math.sin(a) * d * .85); },
  slideTo(e, x, y) { const z = this.zones[e.zone], x0 = e.x, y0 = e.y; z.move(e, x - e.x, y - e.y); if (e.act) e.act.mv = [(e.x - x0) * TICK, (e.y - y0) * TICK]; },
  blinkTo(e, x, y) { const x0 = e.x, y0 = e.y; if (this.zones[e.zone].solid(x, y)) return; e.x = x; e.y = y; e.warp = (e.warp || 0) + 1; this.fx(e, { e: 'step', x: x0, y: y0, tx: x, ty: y, id: e.id }); },
  /** How much open ground there is that way. */
  room4(e, a, max) { const z = this.zones[e.zone]; let d = 0; while (d < max && !z.solid(e.x + Math.cos(a) * (d + 10), e.y + Math.sin(a) * (d + 10) * .85)) d += 8; return Math.max(0, d - 6); },
};
