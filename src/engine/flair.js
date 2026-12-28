// The parts of a fight people remember: blows that meet, long combinations, standing back up, letting everything out, and
// what you do with your hands when nobody can touch you. Also energy with a nature of its own, which almost nobody has.
import { clamp, dist, angDiff } from './util.js'; import { TICK, NATURES, natureOdds } from './rules.js';
const AIM = (a, b) => Math.atan2(b.y - a.y, b.x - a.x), LIVE = a => a && (a.kind === 'L' || a.kind === 'H') && !a.m?.shot;
export const POSES = { cross: 'Fold your arms', pocket: 'Hands in pockets', beckon: 'Beckon', knuckle: 'Crack your knuckles', point: 'Point', turn: 'Turn your back', laugh: 'Laugh' };
export const RATING = [[5, 'Sharp'], [10, 'Vicious'], [18, 'Relentless'], [30, 'Merciless'], [45, 'Unanswerable']];
export const UNLEASH = { lvl: 10, hold: 14, cd: 75 };
export const flair = {
  // ---- energy with a nature ------------------------------------------
  rollNature(rnd = Math.random) { const K = Object.keys(NATURES); let r = rnd() * natureOdds.of; return r < K.length ? K[Math.floor(r)] : 0; },
  tellNature(p) { const c = p.hostCh || p.ch, N = NATURES[c.nature]; if (!N || !this.players.has(p.id)) return; p.send({ t: 'awaken', pre: `Your energy is not like other people's. About 1 in ${natureOdds.of} are born with this one.`, name: `${N.name} ${this.pack.terms.energy}`, desc: N.desc, c: N.c }); },
  /** Runs after a blow made with the body and backed by energy. Five in quick succession and it answers by itself. */
  natural(e, t, h, dmg) {
    const k = this.natureOf(e); if (!k || h.nat || h.dot || !h.phys || !h.melee || !e.reinf || dmg <= 0 || t.dead) return; const N = NATURES[k], M = t.natk ||= {}, q = M[e.id] ||= { n: 0, t: 0 }; q.n = this.tick - q.t < 5 * TICK ? q.n + 1 : 1; q.t = this.tick; this.fx(t, { e: 'nature', k, x: t.x, y: t.y - 15, n: q.n, id: t.id, a: AIM(e, t) }); if (k === 'jagged') this.deepen(t, 3 + (h.heavy ? 4 : 0), e, 85); else if (k === 'searing') this.addStatus(t, 'burn', 1.6, e); else if (k === 'freezing') this.addStatus(t, 'slow', .8, e);
    if (q.n < 5) return; q.n = 0; this.fx(t, { e: 'nature', k, big: 1, x: t.x, y: t.y - 15, id: t.id, a: AIM(e, t) }, 700); this.count(e, 'natured'); this.hit(e, t, { dmg: N.burst, nat: 1, unseen: 1, stun: 1, c: N.c }); if (t.dead) return;
    if (k === 'crackling') { this.addStatus(t, 'paralyze', 1, e); let n = 0; this.near(t.zone, t.x, t.y, 110, o => { if (o !== t && n < 2 && this.canHurt(e, o)) { n++; this.fx(o, { e: 'nature', k, x: o.x, y: o.y - 15, id: o.id, sx: t.x, sy: t.y - 15 }); this.hit(e, o, { dmg: .8, nat: 1, unseen: 1, stun: 1, c: N.c }); } }); } else if (k === 'jagged') { this.deepen(t, 16, e, 95); t.stagger = Math.max(t.stagger || 0, 14); } else if (k === 'searing') { this.addStatus(t, 'burn', 5, e); this.area(e, t.x, t.y, 50, { dmg: .6, nat: 1, knock: 90, c: N.c }); } else this.addStatus(t, 'frozen', .9, e);
  },
  natureOf(e) { return e.kind === 'p' ? !e.d?.ce ? 0 : (e.hostCh || e.ch).nature || 0 : e.nature || 0; },
  /** What spirits are born with, once a second. */
  tickBirth(p) {
    const U = p.d.U; if (U.has('knit') && !p.down) { if (p.hp < p.maxHp) this.heal(p, p.maxHp * .01, true); if (p.wd > 0 && !p.stuck) p.wd = Math.max(.6, p.wd - 3.5); if (p.stagger <= 0 && Object.keys(p.lost).length) { p.knitN = (p.knitN || 0) + 1; if (p.knitN > 90) { p.knitN = 0; const k = Object.keys(p.lost)[0]; delete p.lost[k]; p.body[k] = 45; this.refresh(p); this.redescribe(p); this.toast(p, 'What was missing has grown back.', 'good'); } } }
    if (U.has('dreadful') && p.combatT > this.tick - 90) this.near(p.zone, p.x, p.y, 120, o => { if (o.kind !== 'o' && !o.dead && this.canHurt(p, o) && this.gapTo(p, o) > -.4) this.addStatus(o, 'fear', 1.6, p); });
  },
  // ---- blows that meet -----------------------------------------------
  /** Two people swing at each other in the same instant and neither gives way. */
  meets(e, t, h) {
    const a = e.act, b = t.act; if (!h.melee || !h.phys || h.act !== a || h.nat || h.sure || h.unseen || h.held || !LIVE(a) || !LIVE(b) || t.kind === 'c' || b.t < b.w - 3 || b.t > b.w + b.a + 1 || Math.abs(angDiff(b.ang, AIM(t, e))) > .9 || e.clashT > this.tick || t.clashT > this.tick || e.overwhelm || t.overwhelm) return false; const r = this.ratio(e, t, 'str'); if (r < .6 || r > 1.65) return false; const L = e.clashL?.id === t.id && this.tick - e.clashL.t < 5 * TICK ? e.clashL.n + 1 : 1; e.clashL = { id: t.id, t: this.tick, n: L }; t.clashL = { id: e.id, t: this.tick, n: L }; const A = AIM(e, t), x = (e.x + t.x) / 2, y = (e.y + t.y) / 2, big = L >= 3; a.hits.add(t.id); b.hits?.add(e.id);
    e.act = t.act = null; e.ifr = Math.max(e.ifr || 0, 5); t.ifr = Math.max(t.ifr || 0, 5); e.stagger = t.stagger = big ? 12 : 5; this.fx({ zone: e.zone, x, y }, { e: 'clash', x, y: y - 16, a: A, n: L, id: e.id, tid: t.id }, 800); const f = big ? 420 : 210; this.knock(e, A + Math.PI, f * clamp(1 / r, .7, 1.4)); this.knock(t, A, f * clamp(r, .7, 1.4)); if (big) { this.scarGround(e.zone, x, y, 20); this.smash(e.zone, x, y, 22, 26); e.clashL = t.clashL = null; for (const q of [e, t]) this.near(e.zone, x, y, 90, o => { if (o !== e && o !== t && this.canHurt(q, o)) this.knock(o, Math.atan2(o.y - y, o.x - x), 260); }); } e.clashT = t.clashT = this.tick + (big ? 150 : 24); for (const q of [e, t]) { this.count(q, 'clash'); if (q.kind === 'p') { this.feat(q, big ? 3 : 1); this.trainAttr(q, 'might', 3); } } return true;
  },
  /** Keeping count, for whoever is doing the hitting. */
  tally(p, e, n) { const C = p.cmb && this.tick - p.cmb.t < 3.2 * TICK ? p.cmb : p.cmb = { n: 0, d: 0, w: 0 }; C.n++; C.d += n; C.t = this.tick; const i = RATING.findLastIndex(r => C.n >= r[0]) + 1; if (i > C.w) { C.w = i; if (i > 1) { this.feat(p, i - 1); if (p.stm !== undefined) p.stm = Math.min(p.maxSt, p.stm + 8 * i); } } void e; },
  /** One hard enough blow and the count starts again. */
  breakTally(p, f) { if (p.cmb && f > .07) p.cmb = null; },
  /** Nearly finished, and not finished. */
  resolve(p) { if (p.resT > this.tick || p.spar || p.duel) return; p.resT = this.tick + 150 * TICK; this.addStatus(p, 'might', 6); this.addStatus(p, 'armor', 2); if (p.stm !== undefined) p.stm = Math.min(p.maxSt, p.stm + p.maxSt * .4); this.fx(p, { e: 'resolve', id: p.id, x: p.x, y: p.y, c: this.colourOf(p) }, 700); },
  colourOf(e) { return NATURES[this.natureOf(e)]?.c || e.techDef?.c2 || e.techDef?.c || (e.path === 'spirit' || e.kind === 'm' && !e.mob?.human ? '#a24dff' : '#5ab4ff'); },
  /** The last blow of a fight that mattered. */
  finale(e, k) { if (!k || k === e || e.spar) return; const big = e.boss || e.kind === 'p' && k.kind !== 'c', some = k.kind === 'p' && (e.elite || e.lvl >= k.lvl + 2 && Math.random() < .35); if (!big && !some) return; this.fx(e, { e: 'finale', x: e.x, y: e.y - 16, a: AIM(k, e), id: k.id, tid: e.id, n: k.name, v: e.name, b: big ? 1 : 0, c: this.colourOf(k) }, 760); if (k.kind === 'p') k.victT = this.tick + 5 * TICK; },
  /** A name worth knowing walks into the fight. */
  entrance(e, t) { if (e.entered || !e.boss || t?.kind !== 'p' || dist(e, t) > 260) return; e.entered = 1; this.fx(e, { e: 'entrance', x: e.x, y: e.y, id: e.id, n: e.name, s: e.grade || e.mob?.grade || e.def?.title || '', c: this.colourOf(e) }, 620); },
  // ---- letting it out ------------------------------------------------
  tickUnleash(p) { if (!p.holdR) { p.relN = 0; return; } p.relN = (p.relN || 0) + 1; if (p.relN === UNLEASH.hold) this.unleash(p); },
  unleash(p) {
    if (!this.canAct(p) || p.fly) return false; if (p.lvl < UNLEASH.lvl) return this.deny(p, `Not before level ${UNLEASH.lvl}`); if ((p.cds.unleash || 0) > this.tick) return this.deny(p, 'You have nothing more to let out yet'); if (p.maxCe) { if (p.ce < p.maxCe * .1) return this.deny(p, `Not enough ${this.pack.terms.ce}`); p.ce -= p.maxCe * .08; p.reinf = true; } p.cds.unleash = this.tick + UNLEASH.cd * TICK; p.guard = false; p.dir = 0; p.act = { kind: 'X', t: 0, w: 6, a: 24, end: 40, ang: Math.PI / 2, anim: 'flare', m: {} }; this.fx(p, { e: 'unleash', id: p.id, x: p.x, y: p.y, c: this.colourOf(p), k: this.natureOf(p), p: clamp(p.tier || 1, 1, 7) }, 900); this.count(p, 'unleashed');
    this.later(10, () => { if (p.dead || p.down || p.act?.anim !== 'flare') return; p.flareT = this.tick + 7 * TICK; this.addStatus(p, 'might', 7); this.dread(p, 210, .8); this.scarGround(p.zone, p.x, p.y, clamp(10 + (p.tier || 1) * 3, 12, 30)); this.smash(p.zone, p.x, p.y, 4 + (p.tier || 1) * 3, 30); this.near(p.zone, p.x, p.y, 74, o => { if (this.canHurt(p, o)) this.knock(o, AIM(p, o), 240); }); }); return true;
  },
  /** Standing there like that, in the middle of all this. */
  striking(p, id) { if (!Object.hasOwn(POSES, id) || !this.canAct(p) || p.moving) return; p.pose = 'p_' + id; p.posed = this.tick; p.dir = id === 'turn' ? 1 : id === 'point' || id === 'beckon' ? Math.cos(p.aim ?? p.face ?? 0) < 0 ? 2 : 3 : 0; if (p.combatT > this.tick - 240 && !(p.tauntT > this.tick)) { let n = 0; this.near(p.zone, p.x, p.y, 240, o => { if (o.kind === 'm' && !o.dead && this.canHurt(p, o)) { o.tgt = p.id; n++; } }); if (n) { p.tauntT = this.tick + 20 * TICK; if (p.maxCe) p.ce = Math.min(p.maxCe, p.ce + p.maxCe * .05); if (p.stm !== undefined) p.stm = Math.min(p.maxSt, p.stm + 25); this.feat(p, 1); this.count(p, 'taunted'); this.fx(p, { e: 'taunt', id: p.id, x: p.x, y: p.y - 30, c: this.colourOf(p) }); } } },
  dropPose(p) { if (p.pose && (p.moving || p.act || p.guard || p.stagger > 0 || p.dodge || p.down)) p.pose = null; },
};

