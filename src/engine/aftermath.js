// What fighting leaves behind: blood on your hands, bodies on the ground, and the people who come asking about them.
import { TS } from './world.js';
import { clamp, dist } from './util.js';
import { TICK } from './rules.js';
export const BODY = { life: 240 * TICK, curse: 60 * TICK, scraps: 160, max: 140, slow: 13 };   // slow: milliseconds a step may take before bodies are cleared
/** How each weapon is cleaned: ticks it takes, when the blood leaves it, how far out, and whether it goes up. Poses are in client/arms.js. */
const CLEAN = { bokken: [40, [12, 26], 12], katana: [44, [15], 22], blackblade: [52, [14, 24, 36], 18, 1], knife: [40, [12, 26], 6], tanto: [46, [30], 7], fang: [36, [10, 20, 28], 10], spear: [44, [14, 26], 14], naginata: [54, [16, 28, 40], 24, 1], staff: [40, [12, 24], 10], broomw: [54, [12, 24, 36, 48], 18], cleaver: [46, [18, 34], 10], odachi: [54, [26], 28], axe: [42, [14, 28], 16], hammer: [44, [12, 22, 32], 12], maul: [50, [26], 14], kusari: [54, [10, 20, 30, 40], 24, 1], threepart: [44, [12, 22, 32], 16], bow: [38, [12, 18, 24], 10], warbow: [46, [16, 32], 16, 1] };
export const cleanOf = w => { const [n, at, r, up] = CLEAN[w?.id] || CLEAN.katana; return { n, at, r, up }; };
export const CLEANED = Object.keys(CLEAN);
const wetness = n => n > 85 ? 3 : n > 50 ? 2 : n > 24 ? 1 : 0;
export const aftermath = {
  // ---- hands, or whatever was in them
  stain(p, t, dmg, h) { if (p?.kind !== 'p' || !h.melee || t.spar || t.kind === 'o' || t.overwhelm || !(dmg > 0)) return; this.redden(p, clamp(dmg / (t.maxHp || 1) * 26, .6, 8) + (t.dead ? 7 : 0), !!t.app?.curse); },
  /** Armed, it is the weapon that gets wet. Each weapon remembers its own. */
  redden(p, n, violet, bare) { const w = !bare && p.weapon && !p.weapon.gun && p.weapon.cat !== 'fist' ? p.weapon.id : 0, q = w ? (p.wet ||= {})[w] ||= { n: 0 } : { n: p.hb || 0, v: p.hbV, L: p.hbL }; q.n = Math.min(120, q.n + n); q.v = (q.v ?? +violet) * .85 + violet * .15; p.hbT = this.tick; p.shakeT = p.wipeT = 0; if (!w) { p.hb = q.n; p.hbV = q.v; return this.showHands(p, wetness(q.n)); } this.showBlade(p, q, wetness(q.n)); },
  showHands(p, L) { const v = p.hbV > .5 ? 1 : 0; if (L === (p.hbL || 0) && (!L || v === p.hbC)) return; p.hbL = L; p.hbC = v; p.app = this.lookOf(p); this.redescribe(p); this.sheetDirty(p); },
  showBlade(p, q, L) { const c = q.v > .5 ? 1 : 0; if (L === (q.L || 0) && (!L || c === q.c)) return; q.L = L; q.c = c; this.redescribe(p); },
  /** Once it has gone quiet and they are standing still, they clean it off: the weapon first, then their hands. */
  tickHands(p) {
    const W = p.weapon && p.wet?.[p.weapon.id], wet = W?.L; if (!p.hbL && !wet) { p.shakeT = p.wipeT = 0; if (this.tick - (p.hbT || 0) > 40 * TICK) { p.hb = 0; if (W) W.n = 0; } return; }
    const busy = p.moving || p.act || p.channel || p.dodge || p.dash || p.guard || p.stagger > 0 || p.down || p.heldBy || p.finBy || p.cmbBy || p.thrown || p.hold || p.blackout; if (busy && (p.shakeT || p.wipeT)) { p.shakeT = p.wipeT = 0; p.hbT = Math.max(p.hbT, this.tick - 10 * TICK); return; }
    if (p.wipeT) { const C = cleanOf(p.weapon), k = C.n - (p.wipeT - this.tick); if (!wet) { p.wipeT = 0; return; } if (C.at.includes(k)) this.fx(p, { e: 'flick', id: p.id, x: p.x, y: p.y, d: p.dir, v: W.c, n: W.L + 1, r: C.r, u: C.up || 0 }, 420); if (k >= C.n) { p.wipeT = 0; W.n = 0; W.v = undefined; this.showBlade(p, W, 0); p.hbT = this.tick - 11 * TICK; } return; }
    if (p.shakeT) { const k = p.shakeT - this.tick; if (k === 27 || k === 17 || k === 7) this.fx(p, { e: 'flick', id: p.id, x: p.x, y: p.y, d: p.dir, v: p.hbC, n: p.hbL + 1 }, 420); if (k <= 0) { p.shakeT = 0; p.hb = 0; p.hbV = undefined; this.showHands(p, 0); } return; }
    if (!busy && this.tick - p.hbT > 12 * TICK) { if (wet) { p.wipeT = this.tick + cleanOf(p.weapon).n; } else p.shakeT = this.tick + 36; }
  },
  // ---- what came off
  /** A limb lands where it was thrown, still in its sleeve. */
  dropLimb(e, k, A = Math.random() * 6.28) { if (!e.app || !/arm|leg/.test(k)) return; const a = e.app, x = e.x + Math.cos(A) * 34, y = e.y + Math.sin(A) * 24, z = this.zones[e.zone], ok = !z.solid(x, y), X = ok ? x : e.x, Y = ok ? y : e.y + 3, zone = e.zone, curse = !!a.curse; this.later(16, () => this.scrap('limb', zone, X, Y, curse, [/arm/.test(k) ? 0 : 1, a.skin, /arm/.test(k) ? a.jk ? a.jkC : a.topC : a.ptC, a.shC || '#2a2430', curse ? 1 : 0, Math.floor(Math.random() * 8)])); },
  dropRag(e, k, c, n) { for (let i = 0; i < (n > 2 ? 2 : 1); i++) { const a = Math.random() * 6.28, r = 8 + Math.random() * 16, x = e.x + Math.cos(a) * r, y = e.y + Math.sin(a) * r * .7; if (this.zones[e.zone].solid(x, y)) continue; this.scrap('rag', e.zone, x, y, !!e.app.curse, [Math.floor(Math.random() * 4), c, n > 2 ? 1 : 0]); } },
  scrap(ob, zone, x, y, curse, L) { return this.spawnObj(ob, zone, Math.round(x), Math.round(y), { L, laid: this.tick, scrap: 1, curse }); },
  // ---- bodies
  /** The fighter is gone; what is left takes no part in anything and costs almost nothing. */
  leaveBody(e) { if (!e.app || e.noBody || e.eaten || e.owner || e.ritual || e.overwhelm || e.wild || e.mob?.summon || e.left) return; e.left = 1; return this.add({ kind: 'b', name: '', zone: e.zone, x: e.x, y: e.y, dir: e.dir, face: e.face, app: e.app, lost: e.lost, limp: e.limp, half: e.half, weapon: e.half ? null : e.weapon, scale: e.scale, lvl: e.lvl, dead: true, hp: 0, maxHp: 1, st: {}, cds: {}, laid: this.tick, human: e.kind === 'm' ? !!e.mob.human : !e.app.curse }); },
  layDown(e) { this.leaveBody(e); e.gone = 1; },
 /** People stay a while. Spirits come apart after a minute. Everything goes early if there is too much of it or the world slows down. */
  sweepBodies() {
    const L = [], D = []; for (const e of this.ents.values()) { if (e.gone || e.kind !== 'b' && !e.scrap) continue; const curse = e.kind === 'b' ? !e.human : e.curse, age = this.tick - e.laid; if (age <= (curse ? BODY.curse : BODY.life)) { (e.scrap ? D : L).push(e); continue; } if (!curse || e.melt && this.tick >= e.melt) e.gone = 1; else if (!e.melt) { e.melt = this.tick + 45; this.fx(e, { e: 'dissolve', id: e.id, x: e.x, y: e.y, b: e.kind === 'b' ? 1 : 0 }, 520); } }
    const cut = (Q, max) => { let n = Q.length - max; if (this.load > BODY.slow && Q.length > 8) n = Math.max(n, Math.ceil(Q.length / 3)); for (let i = 0; i < n; i++) Q[i].gone = 1; }; cut(L, BODY.max); cut(D, BODY.scraps); // the map keeps them oldest first
  },
  // ---- feeding
  eatTarget(p) { if (p.path !== 'spirit' || p.act || p.channel || p.down || p.hold) return null; let t = null, b = 38; this.near(p.zone, p.x, p.y, 40, o => { if (!(o.kind === 'b' && o.human || o.kind === 'c' && !o.dead && !o.trapped && o.hp < o.maxHp * .6)) return; const d = dist(o, p); if (d < b) { b = d; t = o; } }); return t; },
  feed(p) { const t = this.eatTarget(p); if (!t) return false; p.channel = { k: 'eat', id: t.id, t: 0, anim: 'eat' }; this.setDir(p, Math.atan2(t.y - p.y, t.x - p.x)); return true; },
  tickEat(p, q) {
    const t = this.ents.get(q.id); if (!t || t.gone || t.kind === 'b' && !t.human || t.zone !== p.zone || dist(p, t) > 60 || t.kind === 'c' && t.dead) { p.channel = null; return; } if (t.kind === 'c') { t.stagger = 4; t.vx = t.vy = 0; } if (q.t % 9 === 4) this.fx(t, { e: 'gnaw', id: p.id, x: t.x, y: t.y, v: t.app?.curse ? 1 : 0 }, 420); if (q.t < 48) return;
    p.channel = null; t.eaten = 1; if (t.kind === 'c') this.die(t, p); t.gone = 1; const man = true, k = (p.d.U.has('hunger') ? 1.5 : 1); this.heal(p, p.maxHp * .18 * k); p.ce = Math.min(p.maxCe, p.ce + p.maxCe * .3 * k); p.blood = Math.min(100, p.blood + 25 * k); this.gainXp(p, Math.round((15 + p.lvl * 5) * k)); this.rankXp(p, 4 * k); this.count(p, 'eaten'); this.redden(p, 90, !man, 1); if (man) this.preyed(p, .5);
    /* what was in them is in you now: this is a spirit's training ground */ for (const a of man ? ['might', 'vigor'] : [['might', 'vigor', 'agility', 'reserve'][Math.random() * 4 | 0]]) this.trainAttr(p, a, man ? 60 : 70);
  },
};
