// People with names. Putting one of them down is the sort of thing that changes who you are, and everybody hears about it. They do not stay
// down for good: somebody always finds them in time. But it happened, and the first time it is worth more than anything else there is.
import { clamp, dist } from './util.js'; import { TICK, xpFor } from './rules.js'; import { ENDS } from './endings.js';
/** From here up somebody is worth a name, and how long they lie there before they are found. */
export const NAMED = { tier: 3.5, lvl: 12, lie: 75 * TICK, calm: 25 * TICK };
const LAW = new Set(['society', 'tokyo', 'kyoto']);
export const fame = {
  sideOf(f) { return LAW.has(f) || f === this.pack.schoolFaction ? 'guardian' : f === 'rogues' ? 'rogue' : f === 'spirits' ? 'spirit' : null; },
  /** Somebody from the other side can be fought for real, at home or anywhere else. Never anybody who keeps a shop, mends people, or whom your own story still needs. */
  fairGame(p, n) {
    const N = n.def; if (!N || n.kind !== 'n' || n.dead || N.tier < NAMED.tier || p.lvl < NAMED.lvl || p.hostCh || N.shop || N.heal || N.board || N.vows || n.duel || n.ally) return false; const s = this.sideOf(N.faction), c = p.ch; if (!s || s === p.path || s === 'spirit' && p.path === 'rogue' || s === 'rogue' && p.path === 'spirit') return false;
    const K = this.neededBy ||= new Map(); let L = K.get(N.id + p.path); if (!L) K.set(N.id + p.path, L = this.pack.quests.filter(Q => (!Q.path || Q.path.includes(p.path)) && (Q.giver === N.id || Q.steps.some(x => x.npc === N.id))).map(Q => Q.id)); return L.every(id => c?.done?.[id]) && !(c?.rel?.[N.id] >= 40);
  },
  /** The first real blow. From then on neither of them is being polite. */
  provoke(n, p) { if (n.hostile.has(p.id)) { n.angryT = this.tick; return; } if (!n.hostile.size) { this.setPower(n, Math.max(n.def.lvl, p.lvl), n.def.tier, 4.5 + Math.max(0, n.def.tier - 6) * 2.2); this.towers(n, n.def); n.hp = n.maxHp; n.brawlAt = { zone: n.zone, x: n.x, y: n.y }; } n.hostile.add(p.id); (this.roused ||= new Set()).add(n); n.angryT = this.tick; n.tgt = p.id; n.boss = 1; n.pose = null; p.send({ t: 'boss', name: n.name }); this.fx(n, { e: 'alert', id: n.id }); },
  tickNamed(n) { if (n.hostile?.size && !n.dead && this.tick - Math.max(n.angryT || 0, n.combatT || 0) > NAMED.calm) { n.hostile.clear(); n.boss = 0; n.tgt = 0; n.untouch = false; this.setPower(n, n.def.lvl, n.def.tier, 1.6); this.standsDown(n); this.patchUp(n); } else if (n.hostile?.size) this.tickStature(n, 15); if (n.dead && n.backT && this.tick > n.backT) this.found(n); },
  /** Looked after: not only on their feet again, but whole. */
  patchUp(n) { n.hp = n.maxHp; n.wd = 0; n.blood = 100; n.hole = 0; n.face0 = 0; n.st = {}; n.stk = null; n.stuck = null; if (n.lost && Object.keys(n.lost).length) { n.lost = {}; this.redescribe(n); } if (n.body) for (const k in n.body) n.body[k] = 100; },
  /** Whether or not anybody is there to see it. */
  tickRoused() { for (const n of this.roused || []) { this.tickNamed(n); if (!n.dead && !n.hostile.size) this.roused.delete(n); } },
  /** Somebody gets to them in time. They always do. */
  found(n) { n.dead = false; n.backT = 0; n.hostile.clear(); n.boss = 0; n.tgt = 0; n.noBody = 0; n.endBy = null; n.st = {}; n.cds = {}; n.act = n.dash = n.dodge = n.thrown = null; n.stagger = 0; n.finBy = 0; n.untouch = false; this.setPower(n, n.def.lvl, n.def.tier, 1.6); this.standsDown(n); this.patchUp(n); const m = this.station(n, n.sched[0][1]); if (m) { n.zone = m.zone; n.x = m.x; n.y = m.y; } n.warp = (n.warp || 0) + 1; },
  /** They go down. Not for ever, but all the way. */
  fell(n, by) {
    if (n.dead) return; if (n.turn && by?.kind === 'p') return this.laidOut(n, by); for (const d of this.domains) if (d.own === n.id) this.breakDomain(d); n.dead = true; n.hp = 0; n.act = n.dash = n.dodge = null; n.mx = n.my = 0; n.guard = false; n.backT = this.tick + NAMED.lie; this.fx(n, { e: 'die', id: n.id, x: n.x, y: n.y, c: n.app?.curse ? '#8a56c4' : '#c8203a' }); this.ending(n); this.finale?.({ ...n, kind: 'm', boss: 1, mob: { human: !n.app?.curse } }, by); this.famous(n.def, n, by); this.outcry(n.def, by);
    if (by?.kind === 'p' && this.mortalName(n.def)) { /* this time nobody finds them */ n.backT = 0; n.hostile.clear(); this.passAway(n.def, n, by); this.later(ENDS[n.half === 'torn' ? 'torn' : 'halved'].t, () => { this.leaveBody(n); n.gone = 1; }); return; }
    if (by?.kind === 'p') { this.noted(by, 30, 0, this.sideOf(n.def.faction) === 'guardian' === (by.path === 'guardian')); const s = this.sideOf(n.def.faction); if (s === 'guardian') { if (by.path === 'spirit') this.preyed(by, 6); else this.heat(by, 30); this.repQuiet(by, 'society', -15); } else if (by.path === 'guardian') this.repQuiet(by, 'society', 10); this.rel(by, n.def.id, -60); }
  },
  /** What it is worth: most of a level or more, by how far up they stand, and less each time it is the same one. Whoever fought beside you gets half. */
  famous(N, e, by) {
    if (by?.kind !== 'p' || !N || (N.tier || 0) < NAMED.tier) return 0; const give = (p, k) => { const c = p.hostCh || p.ch, F = c.fame ||= {}, at = this.rootOf(N), q = F[at] || [0, 0], day = 864e5, n = Date.now() - q[1] > day ? Math.max(0, q[0] - Math.floor((Date.now() - q[1]) / day)) : q[0], w = (.4 + N.tier * .11) * clamp(1.25 - Math.max(0, (p.tier || 1) - N.tier) * .3, .25, 1.25) * [1, .5, .3, .2, .1][Math.min(4, n)] * k; F[at] = [n + 1, Date.now()]; const xp = Math.round(Math.max(xpFor(p.lvl) * w, N.lvl * N.tier * 12 * w)); this.gainXp(p, xp); if (k === 1 && !q[0]) { this.grantSp(c, 1); this.rankXp(p, Math.round(N.tier * 14)); } this.toast(p, `${N.name} is down${n ? '' : ', and you are the one who did it'}. +${xp.toLocaleString('en')} experience`, 'quest'); p.mustSave = 1; return xp; };
    this.renown(by, N.tier * 1.2, { human: !e.app?.curse }); const xp = give(by, 1); for (const q of this.partyOf?.(by) || []) if (q !== by && q.zone === e.zone && dist(q, e) < 600) give(q, .5); this.count(by, 'named'); for (const q of this.players.values()) q.send({ t: 'news', big: N.tier >= 6 ? 1 : 0, k: 'raid', text: `${by.name} has brought down ${N.name}` }); return xp;
  },
};
