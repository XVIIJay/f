// The one that learns. Whatever reaches it once is being worked out from then on, by the clock and not by counting blows: every turn of the wheel
// undoes what that thing did and makes the next one weaker, meeting it again makes the clock run faster, and after the last turn it is finished.
// It works the other way round too: a guard, a gap it cannot cross, somebody it cannot hit, and what its own blade is made of are all things to learn.
import { clamp, dist, roomy } from './util.js'; import { TICK } from './rules.js';
const AIM = (a, b) => Math.atan2(b.y - a.y, b.x - a.x), R = () => Math.random(), put = (s, q, x, y) => { if (roomy(s.zones[q.zone], x, y)) { q.x = x; q.y = y; } };
/** turns: how many until it is done, `hard` for what is harder to understand. base: one turn, left alone. again: how much faster each new meeting makes it, up to top.
 *  apart: blows closer together than this are one meeting. other: what it keeps for things it is not busy with. heal, most: how much of the harm a turn undoes, and the limit. */
export const ADAPT = { turns: 4, hard: { gap: 5 }, short: { blade: 1, step: 2, hold: 2 }, base: 14 * TICK, called: 1.25, again: .35, top: 3.4, apart: 9, other: .22, heal: .4, most: .2, cut: [0, .24, .5, .78, .97], sure: .5, kin: 1 };
export const WORD = { flash: 'FLASH STRIKES', gun: 'BULLETS', blunt: 'BLUNT FORCE', slash: 'BLADES', pierce: 'PIERCING', fire: 'FIRE', lightning: 'LIGHTNING', water: 'WATER', ice: 'ICE', poison: 'POISON', hold: 'BEING STUNNED', guard: 'YOUR GUARD', gap: 'THE GAP', step: 'YOUR FOOTWORK', blade: 'WHAT YOU ARE' };
const CUTS = new Set(['slash', 'blade', 'cut', 'cross', 'web', 'claw']), HOLDING = ['stun', 'frozen', 'paralyze', 'daze', 'ko', 'awe'];
/** What sort of thing just happened, as far as the wheel is concerned. A cut is a cut, whoever or whatever makes it; anything else is known by its own name. */
export function kindOf(h) {
  if (h.flash) return 'flash'; if (h.bullet) return 'gun'; if (h.type === 'slash' || h.tech && CUTS.has(h.part?.shape)) return 'slash'; if (h.el) return h.el;
  for (const [s] of h.st || []) if (s === 'burn') return 'fire'; else if (s === 'paralyze') return 'lightning'; else if (s === 'soaked') return 'water'; else if (s === 'frozen') return 'ice'; else if (s === 'poison' || s === 'rot') return 'poison';
  if (h.crash) return 'blunt'; if (!h.phys || h.tech) return 'tech:' + (h.tech || '') + (h.sk?.id ? ':' + h.sk.id : ''); return h.type || 'blunt';
}
export const needOf = k => ADAPT.hard[k] || ADAPT.short[k] || ADAPT.turns;
const stageOf = (k, q) => Math.round(q.s / needOf(k) * ADAPT.turns);
/** How it fights: the arm with the blade, the other fist, and straight through whatever is behind you. [name, rest, when, how] */
export const GENERAL = { near: 62, moves: [
  ['hurl', 280, (s, e, t, d) => d < 66 && !t.boss && !(t.root < .5) && s.mayPin(t), (s, e, t) => s.runForm(e, t, 'k_hurl', 'THROWN AWAY', { ...s.kitF(e, t), wall: s.wallBy(e, t) })],
  ['ram', 210, (s, e, t, d) => d > 70 && d < 260, (s, e, t, a) => s.strikeOut(e, 'seize', 11, 36, a, () => s.ram(e, t))],
  ['cleave', 84, (s, e, t, d) => d < 104, (s, e, t, a) => s.strikeOut(e, 'axe', 10, 32, a, () => { s.fx(e, { e: 'swing', id: e.id, a, r: 104, arc: 2.4, h: 1, w: 'great' }); s.fx(t, { e: 'carve', x: t.x, y: t.y - 16, a: a + 1.2, r: 60, c: e.blade ? '#8ab8ff' : '#fff0c0' }); s.sector(e, a, 104, 2.4, { dmg: 2, phys: 1, type: 'slash', heavy: 1, knock: 160, scar: .7, sever: .08, st: [['bleed', 5]] }); s.smash(e.zone, e.x + Math.cos(a) * 88, e.y + Math.sin(a) * 74, 60 + (e.tier || 1) * 12, 26, a); s.scarGround(e.zone, e.x + Math.cos(a) * 66, e.y + Math.sin(a) * 54, 22, 'cut', a); })],
  ['aside', 120, (s, e, t, d) => t.act?.kind === 'S' && d > 30, (s, e, t, a) => s.aside(e, t, a)],
  ['chase', 130, (s, e, t, d) => d > 90 && d < 420 && (t.thrown || t.stagger > 6 || t.down), (s, e, t, a) => s.comeDownOn(e, t, a, 5)],
  ['crush', 150, (s, e, t, d) => d < 84 && (t.down || t.stagger > 8), (s, e, t, a) => s.strikeOut(e, 'raise', 18, 40, a, () => { s.pose(e, 'slam'); if (e.act) e.act.p = .7; s.quake(e, t.x, t.y, 48, 110, { dmg: 2.4, phys: 1, type: 'blunt', heavy: 1, down: 1, region: 'torso' }); }, { x: t.x, y: t.y, r: 48 })],
  ['leap', 190, (s, e, t, d) => d > 80 && d < 320, (s, e, t, a) => s.comeDownOn(e, t, a, 8)],
  ['haymaker', 120, (s, e, t, d) => d < 70, (s, e, t, a) => s.strikeOut(e, 'slash2', 12, 30, a, () => { s.fx(e, { e: 'cone', x: e.x + Math.cos(a) * 20, y: e.y - 20, a, r: 80, arc: .8, c: '#ffffff', s: 'wave' }); s.sector(e, a, 76, 1.3, { dmg: 1.5, phys: 1, type: 'blunt', heavy: 1, face: 1 }, o => s.launch(e, o, AIM(e, o), 880, 1)); })],
  ['onslaught', 170, (s, e, t, d) => d < 80, (s, e, t, a) => s.strikeOut(e, 'slash1', 7, 44, a, () => { for (const [i, at, anim, r, type] of [[0, 0, 'heavy', 90, 'slash'], [1, 9, 'slash2', 70, 'blunt'], [2, 18, 'axe', 100, 'slash']]) s.later(at, () => { if (e.dead || e.stagger > 0 || e.cmbBy) return; const A = AIM(e, t); e.face = A; s.setDir(e, A); s.pose(e, anim); s.fx(e, { e: 'swing', id: e.id, a: A, r, arc: 1.8, h: 1, w: 'great' }); s.sector(e, A, r, 1.8, { dmg: i > 1 ? 1.3 : .8, phys: 1, type, heavy: i > 1 ? 1 : 0, knock: i > 1 ? 340 : 30, st: type === 'slash' ? [['bleed', 3]] : null }); s.smash(e.zone, e.x + Math.cos(A) * 60, e.y + Math.sin(A) * 50, 30 + (e.tier || 1) * 6, 20, A); }); })],
  ['thrust', 70, (s, e, t, d) => d < 118, (s, e, t, a) => s.strikeOut(e, 'heavy', 9, 26, a, () => { s.fx(e, { e: 'carve', x: e.x + Math.cos(a) * 66, y: e.y - 24 + Math.sin(a) * 52, a, r: 62, c: e.blade ? '#8ab8ff' : '#fff0c0' }); s.sector(e, a, 118, .5, { dmg: 1.6, phys: 1, type: 'pierce', blade: 1, heavy: 1, knock: 120, st: [['bleed', 4]] }); })],
  ['backhand', 45, (s, e, t, d) => d < 66, (s, e, t, a) => s.strikeOut(e, 'slash2', 6, 22, a, () => s.sector(e, a, 68, 1.9, { dmg: 1.2, phys: 1, type: 'blunt', heavy: 1, knock: 200, face: 1 }))]] };
export const wheel = {
  // ---- how it gets about
  /** Head down and straight at them. Whoever is in front goes along, and whatever is behind them opens up. */
  ram(e, t) {
    const a = AIM(e, t), n = 9, v = Math.min(300, dist(e, t) + 50) / n, got = new Set(); e.face = a; this.setDir(e, a); for (let i = 1; i <= n; i++) this.later(i, () => {
      if (e.dead || e.stagger > 0 || e.cmbBy || got.size) return; const x = e.x + Math.cos(a) * v, y = e.y + Math.sin(a) * v; this.smash(e.zone, x + Math.cos(a) * 18, y + Math.sin(a) * 14, 26 + (e.tier || 1) * 7, 22, a); put(this, e, x, y); if (i % 3 === 0) this.fx(e, { e: 'crash', x: e.x, y: e.y, r: 12 }, 420);
      this.near(e.zone, e.x, e.y, 34, o => { if (o === e || got.has(o.id) || !this.canHurt(e, o)) return; got.add(o.id); if (this.hit(e, o, { dmg: 1.5, phys: 1, melee: 1, type: 'blunt', heavy: 1 }) > 0 && !o.boss) this.launch(e, o, a, 1000, 1); }); });
  },
  comeDownOn(e, t, a, w) { const x = t.x, y = t.y; return this.strikeOut(e, 'raise', w, 44, a, () => { const x0 = e.x, y0 = e.y; e.zTo = 80; this.fx({ zone: e.zone, x, y }, { e: 'tele', x, y, r: 74, t: 16, c: '#e2b13c' }); for (let i = 1; i <= 13; i++) this.later(i, () => { if (e.dead) return; put(this, e, x0 + (x - x0) * i / 13, y0 + (y - y0) * i / 13); if (i === 13) { e.zTo = 0; e.vz = 18; if (e.act) e.act.anim = 'axe'; } }); this.later(17, () => !e.dead && this.quake(e, e.x, e.y, 74, 130, { dmg: 2.4, phys: 1, type: 'slash', heavy: 1, knock: 260, down: 1 })); }); },
  /** It reads the hands before anything leaves them, and is not there any more. The better it knows the thing, the more often. */
  aside(e, t, a) {
    const sk = t.act?.sk, k = sk && kindOf({ tech: t.techDef?.id || 'x', sk, part: sk.do?.find(d => d.dmg), type: sk.do?.some(d => d.k === 'carve') ? 'slash' : undefined, st: sk.do?.find(d => d.st)?.st }), s = k && e.adapts?.[k] ? stageOf(k, e.adapts[k]) : 0; if (!sk || R() > .2 + s * .2) return false;
    const side = a + (R() < .5 ? -1 : 1) * 1.25, n = 7; e.ifr = 9; e.act = { kind: 'X', t: 0, w: 1, a: n, end: 15, ang: a, anim: 'dodge', m: {}, p: 0 }; e.zTo = 26; this.fx(e, { e: 'dodge', id: e.id, x: e.x, y: e.y }); for (let i = 1; i <= n; i++) this.later(i, () => { if (e.dead || e.cmbBy) return; put(this, e, e.x + Math.cos(side) * 11, e.y + Math.sin(side) * 9); if (i === n) { e.zTo = 0; e.vz = 10; } }); return true;
  },
  // ---- the wheel
  /** It has met this. From here on it is thinking about it. */
  meet(e, k, harm = 0) {
    const A = e.adapts ||= {}, T = this.tick, q = A[k] ||= { s: 0, p: 0, e: 0, d: 0, at: -99 }; if (!q.e && k.startsWith('tech:')) { /* it knows the hand already, just not this trick */ const kin = k.split(':')[1]; if (Object.entries(A).some(([n, v]) => n !== k && n.split(':')[1] === kin && v.s >= needOf(n))) q.s = Math.min(ADAPT.kin, needOf(k) - 1); }
    q.d += harm; if (T - q.at < ADAPT.apart || e.muffT > T) return q; q.at = T; q.e++; e.busy = k; return q;
  },
  adaptTo(e, att, h, dmg) {
    const k = kindOf(h), q = this.meet(e, k), s = stageOf(k, q), c = ADAPT.cut[s] * (h.sure ? ADAPT.sure : 1), out = dmg * (1 - c); q.d += out; for (const [n] of h.st || []) (q.st ||= new Set()).add(n); /* shrouded hands stop the wheel for as long as they keep landing */ if (att?.amp && h.melee) this.muffle(e, 45);
    if (s >= ADAPT.turns && !h.sure && !(e.parT > this.tick)) { e.parT = this.tick + 26; const a = h.ang ?? (att ? AIM(e, att) : e.face || 0); this.fx(e, { e: 'parry', id: e.id, x: e.x + Math.cos(a) * 22, y: e.y - 40, a, k: k === 'blunt' ? 0 : 1, c: e.blade ? '#8ab8ff' : '#ffe08a' }); if (!e.act) e.act = { kind: 'X', t: 0, w: 1, a: 2, end: 8, ang: a, anim: k === 'blunt' ? 'slash2' : 'heavy', m: {}, p: 0 }; if (att && h.melee && dist(e, att) < 70 && !att.boss) { att.act = null; att.stagger = Math.max(att.stagger || 0, 9); this.knock(att, AIM(e, att), 150); } } return out;
  },
  muffle(e, n) { const was = e.muffT > this.tick; e.muffT = this.tick + n; if (!was) { e.app = { ...e.app, wx: 1 }; this.redescribe(e); } },
  /** Every half second: a little further with everything it has met, mostly with what it met last. */
  tickWheel(e, n) {
    const T = this.tick; if (e.app.wx && !(e.muffT > T)) { e.app = { ...e.app, wx: 0 }; this.redescribe(e); } if (!e.adapts || e.muffT > T) return; const B = ADAPT.base * (e.owner ? ADAPT.called : 1), b = e.adapts[e.busy]; /* done with that one: on to whatever it met most recently */ if (!b || b.s >= needOf(e.busy) || !b.e) { let at = -1e9; for (const k in e.adapts) { const q = e.adapts[k]; if (q.e && q.s < needOf(k) && q.at > at) { at = q.at; e.busy = k; } } }
    for (const k in e.adapts) { const q = e.adapts[k], need = needOf(k); if (q.s >= need || !q.e) continue; q.p += n / B * Math.min(ADAPT.top, 1 + (q.e - 1) * ADAPT.again) * (k === e.busy ? 1 : ADAPT.other) * (ADAPT.short[k] ? 1.6 : 1); if (q.p >= 1) { this.turn(e, k); return; } }
  },
  turn(e, k) {
    const q = (e.adapts ||= {})[k], need = needOf(k); if (!q || q.s >= need) return; q.s++; q.p = 0; q.e = Math.max(1, q.e >> 1); e.turns = (e.turns || 0) + 1; const s = stageOf(k, q); if (k === 'hold') q.st = new Set(HOLDING); for (const n of q.st || []) { delete e.st[n]; if (s >= 2) (e.proof ||= new Set()).add(n); }
    this.heal(e, Math.min(e.maxHp * ADAPT.most, q.d * ADAPT.heal), true); q.d = 0; e.wd = 0; if (e.lost) { e.lost = null; this.gore?.(e); } e.stagger = 0; if (k === 'blade') e.blade = e.blade ? 0 : 1; if (k === 'step' && q.s >= need && !e.quick) { e.quick = 1; e.speed *= 1.25; }
    const done = q.s >= need; this.fx(e, { e: 'wheel', id: e.id, x: e.x, y: e.y - 100, n: done ? 3 : 1, s: '' }, 900); /* an eighth of a turn, and you can see it go */ for (let i = 1; i <= 4; i++) this.later(i * 2, () => { if (e.gone) return; e.app = { ...e.app, wt: ((e.app.wt || 0) + 1) % 4, bl: e.blade ? 1 : 0 }; this.redescribe(e); });
    e.known = Object.entries(e.adapts).filter(([n, v]) => v.s && n !== 'blade').map(([n, v]) => [this.wheelWord(n), v.s, needOf(n)]); this.redescribe(e);
  },
  wheelWord(k) { if (WORD[k]) return WORD[k]; const [, t, id] = k.split(':'), D = this.pack.techniques[t]; return (id === 'domain' && D?.domain?.name || D?.skills.flatMap(q => [q, q.r].filter(Boolean)).find(q => q.id === id)?.name || D?.name || this.pack.terms.technique).toUpperCase(); },
  /** Things it learns from failing: being blocked, being evaded, not being able to touch somebody at all. */
  learnt(e, k) { const q = this.meet(e, k); return q.s >= needOf(k); },
  hasLearnt(e, k) { const q = e.adapts?.[k]; return !!q && q.s >= needOf(k); },
  /** The blade is light itself to spirits, and not much more than a blade to people. Once it has noticed what it is cutting, it changes what the blade is made of. */
  bladeOn(e, t) { const spirit = !!(t.app?.curse || t.path === 'spirit'); if (spirit) { if (e.blade) { e.blade = 0; e.adapts.blade = { s: 0, p: 0, e: 0, d: 0, at: -99 }; e.app = { ...e.app, bl: 0 }; this.redescribe(e); } return e.owner ? 1.9 : 2.4; } if (!e.blade) { this.meet(e, 'blade'); return .75; } return 1.15; },
};
