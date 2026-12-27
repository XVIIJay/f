// What fighting leaves behind: blood on your hands, bodies on the ground, and the people who come asking about them.
import { TS } from './world.js';
import { clamp, dist } from './util.js';
import { TICK } from './rules.js';
export const BODY = { life: 240 * TICK, max: 140, slow: 13 };   // slow: milliseconds a step may take before bodies are cleared
export const PREY = 6;                                          // how many people a spirit can take before somebody is sent
const wetness = n => n > 85 ? 3 : n > 50 ? 2 : n > 24 ? 1 : 0;
export const aftermath = {
  // ---- hands
  stain(p, t, dmg, h) { if (p?.kind !== 'p' || !h.melee || t.spar || t.kind === 'o' || t.overwhelm || !(dmg > 0)) return; this.redden(p, clamp(dmg / (t.maxHp || 1) * 26, .6, 8) + (t.dead ? 7 : 0), !!t.app?.curse); },
  redden(p, n, violet) { p.hb = Math.min(120, (p.hb || 0) + n); p.hbV = (p.hbV ?? +violet) * .85 + violet * .15; p.hbT = this.tick; p.shakeT = 0; this.showHands(p, wetness(p.hb)); },
  showHands(p, L) { const v = p.hbV > .5 ? 1 : 0; if (L === (p.hbL || 0) && (!L || v === p.hbC)) return; p.hbL = L; p.hbC = v; p.app = this.lookOf(p); this.redescribe(p); this.sheetDirty(p); },
  /** Once it has gone quiet and they are standing still, they shake it off. */
  tickHands(p) {
    if (!p.hbL) { if (p.hb && this.tick - p.hbT > 40 * TICK) p.hb = 0; return; }
    const busy = p.moving || p.act || p.channel || p.dodge || p.dash || p.guard || p.stagger > 0 || p.down || p.heldBy || p.finBy || p.cmbBy || p.thrown || p.hold || p.blackout; if (p.shakeT) { if (busy) { p.shakeT = 0; p.hbT = Math.max(p.hbT, this.tick - 10 * TICK); return; } const k = p.shakeT - this.tick; if (k === 27 || k === 17 || k === 7) this.fx(p, { e: 'flick', id: p.id, x: p.x, y: p.y, d: p.dir, v: p.hbC, n: p.hbL + 1 }, 420); if (k <= 0) { p.shakeT = 0; p.hb = 0; p.hbV = undefined; this.showHands(p, 0); } return; }
    if (!busy && this.tick - p.hbT > 12 * TICK) p.shakeT = this.tick + 36;
  },
  // ---- bodies
  /** The fighter is gone; what is left takes no part in anything and costs almost nothing. */
  leaveBody(e) { if (!e.app || e.eaten || e.owner || e.ritual || e.overwhelm || e.wild || e.mob?.summon || e.left) return; e.left = 1; return this.add({ kind: 'b', name: '', zone: e.zone, x: e.x, y: e.y, dir: e.dir, face: e.face, app: e.app, lost: e.lost, limp: e.limp, weapon: e.weapon, scale: e.scale, lvl: e.lvl, dead: true, hp: 0, maxHp: 1, st: {}, cds: {}, laid: this.tick, human: e.kind === 'm' ? !!e.mob.human : !e.app.curse }); },
  layDown(e) { this.leaveBody(e); e.gone = 1; },
  sweepBodies() { const L = []; for (const e of this.ents.values()) if (e.kind === 'b' && !e.gone) { if (this.tick - e.laid > BODY.life) e.gone = 1; else L.push(e); } if (!L.length) return; let n = L.length - BODY.max; if (this.load > BODY.slow && L.length > 8) n = Math.max(n, Math.ceil(L.length / 3)); for (let i = 0; i < n; i++) L[i].gone = 1; }, // the map keeps them oldest first
  // ---- feeding
  eatTarget(p) { if (p.path !== 'spirit' || p.act || p.channel || p.down || p.hold) return null; let t = null, b = 38; this.near(p.zone, p.x, p.y, 40, o => { if (!(o.kind === 'b' && o.human || o.kind === 'c' && !o.dead && !o.trapped && o.hp < o.maxHp * .6)) return; const d = dist(o, p); if (d < b) { b = d; t = o; } }); return t; },
  feed(p) { const t = this.eatTarget(p); if (!t) return false; p.channel = { k: 'eat', id: t.id, t: 0, anim: 'eat' }; this.setDir(p, Math.atan2(t.y - p.y, t.x - p.x)); return true; },
  tickEat(p, q) {
    const t = this.ents.get(q.id); if (!t || t.gone || t.zone !== p.zone || dist(p, t) > 60 || t.kind === 'c' && t.dead) { p.channel = null; return; } if (t.kind === 'c') { t.stagger = 4; t.vx = t.vy = 0; } if (q.t % 9 === 4) this.fx(t, { e: 'gnaw', id: p.id, x: t.x, y: t.y, v: 0 }, 420); if (q.t < 48) return;
    p.channel = null; t.eaten = 1; if (t.kind === 'c') this.die(t, p); t.gone = 1; this.heal(p, p.maxHp * .18); p.ce = Math.min(p.maxCe, p.ce + p.maxCe * .3); p.blood = Math.min(100, p.blood + 25); this.gainXp(p, 15 + p.lvl * 5); this.rankXp(p, 4); this.count(p, 'eaten'); this.redden(p, 90, false); this.preyed(p, .5);
  },
  // ---- being hunted for it
  preyed(p, n) { if (p.path !== 'spirit' || p.kind !== 'p') return; const c = p.ch, was = c.prey || 0; c.prey = Math.min(40, was + n); if (was < PREY * .6 && c.prey >= PREY * .6 && c.prey < PREY) this.toast(p, 'People are starting to notice the missing.', 'bad'); },
  /** How serious the answer is depends on how serious you are. */
  squadFor(p) { const c = p.ch, r = clamp(c.rank || 0, 0, 5), w = Math.min(2, c.waves || 0), G = this.pack.paths.guardian.ranks; return { n: Math.min(6, [1, 2, 2, 3, 3, 4][r] + w), lvl: Math.max(1, p.lvl + [-1, 0, 0, 1, 1, 2][r] + w), tier: p.tier + [-.25, -.15, -.05, 0, .1, .2][r], r, grade: G[Math.min(G.length - 1, [0, 1, 3, 5, 6, 6][r])] }; },
  stalk(p) {
    const c = p.ch; if (p.path !== 'spirit' || !c.prey) return; if (this.tick % 1800 === 0) { c.prey = Math.max(0, c.prey - 1); if (!c.prey) c.waves = 0; } if (p.huntAt) { if (this.tick < p.huntAt || p.down || p.duel || this.zones[p.zone].indoor) return; p.huntAt = 0; return this.sendHunters(p); }
    if (c.prey < PREY || p.huntT > this.tick || [...this.ents.values()].some(e => e.hunter === p.id && !e.dead && !e.gone)) return; const q = this.squadFor(p); p.huntAt = this.tick + 9 * TICK; p.send({ t: 'news', big: 1, k: 'hunt', text: 'You are being hunted' }); this.toast(p, `${q.n === 1 ? 'A sorcerer has' : q.n + ' sorcerers have'} been sent to exorcise you. Threat: ${q.grade}.`, 'bad');
  },
  sendHunters(p) {
    const q = this.squadFor(p), S = this.pack.mobs.filter(m => m.faction === 'society' && !m.boss && !m.summon).sort((a, b) => a.lvl - b.lvl); if (!S.length) return; const top = Math.round(q.r / 5 * (S.length - 1)), z = this.zones[p.zone], a0 = Math.random() * 6.28; for (let i = 0; i < q.n; i++) { const a = a0 + i * .5, f = z.freeNear((p.x + Math.cos(a) * 270) / TS | 0, (p.y + Math.sin(a) * 200) / TS | 0, 8), M = S[Math.max(0, i ? top - (i & 1) : top)], e = this.spawnMob(M.id, p.zone, f.x, f.y, { lvl: q.lvl, life: 300 * TICK }); if (!e) continue; e.hunter = p.id; e.grade = q.grade; this.setPower(e, q.lvl, clamp(q.tier + (i ? 0 : .12), .8, 10), M.hp); e.phys *= M.dmg; e.tech *= M.dmg; e.hp = e.maxHp; e.tgt = p.id; (e.angry ||= new Set()).add(p.id); }
    p.ch.prey *= .5; p.ch.waves = (p.ch.waves || 0) + 1; p.huntT = this.tick + 150 * TICK; this.toast(p, 'They have found you.', 'bad');
  },
};
