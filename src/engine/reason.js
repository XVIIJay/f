// What somebody else did with your hands is still on your name. When the ones who were sent for it arrive and you are yourself again, you can put your hands
// up and tell them. They may believe you, and then it is over at once. They will not believe it for ever: after a few times somebody signs a paper, and the
// ones who come for that do not listen to anything.
import { dist } from './util.js'; import { TICK } from './rules.js'; import { TURNED } from './turned.js';
/** hear: how close they have to be. odds: that they believe it, by how often they already have. forget: seconds until one of those times no longer counts. tier: nobody below this is trusted with an execution. gap: seconds between one party and the next. beaten: parties sent home before they stop. */
export const REASON = { hear: 300, odds: [.95, .75, .55], forget: 5400, again: 9 * TICK, tier: 5.8, hp: 6, gap: 150, beaten: 3 };
const SAY = { wait: ['Hands! Show me your hands!', 'Stop where you are. Talk.', 'Hold. Everybody hold.'], yes: ['...It is you. All right. Stand down.', 'I have seen those eyes before. They are gone. We are done here.', 'I will write that it got away. Do not make me regret it.'], no: ['That is what the last one said.', 'I have orders, and you have blood on you.', 'I want to believe you. I do not.'], end: ['No more talking. This was decided without you.', 'You had your chances. All of them.'] };
const pick = L => L[Math.random() * L.length | 0];
export const reason = {
  /** Times they have let it go, with the old ones forgotten. */
  letGoOf(c) { const q = c.pleas; if (!q) return 0; while (q.n > 0 && this.time - q.t > REASON.forget) { q.n--; q.t += REASON.forget; } if (q.n <= 0) c.pleas = null; return c.pleas?.n || 0; },
  /** Who is here on orders, near enough, and able to change their mind. Somebody with a grudge of their own is not here on orders. */
  listeners(p) { return this.huntersOf(p).filter(e => !e.vend && !e.avenger && !e.exec && !(e.leaves > 0) && e.faction === 'society' && e.zone === p.zone && (e.domIn || 0) === (p.domIn || 0) && dist(e, p) < REASON.hear); },
  mayReason(p) { const c = p.ch; return !!(c.blame && c.soul && c.path === 'guardian' && !p.hostCh && !c.sentence && (p.driver || 'host') === 'host' && !p.channel && !p.down && !p.dead && !p.duel && !p.heldBy && !p.hold && !p.thrown && !p.finBy && !p.fin && !p.drive && !p.sw && !p.carry && !p.blackout && !(p.reasonT > this.tick) && this.listeners(p).length); },
  startReason(p) {
    const L = this.listeners(p).sort((a, b) => dist(a, p) - dist(b, p)); p.act = p.dash = p.dodge = null; p.guard = false; p.stagger = 0; p.face = Math.atan2(L[0].y - p.y, L[0].x - p.x); this.setDir(p, p.face); p.channel = { k: 'reason', t: 0, anim: 'plead', i: -1 }; p.reasons = L.map(e => e.id); for (const e of L) { e.hear = this.tick + TURNED.beg[3] + 50; e.hearP = p.id; e.act = null; e.guard = false; } this.later(8, () => { if (!L[0].dead && !L[0].gone) this.say(L[0], pick(SAY.wait), 2.6); });
  },
  /** Somebody who is listening, and whatever they have called up, does nothing to the one who is talking. */
  hearsOut(a, b) { const w = a?.owner ? this.ents.get(a.owner) : a; return !!(w?.hear > this.tick && w.hearP === b?.id); },
  /** Every tick while it lasts, and once more when it is cut short: then they go back to work. */
  tickReason(p) {
    const q = p.channel, L = p.reasons.map(id => this.ents.get(id)).filter(e => e && !e.dead && !e.gone); if (q?.k !== 'reason' || !L.length) { for (const e of L) e.hear = 0; p.reasons = null; p.reasonT = this.tick + REASON.again; if (q?.k === 'reason') p.channel = null; return; }
    const B = TURNED.beg, i = q.t >= B[3] ? 3 : q.t >= B[2] ? 2 : q.t >= B[1] ? 1 : 0; if (i !== q.i) { q.i = i; if (i < 3) { q.anim = ['plead', 'beg', 'swear'][i]; this.turnSay(p, ['me', 'beg', 'swear'][i], 1.9); } } if (i > 0 && q.t % 13 === 0) this.fx(p, { e: 'plea', id: p.id, x: p.x, y: p.y }); if (i < 3) return;
    p.channel = null; p.reasons = null; p.reasonT = this.tick + REASON.again; const c = p.ch, n = this.letGoOf(c); if (Math.random() < (REASON.odds[n] ?? 0)) return this.pardon(p, L); for (const e of L) { e.hear = this.tick + 20; e.angryT = this.tick; } this.say(L[0], pick(SAY.no), 3); this.toast(p, 'They do not believe you. Stay alive, and try again.', 'bad');
  },
  /** They lower their hands, and everything that was held against you is gone with them. */
  pardon(p, L) {
    const c = p.ch, n = this.letGoOf(c) + 1; c.pleas = { n, t: this.time }; c.prey = 0; c.heat = 0; c.blame = 0; p.spree = []; p.huntAt = 0; p.huntT = this.tick + 60 * TICK; p.cool = 0; this.say(L[0], pick(SAY.yes), 4); for (const e of this.huntersOf(p)) if (!e.vend && !e.avenger) { e.hear = 0; e.hunter = 0; e.tgt = 0; e.act = null; e.leaves = this.tick + 110 + Math.random() * 50; e.leaveA = Math.atan2(e.y - p.y, e.x - p.x); e.angry?.delete(p.id); }
    const left = REASON.odds.length - n; this.toast(p, left > 0 ? `They believe you. Nobody is looking for you any more. ${left === 1 ? 'They will do this once more' : `They will do this ${left} more times`}, not for ever.` : 'They believe you, and it is the last time. If this happens again, you will be executed.', left > 0 ? 'good' : 'bad'); p.mustSave = 1; this.sheetDirty(p);
  },
  /** Walking off, until nobody is looking. True when that is all they are doing. */
  thinkLeaving(e) { if (!(e.leaves > 0)) return false; if (this.tick > e.leaves) { e.gone = 1; this.fx(e, { e: 'poof', x: e.x, y: e.y }); return true; } e.guard = false; if (this.tick > e.leaves - 90) this.go(e, e.leaveA, .8); else e.mx = e.my = 0; return true; },
  /** Once too often. From now on it is not a question any more. */
  condemn(p) { const c = p.hostCh || p.ch; if (c.sentence) return; c.sentence = { b: 0, at: this.time }; for (const e of this.huntersOf(p)) if (!e.vend && !e.avenger) { e.gone = 1; } p.execT = this.tick + 10 * TICK; p.send({ t: 'news', big: 1, k: 'hunt', h: 'Execution', text: 'You have been let go too often. Your execution has been ordered' }); for (const q of this.players.values()) if (q !== p) q.send({ t: 'news', k: 'raid', text: `The execution of ${c.name} has been ordered` }); this.toast(p, 'Grade 1 and above are on their way. They have been told not to listen.', 'bad'); p.mustSave = 1; this.sheetDirty(p); },
  /** Is it time for that? Asked instead of sending anybody ordinary. True when this has been dealt with here. */
  tickSentence(p) {
    const c = p.hostCh || p.ch; if (!c.sentence) { if (!c.blame || c.path !== 'guardian' || !c.soul || this.letGoOf(c) < REASON.odds.length || !this.threatOf(p) && !((c.heat || 0) > 20)) return false; this.condemn(p); return true; }
    const z = this.zones[p.zone], on = this.huntersOf(p).some(e => e.exec); if (on || p.execT > this.tick || p.down || p.dead || p.duel || p.domIn || p.linger || p.box || z.train || z.haven || z.id === 'arena' || z.regionAt(p.x, p.y)?.safe) return true; const L = this.avengersOf('guardian', c).filter(N => N.tier >= REASON.tier && ![...this.ents.values()].some(e => !e.gone && (e.responder === N.id || e.def?.id === N.id && e.hostile?.size))); if (!L.length) return false;
    const go = () => { const N = L.splice(Math.random() * L.length | 0, 1)[0]; if (!N || !this.players.has(p.id) || p.dead || !c.sentence) return; const e = this.sendNamed(p, N, REASON.hp); e.exec = 1; p.send({ t: 'boss', name: N.name }); p.send({ t: 'news', big: 1, k: 'hunt', h: N.name, text: 'is here to carry out your sentence' }); this.later(20, () => { if (!e.gone) this.say(e, pick(SAY.end), 4); }); }; go(); this.later(14 * TICK, go); p.execT = this.tick + REASON.gap * TICK; return true;
  },
  /** Sent home. Enough of them, and nobody signs up for the next party. */
  execBeaten(e, by) { const c = by?.kind === 'p' ? by.hostCh || by.ch : null; if (!e.exec || !c?.sentence) return; by.execT = this.tick + REASON.gap * TICK; if (this.huntersOf(by).some(o => o !== e && o.exec)) return; if (++c.sentence.b < REASON.beaten) return; c.sentence = null; c.pleas = { n: REASON.odds.length - 1, t: this.time }; c.prey = c.heat = c.blame = 0; this.toast(by, 'Nobody is left who would come for you. The order has been withdrawn, for now.', 'good'); this.sheetDirty(by); },
  /** A life was lost over it. That settles it. */
  sentenced(H, p) { if (!H.sentence) return; H.sentence = null; H.pleas = null; H.blame = 0; if (p) { p.execT = 0; this.toast(p, 'The sentence has been carried out. Whatever you owed them, you have paid it.', ''); } },
  /** Done with somebody else at the wheel, or not: only the first can be explained away. */
  blameFor(p) { const c = p.hostCh || p.ch; c.blame = p.hostCh ? 1 : 0; },
};
