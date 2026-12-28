// Throwing what you are holding, and what happens to whoever is on the other end of it. Also wounds: how deep they are is a
// percentage, and that percentage alone decides how fast somebody bleeds.
import { TS } from './world.js'; import { clamp, dist, angDiff } from './util.js'; import { TICK } from './rules.js'; import { has } from './combat.js';
const AIM = (a, b) => Math.atan2(b.y - a.y, b.x - a.x), BLEED = ['bleed', 'hemorrhage', 'pierced'];
export const FULL = 26, PULL = { need: 3, width: [.34, .27, .21], rate: [.95, 1.15, 1.35] };
/** Anything held in the hand can be thrown. Only what has a point or an edge stays in. */
export const throwable = w => !!w && !/^(fist|ranged)$/.test(w.cat), pointed = w => throwable(w) && !/^(staff|hammer|nunchaku|broom)$/.test(w.shape);
/** Share of full health lost each second, in percent, for a wound this deep. */
export const bleedRate = d => d > 0 ? .35 + d * .026 : 0;
/** Where the marker is after t seconds: there and back again. */
export const marker = (t, n) => { const u = (t * PULL.rate[n]) % 2; return u < 1 ? u : 2 - u; };
export const hurl = {
  // ---- wounds --------------------------------------------------------
  deepen(e, d, src, cap = 100) { if (!(d > 0) || e.spar || e.dead || e.kind === 'o' || e.immortal || e.overwhelm) return; e.wd = Math.min(100, Math.max(e.wd || 0, Math.min(cap, (e.wd || 0) + d))); if (src) e.dotBy = src.id; const k = e.wd >= 45 ? 'hemorrhage' : 'bleed'; e.st[k] = Math.max(e.st[k] || 0, 45); },
  tickWound(e) {
    const on = BLEED.some(k => has(e, k)), S = e.stuck; if (S?.length) { e.st.skewered = 30; e.wd = Math.max(e.wd || 0, ...S.map(q => q.d * .6)); } else if (!on) { e.wd = 0; return; } if (!(e.wd > 0)) e.wd = has(e, 'pierced') ? 65 : has(e, 'hemorrhage') ? 50 : 10;
    const run = e.kind === 'p' && e.run && e.moving; this.hurt(e, Math.max(.5, e.maxHp * bleedRate(e.wd) / 200 * (run ? 1.5 : 1) * (e.boss ? .15 : e.kind === 'm' ? .8 : 1)), this.ents.get(e.dotBy), { dot: 'bleed' }); if (e.dead) return;
    if (!S?.length) { const close = has(e, 'pierced') && e.kind === 'p' ? 0 : e.wd < 25 ? .8 : e.wd < 60 || e.kind !== 'p' ? .2 : 0; e.wd -= run ? close * .3 : close; } if (e.wd <= .5) { e.wd = 0; for (const k of BLEED) delete e.st[k]; return; }
    const k = e.wd >= 45 ? 'hemorrhage' : 'bleed'; if (k === 'bleed') delete e.st.hemorrhage; e.st[k] = Math.max(e.st[k] || 0, 30);
  },
  /** Dressing a wound takes a share of it away. Deep ones need more than a strip of cloth. */
  dress(p, n) { if (p.stuck?.length) { this.toast(p, 'It is still in you. Get it out first.', 'bad'); return; } p.wd = Math.max(0, (p.wd || 0) - n); if (p.wd <= 1) { p.wd = 0; for (const k of BLEED) delete p.st[k]; } else { delete p.st.hemorrhage; delete p.st.pierced; p.st[p.wd >= 45 ? 'hemorrhage' : 'bleed'] = 45; this.toast(p, `The wound is still ${Math.round(p.wd)}% open.`, ''); } },
  // ---- taking aim ----------------------------------------------------
  aimThrow(e, ang) { if (e.carry) return this.throwCar(e, ang); if (!this.canAct(e)) return false; if (!throwable(e.weapon)) return this.deny(e, e.weapon ? 'That is not something you throw' : 'You have nothing in your hands to throw'); if (e.lost?.armR === 1) return this.deny(e, 'You have no arm to throw with'); if (e.stm !== undefined && e.stm < 12) return this.deny(e, 'Out of stamina'); e.face = ang; this.setDir(e, ang); e.act = { kind: 'T', t: 0, w: 999, a: 0, end: 999, ang, anim: 'thrust', m: {}, chg: 0 }; return true; },
  tickAim(e) {
    const a = e.act; if (!throwable(e.weapon)) { e.act = null; return; } const t = e.kind !== 'p' && this.ents.get(a.at); a.chg = Math.min(FULL, a.chg + 1); if (a.chg === FULL && !a.full) { a.full = 1; this.fx(e, { e: 'charged', id: e.id }); }
    if (e.kind === 'p') { if (e.aim !== undefined) a.ang = e.aim; } else if (t && !t.dead && a.t < FULL - 5) a.ang = AIM(e, t); e.face = a.ang; this.setDir(e, a.ang); const go = e.kind === 'p' ? !e.holdT && a.t > 2 : a.t > FULL + 3; if (a.t > TICK * 7) { e.act = null; return; } if (!go) return; const c = a.chg / FULL; e.act = null; if (c < .35) return; this.release(e, a.ang, c);
  },
  release(e, ang, c) {
    const w = e.weapon, v = (360 + Math.min(540, (e.phys || 8) * 5.5)) * (.5 + .5 * c) * ({ short: 1.15, great: .86, blunt: .88 }[w.cat] || 1); if (e.stm !== undefined) { e.stm = Math.max(0, e.stm - 16); e.stWait = 20; }
    if (e.kind === 'p') { const C = e.ch; C.inv[w.id] = (C.inv[w.id] || 1) - 1; if (C.inv[w.id] <= 0) delete C.inv[w.id]; C.equip.weapon = null; (C.out ||= []).push(w.id); this.refresh(e); this.sheetDirty(e); } else { this.wield(e, null); e.outW = w.id; }
    e.act = { kind: 'X', t: 0, w: 1, a: 2, end: 12, ang, anim: 'heavy', m: {}, p: 5 }; e.face = ang; this.redescribe(e); this.fx(e, { e: 'swing', id: e.id, a: ang, r: 30, arc: 1.6, h: 1, w: w.cat }); this.count(e, 'hurled');
    const o = this.add({ kind: 'o', ob: 'blade', zone: e.zone, x: e.x + Math.cos(ang) * 14, y: e.y + Math.sin(ang) * 10, z: 15, a: ang, v, w, own: e.id, full: c >= 1 ? 1 : 0, live: 1, state: 'fly', left: Math.round(TICK * (.5 + .35 * c)), until: this.tick + 90 * TICK, st: {}, faction: 'none', hp: 1, maxHp: 1, hits: new Set([e.id]) }); (this.blades ||= []).push(o); return o;
  },
  // ---- in the air, in the wall, in somebody ---------------------------
  tickHurl() {
    if (this.blades?.length) { for (const o of this.blades) this.safely(() => this.tickBlade(o)); this.blades = this.blades.filter(o => !o.gone); }
    if (this.skew?.size) for (const e of this.skew) this.safely(() => { if (e.gone || e.dead || !e.stuck?.length) { for (const q of e.stuck || []) this.dropBlade(e, q); e.stuck = null; e.pull = null; this.skew.delete(e); return; } if (e.pull) this.tickPull(e); if (e.kind !== 'p' && this.tick > e.pullAt && !e.act && !e.stagger && !e.heldBy) { const q = e.stuck[0]; this.unstick(e, q); this.hurt(e, e.maxHp * .03, this.ents.get(q.own), { phys: 1, heavy: 1 }); this.fx(e, { e: 'impale', x: e.x, y: e.y - 14, a: q.a + Math.PI, id: e.id, c: e.mob && !e.mob.human ? '#6a3a9a' : '#a01428' }, 500); e.pullAt = this.tick + 60; } });
  },
  tickBlade(o) {
    const own = this.ents.get(o.own), z = this.zones[o.zone]; if (!own || own.gone) { o.gone = 1; return; } if (own.zone !== o.zone || this.tick > o.until || own.kind !== 'p' && o.state !== 'fly' && (this.tick > o.until - 82 * TICK || dist(own, o) < 26 && !own.dead)) { this.handBlade(own, o.w.id, own.kind === 'p' ? 1 : 0); o.gone = 1; return; } if (o.state !== 'fly') { if (o.live && this.tick > o.rest) o.live = 0; return; }
    const d = o.v / TICK, n = Math.max(1, Math.ceil(d / 7)), cx = Math.cos(o.a), cy = Math.sin(o.a); for (let i = 0; i < n && o.state === 'fly'; i++) { const x = o.x + cx * d / n, y = o.y + cy * d / n; if (z.shotBlocked(x, y)) { this.smash(o.zone, x + cx * 6, y + cy * 6, 3 + (own.phys || 8) * o.v / 1400, 8, o.a); this.fx(o, { e: 'spark', x, y: y - 12, c: '#ffe2a0' }); this.settle2(o, pointed(o.w) ? 'wall' : 'lie'); return; } o.x = x; o.y = y; const car = this.carAt?.(o.zone, x, y, 6); if (car) { this.dentCar(car, (own.phys || 8) * 1.4, own); this.settle2(o, 'lie'); return; } let hit = null; this.near(o.zone, x, y, 26, q => { if (!hit && !o.hits.has(q.id) && q.kind !== 'o' && this.canHurt(own, q) && Math.abs(q.x - x) < (q.r || 7) + 5 && Math.abs(q.y - 3 - y) < (q.r || 7) + 5) hit = q; }); if (hit) this.strikeBlade(o, own, hit); }
    o.v *= .988; if (o.state === 'fly' && --o.left <= 0) this.settle2(o, pointed(o.w) ? 'ground' : 'lie');
  },
  settle2(o, s) { o.state = s; o.z = s === 'wall' ? 14 : 0; o.live = 1; o.rest = this.tick + 8; o.until = Math.max(o.until, this.tick + 80 * TICK); this.fx(o, { e: 'spark', x: o.x, y: o.y - o.z, c: '#d8cbb0' }); this.redescribe(o); },
  strikeBlade(o, own, q) {
    o.hits.add(q.id); if (q.ifr > 0) { this.hit(own, q, { dmg: 1, phys: 1, ang: o.a }); return; } const wall = q.guard && Math.abs(angDiff(q.face ?? 0, o.a + Math.PI)) < 1.35, P = pointed(o.w), v = o.v, r = this.ratio(own, q, 'str'), got = this.hit(own, q, { dmg: (.9 + v / 460) * (o.w.dmg || 1) * (o.full ? 1.2 : .7), phys: 1, type: P ? 'pierce' : 'blunt', heavy: o.full, knock: v * .14, down: !P && o.full, region: P ? 'torso' : undefined, ang: o.a, thrown: 1 });
    if (!got || wall || q.dead || q.gone || q.down) { o.a += Math.PI + (Math.random() - .5); o.x += Math.cos(o.a) * 12; o.y += Math.sin(o.a) * 9; const f = this.zones[o.zone]; if (f.solid(o.x, o.y)) { o.x = q.x; o.y = q.y; } return this.settle2(o, P && !wall ? 'ground' : 'lie'); }
    if (!P || !o.full || q.spar || q.overwhelm || q.kind === 'c' && q.gone || (q.stuck?.length || 0) >= 3) return this.settle2(o, 'lie');
    const depth = Math.round(clamp((20 + (v - 300) * .095) * clamp(r, .55, 1.6) * (q.boss ? .5 : 1), 12, 95)); (q.stuck ||= []).push({ w: o.w, own: o.own, a: o.a, d: depth }); (this.skew ||= new Set()).add(q); q.pullAt = this.tick + 80 + Math.random() * 90; o.gone = 1; q.act = q.boss ? q.act : null; q.stagger = Math.max(q.stagger || 0, q.boss ? 8 : 20); if (q.hold) this.letGo(q); this.deepen(q, depth, own); this.fx(q, { e: 'impale', x: q.x, y: q.y - 14, a: o.a, id: q.id, by: own.id, c: q.mob && !q.mob.human || q.path === 'spirit' ? '#6a3a9a' : '#a01428' }, 600); this.fx(q, { e: 'txt', x: q.x, y: q.y - 50, s: `IMPALED ${depth}%`, c: '#ff5a6a' }); this.count(own, 'skewered'); this.feat(own, 3, 'impaled a foe'); this.redescribe(q); if (q.kind === 'p') this.toast(q, `${o.w.name} is stuck in you. Press Use to pull it out.`, 'bad');
  },
  unstick(e, q, keep) { e.stuck = e.stuck.filter(s => s !== q); if (!e.stuck.length) { e.stuck = null; delete e.st.skewered; this.skew.delete(e); } if (!keep) this.dropBlade(e, q); this.redescribe(e); },
  dropBlade(e, q) { const own = this.ents.get(q.own); if (!own || own.gone) return; const f = this.zones[e.zone].freeNear((e.x + 14) / TS | 0, e.y / TS | 0, 3), o = this.add({ kind: 'o', ob: 'blade', zone: e.zone, x: f.x, y: f.y, z: 0, a: q.a, v: 0, w: q.w, own: q.own, state: pointed(q.w) ? 'ground' : 'lie', live: 0, until: this.tick + 80 * TICK, st: {}, faction: 'none', hp: 1, maxHp: 1, hits: new Set() }); (this.blades ||= []).push(o); },
  handBlade(e, id, say) { if (e.kind === 'p') { const C = e.ch, i = (C.out || []).indexOf(id); if (i < 0) return; C.out.splice(i, 1); C.inv[id] = (C.inv[id] || 0) + 1; if (!C.equip.weapon) C.equip.weapon = id; this.refresh(e); this.sheetDirty(e); if (say) this.toast(e, `${this.pack.items[id].name} is back in your hands.`, ''); } else { if (e.dead) return; this.wield(e, id); e.outW = 0; } this.redescribe(e); },
  /** Whatever was still out there when somebody left is theirs again when they return. */
  reclaim(c) { for (const id of c.out || []) c.inv[id] = (c.inv[id] || 0) + 1; c.out = []; },
  // ---- getting it out ------------------------------------------------
  startPull(p) { if (p.pull || !p.stuck?.length || p.stagger > 0 || p.act || p.heldBy || p.cmbBy) return true; p.pull = { n: 0, miss: 0, t0: this.tick }; p.guard = false; return true; },
  tickPull(p) { if (p.stagger > 0 || p.down || p.heldBy || p.cmbBy || p.dodge || p.thrown || this.tick - p.pull.t0 > TICK * 9) p.pull = null; },
  /** The player's screen says where the marker was. It is believed if the marker could have been there. */
  pullBeat(p, v) {
    const P = p.pull, q = p.stuck?.[0]; if (!P || !q) { p.pull = null; return; } if (P.wait > this.tick) return; const at = marker((this.tick - P.t0) / TICK, P.n); let ok = false; if (Number.isFinite(v)) for (let i = -9; i <= 9 && !ok; i++) ok = Math.abs(marker(Math.max(0, (this.tick + i - P.t0) / TICK), P.n) - v) < .07; const x = ok ? v : at, good = Math.abs(x - .5) <= PULL.width[P.n] / 2; P.wait = this.tick + 6; P.t0 = this.tick; const C = p.path === 'spirit' ? '#6a3a9a' : '#a01428';
    if (good) { P.n++; this.fx(p, { e: 'drip', x: p.x, y: p.y, n: 3 }); if (P.n < PULL.need) return; p.pull = null; this.unstick(p, q); p.wd = Math.max(12, (p.wd || 0) * .7); this.fx(p, { e: 'impale', x: p.x, y: p.y - 14, a: q.a + Math.PI, id: p.id, c: C }, 500); this.fx(p, { e: 'txt', x: p.x, y: p.y - 50, s: 'TORN FREE', c: '#9af0d8' }); this.count(p, 'pulled'); this.feat(p, 2); return; }
    P.miss++; this.deepen(p, 6, this.ents.get(q.own)); this.hurt(p, p.maxHp * .02, null, { heavy: 1 }); this.fx(p, { e: 'cough', x: p.x, y: p.y - 22, a: p.face || 0, id: p.id }); if (P.miss >= 3) { p.pull = null; p.stagger = 10; this.toast(p, 'Your grip slips.', 'bad'); }
  },
  /** Your blade, their body, and you within reach of both. */
  skewered(e) { if (!this.skew?.size) return null; for (const t of this.skew) if (!t.dead && !t.gone && t.zone === e.zone && dist(e, t) < 46 && t.stuck?.some(q => q.own === e.id)) return t; return null; },
  wrench(e, t, kind) {
    if (!this.canAct(e)) return false; const q = t.stuck.find(q => q.own === e.id), a = AIM(e, t), r = this.ratio(e, t, 'str'); e.face = a; this.setDir(e, a); const K = kind === 'H' ? { anim: 'p3', dmg: 2.3, s: 'KICKED OFF THE BLADE' } : kind === 'grab' ? { anim: 'grab', dmg: 1.4, s: 'TWISTED OUT' } : { anim: 'p2', dmg: 1.7, s: 'RIPPED OUT' }; e.act = { kind: 'X', t: 0, w: 5, a: 3, end: 18, ang: a, anim: 'grab', m: {} }; t.stagger = Math.max(t.stagger || 0, t.boss ? 6 : 14); if (t.pull) t.pull = null;
    this.later(6, () => { if (e.dead || e.gone || !t.stuck?.includes(q)) return; if (e.act) { e.act.anim = K.anim; e.act.p = 0; } this.unstick(t, q, 1); this.handBlade(e, q.w.id); this.deepen(t, kind === 'grab' ? 24 : 12, e); this.fx(t, { e: 'impale', x: t.x, y: t.y - 14, a: a + Math.PI, id: t.id, by: e.id, c: t.mob && !t.mob.human || t.path === 'spirit' ? '#6a3a9a' : '#a01428' }, 600); this.fx(t, { e: 'txt', x: t.x, y: t.y - 52, s: K.s, c: '#ffd35e' }); this.hit(e, t, { dmg: K.dmg, phys: 1, melee: 1, type: 'blunt', region: kind === 'H' ? 'torso' : 'head', heavy: 1, unseen: 1, flashable: 1, act: e.act }); this.count(e, 'wrenched'); if (!t.dead && !t.down && kind === 'H') this.launch(e, t, a, clamp(260 * r, 170, 760), 1); }); return true;
  },
};
