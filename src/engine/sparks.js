// The flash strike. Exact timing is only the invitation: most of the time nothing answers. When it does, the world stops for a
// third of a second, and then everything lands at once. A few people are chosen by the sparks, and for them any technique can
// catch and become, that one time, something it has never been before.
import { clamp } from './util.js'; import { has } from './combat.js'; 
export const RED = '#d0102e', HOLD = 10, SPARK = { press: .08, chosen: .42, miss: .025, cap: .32, zone: 2.4, auto: .05, cast: .12, trade: .05 };
const HURTS = /^(proj|beam|burst|zone|cone|carve|line|dash|plan|touch|soul|rain|doom|cmd|swap|ratio|detonate|resonate|blink|condense)$/;
/** Can this skill catch at all? Something has to land. */
export const catches = sk => !!sk && sk.id !== 'domain' && !sk.spark && (sk.do || []).some(d => HURTS.test(d.k) && ((d.dmg || 0) > .3 || d.k === 'ratio'));
const memo = new WeakMap();
/** What a skill turns into when it catches: a different move, built once out of what the first one was for. Nobody can choose to do it. */
export function sparked(sk, name) {
  let q = memo.get(sk); if (q) return q; const D = sk.do, main = D.filter(d => HURTS.test(d.k)).sort((a, b) => (b.dmg || 0) + (b.exDmg || 0) - (a.dmg || 0) - (a.exDmg || 0))[0], reps = main.n && main.k === 'proj' ? Math.min(4, main.n) : main.k === 'zone' ? 3 : main.k === 'beam' ? 3 : main.k === 'carve' || main.k === 'plan' || main.k === 'rain' ? Math.min(5, main.n || 1) : 1, d = clamp(((main.dmg || 1.6) * (main.k === 'ratio' ? main.crit || 2 : 1) * Math.max(1, reps * .8) + (main.exDmg || 0)) * 2.8, 10, 32), rng = main.rng || main.len || 190, r = Math.max(34, main.r || 40), st = [...new Map(D.flatMap(x => HURTS.test(x.k) ? x.st || [] : []).map(x => [x[0], x])).values(), ['paralyze', 1.1], ['expose', 3]], B = o => ({ k: 'burst', c: RED, shape: 'spark', st, ...o });
  const keep = D.filter(x => !HURTS.test(x.k) && x.k !== 'lift' && x.k !== 'toggle'); let L;
  switch (main.k) {
    /* thrown things stop being thrown: one black line, and whatever stood at the end of it */
    case 'proj': case 'condense': L = [{ k: 'beam', len: Math.min(520, rng * 1.5), w: 14 + Math.min(24, r * .4), ticks: 11, every: 4, dmg: d * .16, bypass: 1, c: RED }, B({ at: 'aim', rng: rng * 1.5, delay: 9, r: 60 + r * .6, dmg: d * .62, knock: 460 })]; break;
    case 'beam': L = [-.3, .3, 0].map((turn, i) => ({ k: 'beam', d: i * 3, turn, len: Math.min(520, rng * 1.15), w: (main.w || 16) * (turn ? .8 : 1.5), ticks: 12, every: 4, dmg: d * (turn ? .1 : .18), bypass: 1, knock: 60, c: RED })); break;
    case 'zone': L = [B({ at: 'aim', rng, r: r * 1.5, dmg: d * .2, pull: 420, shape: 'swirl' }), { k: 'zone', at: 'aim', rng, r: r * .9, dur: 30, every: 6, dmg: d * .06, pull: 300, c: RED, shape: 'orb' }, B({ d: 26, at: 'aim', rng, r: r * 1.7, dmg: d * .66, knock: 620 })]; break;
    case 'line': L = [-.34, .34, 0].map((turn, i) => ({ ...main, d: i * 2, turn, n: (main.n || 6) + 2, r: r * .8, dmg: d * (turn ? .2 : .42), st, c: RED, gap: 1 })); break;
    case 'dash': case 'blink': case 'plan': L = [{ k: 'plan', n: 5, dist: 170, dmg: d * .13, c: RED }, B({ d: 31, r: 84, dmg: d * .55, knock: 520 })]; break;
    case 'touch': case 'soul': L = [{ k: 'blink', rng: 120, behind: 1, c: RED }, { k: 'carve', d: 3, rng: 60, n: 5, r: 26, gap: 1, dmg: d * .09, c: RED }, B({ d: 12, r: 70, dmg: d * .7, knock: 560, shape: 'crush' })]; break;
    case 'cmd': L = [{ ...main, r: (main.r || 130) * 1.6, arc: 6.3, dmg: d * .55, st, back: (main.back || 1) * .5, c: RED }, B({ d: 8, r: (main.r || 130) * 1.1, dmg: d * .4, knock: 480, quiet: 1 })]; break;
    case 'swap': L = [{ ...main, c: RED }, { k: 'blink', d: 3, rng: 240, behind: 1, c: RED }, B({ d: 5, r: 58, dmg: d * .3, knock: 20 }), { k: 'swap', d: 11, rng: 260, c: RED }, B({ d: 14, r: 86, dmg: d * .6, knock: 640 })]; break;
    /* seven cuts at once, and then the three that were owed */
    case 'ratio': L = [{ k: 'carve', rng: 90, n: 7, r: 36, gap: 1, dmg: d * .075, sever: .05, c: RED }, ...[0, 1, 2].map(i => B({ d: 13 + i * 4, r: 50 + i * 26, dmg: d * (.13 + i * .09), knock: i === 2 ? 640 : 10, shape: i === 2 ? 'crush' : 'spark' }))]; break;
    case 'cone': case 'carve': L = [{ k: 'carve', rng: Math.max(110, rng), n: 9, r: 34, gap: 1, dmg: d * .065, sever: .06, c: RED }, { k: 'cone', d: 12, r: Math.max(90, r * 1.5), arc: 3.4, dmg: d * .5, st, knock: 520, sever: .12, c: RED, shape: 'slash' }]; break;
    case 'detonate': case 'resonate': L = [{ ...main, dmg: (main.dmg || 1) * 2.4, r: r * 1.5, c: RED }, B({ d: 7, at: 'aim', rng: 240, r: 76, dmg: d * .4, knock: 420 })]; break;
    default: L = [0, 1, 2].map(i => B({ ...(main.at ? { at: main.at, rng } : {}), d: i * 5, r: r * (.65 + i * .45), dmg: d * [.22, .28, .5][i], knock: i === 2 ? 620 : 20, shape: ['spark', main.shape || 'spark', 'crush'][i] }));
  }
  q = { ...sk, spark: 1, name, c: RED, close: null, do: [...keep, ...L.map(x => ({ ...x, flash: 1 }))] }; memo.set(sk, q); return q;
}
export const sparks = {
  /** The chance that a perfectly timed blow catches. It leans your way a little each time it does not, and a great deal once it has. */
  sparkOdds(e, base = SPARK.press) {
    if (e.sureSpark) return 1; const M = e.d?.M || {}, born = e.d?.U?.has('sparks'), ctl = clamp(((e.ch?.attr?.control || 10) - 10) * .001, 0, .04); let p = (born ? Math.max(base, SPARK.chosen) : base) + (M.bfWin || 0) * .03 + ctl + Math.min(SPARK.cap, (e.sparkN || 0) * SPARK.miss) + (e.flash?.chg ? .03 : 0) + (e.flash?.dr ? .12 : 0); if (has(e, 'zone')) p *= SPARK.zone; return clamp(p, 0, .92);
  },
  /** Exact input at the moment of impact. Mashing in the lead-up disqualifies the attempt, and even a perfect one is only a chance. */
  tryFlash(e) {
    const f = e.flash; if (!f || e.flashLock > this.tick) return false; const win = 1 + Math.round((e.d.M.bfWin || 0) * .5) + (has(e, 'zone') ? 1 : 0) + (f.chg || f.dr ? 1 : 0) + (e.lag || 0), dt = this.tick - f.t; if (dt > win) { e.flash = null; e.flashLock = this.tick + 20; return false; } if (e.presses.some(t => t < f.t - 1 && t > f.t - 16 && t !== e.actPress)) { e.flash = null; return false; }
    const t = this.ents.get(f.id), p = this.sparkOdds(e); e.flash = null; e.flashLock = this.tick + 12; if (!t || t.dead) return false; if (Math.random() >= p) { e.sparkN = (e.sparkN || 0) + 1; this.fx(t, { e: 'fizz', x: t.x, y: t.y - 18, id: e.id }); return false; } this.blackFlash(e, t, f.dmg, f.chg, undefined, f.dr); return true;
  },
  /** What it leaves in the person who did it. */
  flashed(e) {
    e.flashAt = this.tick; e.sparkN = 0; e.sureSpark = 0; this.addStatus(e, 'zone', 10); if (e.kind !== 'p') return; if (e.d.U.has('rct')) this.addStatus(e, 'mend', clamp(5 + e.d.refine * .06, 5, 10)); e.ce = Math.min(e.maxCe, e.ce + e.maxCe * .2); this.count(e, 'flash'); e.chain = this.tick - (e.chainT || -999) < 330 ? (e.chain || 0) + 1 : 1; e.chainT = this.tick; this.feat(e, 8 + e.chain * 4, 'flash strike'); this.trainAttr(e, 'control', 40); this.questEvent(e, 'flash'); this.gainXp(e, 40 + e.lvl * 14);
  },
  /** Everything stops. Then it lands. */
  blackFlash(e, t, dmg, chg, V, dr) {
    if (V === undefined) { V = this.sparkForm(e, t, { chg, dr }); if (V?.t) return this.approach(e, t, V, () => this.blackFlash(e, t, dmg, chg, V)); }
    const A = Math.atan2(t.y - e.y, t.x - e.x), sr = this.ratio(e, t, 'str'), F = clamp(360 * sr ** 1.15 * (chg ? 1.3 : 1) * (V?.f || 1), 170, 1500), wait = t.overwhelm || t.finBy ? 1 : HOLD, act = e.act; this.flashed(e); this.fx(t, { e: 'flash', x: t.x, y: t.y - 18, a: A, id: e.id, tid: t.id, n: e.name, v: V?.name, form: V?.id, q: e.chain || 1, p: Math.round(F), t: wait }, 900);
    e.face = A; this.setDir(e, A); e.ifr = Math.max(e.ifr || 0, wait + 3); e.vx = e.vy = 0; e.act = { kind: 'F', t: 0, w: 1, a: 1, end: wait + 14, ang: A, anim: this.fitted(e, V?.end || (act && act.anim !== 'stance' ? act.anim : 'heavy')), m: {}, p: 4, freeze: wait }; if (wait > 1) { t.act = t.channel = t.dash = null; t.guard = false; t.stagger = Math.max(t.stagger || 0, wait + 12); t.vx = t.vy = 0; t.flashT = this.tick + wait; }
    this.later(wait, () => {
      if (e.gone || t.gone || t.zone !== e.zone) return; this.fx(t, { e: 'flashgo', x: t.x, y: t.y - 18, a: A, p: Math.round(F), id: e.id, tid: t.id, up: V?.up, dn: V?.down }, 900); if (V?.down) { this.scarGround(t.zone, t.x, t.y, clamp(F / 28, 16, 38)); this.near(t.zone, t.x, t.y, 84, o => { if (o !== t && o !== e && this.canHurt(e, o)) this.hit(e, o, { dmg: dmg * .8, phys: 1, type: 'blunt', knock: 240, ox: t.x, oy: t.y, launch: 1 }); }); } if (F > 380) this.scarGround(t.zone, t.x, t.y, clamp(F / 42, 10, 26)); this.smash(t.zone, t.x + Math.cos(A) * 18, t.y + Math.sin(A) * 16, F * .12, 24, A); if (t.dead) return;
      this.hit(e, t, { dmg: dmg * 3.4 * (V?.k || 1) * (1 + (e.d?.M.bfDmg || 0)), phys: 1, knock: 0, bypass: 0, heavy: 1, flash: 1, unseen: 1 }); if (t.overwhelm || t.finBy) return;
      if (t.dead) { t.vx = Math.cos(A) * F; t.vy = Math.sin(A) * F; } else if (!(e.fistT > this.tick - HOLD - 8 && !t.guard && this.gut(e, t, 1)) && !(e.armT > this.tick - HOLD - 8 && !t.guard && this.tryBrutal(e, t, act, 1))) if (V?.down) { t.stagger = 34; t.downT = 30; this.knock(t, A, 120); } else { this.launch(e, t, A, F, 1.2); if (V?.up && !t.boss) { t.z = Math.max(t.z || 0, 8); t.zTo = 0; t.vz = -Math.round(7 * V.up + 3); } }
    });
  },
  /** Does this technique catch, just this once? Returns the move it becomes. `base` is for the ones that can do it for anybody. */
  sparkCast(e, sk, base) {
    if (!catches(sk) || !e.maxCe || e.flashAt > this.tick - 45) return null; const born = e.d?.U?.has('sparks') || e.def?.trait === 'sparks', open = e.techDef?.sparks; let p = e.sureSpark ? 1 : base !== undefined ? this.sparkOdds(e, base) : ((born ? SPARK.cast : 0) + (open ? SPARK.trade : 0)) * (has(e, 'zone') ? 2 : 1); if (e.kind !== 'p' && !e.sureSpark) p = base !== undefined ? (e.flashy || 0) : p * .5; if (!(Math.random() < p)) { if (base !== undefined && e.kind === 'p') e.sparkN = (e.sparkN || 0) + 1; return null; }
    const own = this.pack.sparks?.[sk.tech]?.[sk.of || sk.id]; return sparked(sk, own || `${this.pack.terms.flash}: ${sk.name}`);
  },
  /** Do it: the pause, the name, and then a move nobody has seen. */
  unleashSpark(e, a, B) {
    const X = e.x + Math.cos(a.ang) * 22, Y = e.y + Math.sin(a.ang) * 18, t = this.pickTarget(e, a, 200, 90); this.flashed(e); this.fx(e, { e: 'flash', x: t && this.near2(e, t) ? t.x : X, y: (t && this.near2(e, t) ? t.y : Y) - 18, a: a.ang, id: e.id, tid: t?.id, n: e.name, v: B.name, q: e.chain || 1, p: 700, t: HOLD }, 900); e.ifr = Math.max(e.ifr || 0, HOLD + 6); if (t && !t.overwhelm) { t.stagger = Math.max(t.stagger || 0, HOLD + 6); t.act = null; t.vx = t.vy = 0; }
    a.end = Math.max(a.end, a.t + HOLD + 16); a.sk = B; this.later(HOLD, () => { if (e.dead || e.gone) return; this.fx({ zone: e.zone, x: X, y: Y }, { e: 'flashgo', x: X, y: Y - 18, a: a.ang, p: 760, id: e.id, tid: t?.id }, 900); for (const s of B.do) { const go = () => { if (!e.dead) this.step(e, s, a, B); }; s.d ? this.later(s.d, go) : go(); } });
  },
  near2: (e, t) => Math.hypot(e.x - t.x, e.y - t.y) < 70,
};
