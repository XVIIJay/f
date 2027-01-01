// What happens when somebody everybody knew is brought down. Their whole side drops what it is doing and comes for whoever did it, one or two at a time,
// again and again. It costs the killer one life. After that it is over, and nobody comes any more unless they start again.
import { TS } from './world.js'; import { clamp } from './util.js'; import { TICK } from './rules.js'; import { NAMED } from './fame.js';
/** known: how well known somebody has to be. first, gap: when the first one comes, and the next (seconds). at, big: how many at a time, and for the very greatest. sight: how close those at their posts have to be to join in. friend: whoever likes the killer this much stays out of it. */
export const VENDETTA = { known: 5, great: 9, first: 10, gap: [18, 42], at: 2, big: 3, sight: 280, friend: 60, stay: 150, hp: 3.4 };
const OWN = { guardian: 'Everybody on their side', rogue: 'Everybody who owed them anything', spirit: 'Everything that answered to them' };
export const vendetta = {
  /** Somebody who counts is down. Strangers who only hold somebody's place do not start one of these. */
  outcry(N, by) {
    if (by?.kind !== 'p' || !N || N.heirOf || (N.tier || 0) < VENDETTA.known) return; const side = this.sideOf(N.faction), c = by.hostCh || by.ch; if (!side || !this.avengersOf(side, c).length) return; const V = c.vend ||= {}, q = V[side] ||= { n: [], out: {} }; if (!q.n.includes(N.name)) q.n.push(N.name); if (q.n.length > 6) q.n.shift(); if (N.tier >= VENDETTA.great) q.big = 1; by.vendT = this.tick + VENDETTA.first * TICK; by.mustSave = 1;
    this.broadcast({ t: 'news', k: 'hunt', big: 1, h: N.name, text: `${OWN[side]} is coming for ${by.name}, and will not stop until they have had a life for it` });
  },
  /** Who would come. People who sell, mend or cannot fight stay where they are. */
  avengersOf(side, c) { return Object.values(this.npcDef).filter(N => this.sideOf(N.faction) === side && N.tier >= NAMED.tier && !N.shop && !N.heal && !N.vows && (N.tech || N.weapon || N.physical) && !(!N.heirOf && this.passed?.[N.id]) && !((c?.rel?.[N.id] || 0) >= VENDETTA.friend)); },
  /** Is this person after them right now? Not while the killer's own errand still has to go through them. */
  wantsBlood(p, N) { const c = p.hostCh || p.ch, V = c.vend?.[this.sideOf(N.faction)]; if (!V || N.shop || N.heal || (c.rel?.[N.id] || 0) >= VENDETTA.friend || N.tier < NAMED.tier) return false; for (const id in p.ch.quests) { const Q = this.questDef[id], s = Q?.steps[p.ch.quests[id].i]; if (Q && (s ? s.npc === N.id : Q.giver === N.id)) return false; } return true; },
  /** Somebody cannot be in two places. Whoever has work nobody else can do is the exception. */
  leavePost(N) { if (this.essential?.has(N.id)) return; for (const o of this.ents.values()) if (o.kind === 'n' && o.def === N && !o.gone && !o.dead && !o.duel && !o.ally && !o.hostile.size) { o.gone = 1; this.freePost(o); (this.awayFrom ||= new Set()).add(N.id); } },
  tickPosts() { for (const id of this.awayFrom || []) { const N = this.npcDef[id]; if (!N || !N.heirOf && this.passed?.[id]) { this.awayFrom.delete(id); continue; } let busy = 0; for (const e of this.ents.values()) if (!e.gone && (e.responder === id || e.def?.id === id)) busy = 1; if (busy) continue; const m = this.mark(N.sched[0][1]); if (!m || this.playerNear(m.zone, m.x, m.y, 430)) continue; this.awayFrom.delete(id); this.placeNpc(N); } },
  /** One of them, in the flesh, close to somebody and set on them. */
  sendNamed(k, N, hp, more = 0) {
    const a = Math.random() * 6.28, z = this.zones[k.zone], d = z.indoor ? 80 : 250, f = z.freeNear((k.x + Math.cos(a) * d) / TS | 0, (k.y + Math.sin(a) * d * .75) / TS | 0, 8), T = N.tech && this.pack.techniques[N.tech], side = this.sideOf(N.faction), F = side === 'guardian' ? 'society' : N.faction; this.leavePost(N);
    const e = this.add({ kind: 'm', mob: { id: 'responder', name: N.name, lvl: N.lvl, tier: N.tier, human: !N.app?.curse, faction: F, hp: 5, dmg: 1, drops: {} }, name: N.name, zone: k.zone, x: f.x, y: f.y, app: N.trait === 'eyes' ? { ...N.app, six: 1 } : N.app, faction: F, ai: 'duelist', boss: 1, responder: N.id, st: {}, cds: {}, threat: {}, scale: 1, r: 7, smart: clamp(.45 + N.tier * .07, .45, .97), grade: N.title, telegraph: 1.1, dieAt: this.tick + VENDETTA.stay * TICK });
    if (T) { e.techDef = T; e.skills = T.skills; } this.wield(e, N.weapon); this.setPower(e, Math.max(N.lvl, k.lvl), N.tier + more, hp); this.towers(e, N); e.hp = e.maxHp; e.flashy = this.flashOdds(e); this.setOn(e, k); this.fx(e, { e: 'phase', x: e.x, y: e.y - 18, c: T?.c || '#ffffff' }, 900); return e;
  },
  tickVendetta(p) {
    const c = p.hostCh || p.ch, V = c.vend; if (!V || p.dead || p.down || p.box || p.finBy || p.linger) return; const z = this.zones[p.zone]; let on = 0; for (const e of this.ents.values()) if (e.vend === c.id && !e.gone && !e.dead) on++; const S = Object.entries(V), most = S.some(([, q]) => q.big) ? VENDETTA.big : VENDETTA.at;
    /* whoever is standing right there does not wait for their turn */ if (!p.domIn) this.near(p.zone, p.x, p.y, VENDETTA.sight, n => { if (n.kind !== 'n' || n.dead || n.ally || n.duel || on >= most || !this.wantsBlood(p, n.def)) return; if (!n.hostile.has(p.id)) { if (n.hostile.size) return; this.provoke(n, p); } n.angryT = this.tick; n.vend = c.id; on++; });
    if (on >= most || p.vendT > this.tick || p.domIn || p.duel || z.train || z.haven || z.id === 'arena' || z.regionAt(p.x, p.y)?.safe) return; const [side, q] = S[Math.random() * S.length | 0], here = new Set([...this.ents.values()].filter(e => !e.gone && (e.responder || e.def && e.hostile?.size)).map(e => e.responder || e.def.id)), all = this.avengersOf(side, c).filter(N => !here.has(N.id)); let L = all.filter(N => !q.out[N.id]); if (!L.length) { q.out = {}; L = all; } if (!L.length) { p.vendT = this.tick + 20 * TICK; return; }
    const N = L[Math.random() * L.length | 0], e = this.sendNamed(p, N, VENDETTA.hp); e.vend = c.id; e.vendSide = side; p.vendT = this.tick + (VENDETTA.gap[0] + Math.random() * (VENDETTA.gap[1] - VENDETTA.gap[0])) * TICK; this.later(16, () => { if (!e.gone) this.say(e, `For ${q.n.at(-1)}.`, 4); }); p.send({ t: 'news', big: 1, k: 'hunt', h: N.name, text: `has come for you, for ${q.n.at(-1)}` }); p.send({ t: 'boss', name: N.name });
  },
  /** Beaten back. They need a while, and somebody else goes first. */
  vendBeaten(e, by) { const c = by?.kind === 'p' ? by.hostCh || by.ch : null, q = c?.vend?.[e.vendSide]; if (q && e.responder) q.out[e.responder] = 1; },
  /** They have had what they came for. */
  vendPaid(H) { if (!H?.vend) return; delete H.vend; const p = this.charHere(H.id); for (const e of this.ents.values()) { if (e.vend !== H.id) continue; e.vend = 0; if (e.kind === 'n') { if (p) e.hostile.delete(p.id); if (!e.hostile.size && !e.dead) { e.boss = 0; e.tgt = 0; e.untouch = false; this.setPower(e, e.def.lvl, e.def.tier, 1.6); this.standsDown(e); this.patchUp(e); } } else if (!e.dead) { e.gone = 1; this.fx(e, { e: 'phase', x: e.x, y: e.y - 18, c: '#ffffff' }, 700); } } if (p) { p.vendT = 0; this.later(200, () => this.toast(p, 'They have had a life for it. Nobody else is coming, unless you start again.', 'quest')); } },
};

