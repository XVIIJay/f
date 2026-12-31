// When a player spirit is on a rampage, the people sent after it are players. Whoever has the grade for it is asked first, taken there if they
// say yes, and paid if it ends. Only if nobody comes do the ordinary squads. Where it happened is told to nobody who has not agreed to go.
import { TS } from './world.js'; import { clamp, dist } from './util.js'; import { TICK, ranksOf } from './rules.js';
/** Seconds: to answer, before being asked again after a no, how long a job can take, how long the way back stays open. */
export const CALL = { ask: 16, no: 180, rest: 45, max: 600, back: 90, lost: 35 };
/** How many go, by threat level, and the grade that matches each answer of the ordinary kind. */
export const TEAM = [0, 1, 2, 2, 3, 4], WANT = [0, 1, 3, 5, 6, 6];
export const callouts = {
  /** The grade this needs, and the lowest that will do. */
  callGrade(p) { const q = this.squadFor(p), want = WANT[clamp(q.top, 0, 5)]; return { l: q.l, want, min: Math.max(0, want - 1) }; },
  mayCall(q, p, min) {
    const T = this.tick, c = q.ch; return q.kind === 'p' && q !== p && !q.hostCh && !q.bot && !q.linger && !q.leaving && c.path === 'guardian' && c.rank >= min && c.lvl >= 8 && c.onCall !== 0 && !q.dead && !q.down && !q.wiped && !q.duel && !q.call && !q.asked_ && !(q.callNo > T) && !(q.combatT > T - 5 * TICK) && !(p.party && q.party === p.party) && !q.hold && !q.heldBy && !q.box && !q.thrown && !q.finBy && !q.fin && !q.drive && !q.carry && !q.cry && !q.trade && !q.ritual && !q.domIn && q.zone !== 'arena' && !this.zones[q.zone]?.train && !this.examOf(q) && !this.threatOf(q);
  },
  /** How many more could go right now: it follows the threat, not what the threat was when people were first asked. */
  roomFor(p) { return TEAM[Math.max(1, this.threatOf(p))] - this.sentTo(p).length; },
  sentTo(p) { return [...this.players.values()].filter(q => q.call?.t === p.id); },
  /** Ask everybody it could be. True if there is somebody to wait for. */
  callOut(p) {
    if (p.ch.path !== 'spirit' || p.hostCh || p.bot || this.zones[p.zone]?.train) return false; const G = this.callGrade(p), L = [...this.players.values()].filter(q => this.mayCall(q, p, G.min)).sort((a, b) => Math.abs(a.ch.rank - G.want) - Math.abs(b.ch.rank - G.want) || (a.calledT || 0) - (b.calledT || 0)); const n = this.roomFor(p); if (!L.length || n < 1) return false;
    const C = { id: this.nid++, t: p.id, l: G.l, until: this.tick + CALL.ask * TICK, who: new Set(), yes: [] }; (this.calls ||= new Map()).set(C.id, C); for (const q of L.slice(0, n * 3)) { C.who.add(q.id); q.asked_ = C.id; q.send({ t: 'call', k: 'ask', id: C.id, th: this.threatName(G.l), l: G.l, g: this.gradeOfThreat(p), n, sec: CALL.ask }); }
    p.huntT = this.tick + (CALL.ask + 2) * TICK; p.send({ t: 'news', big: 1, k: 'hunt', text: 'Sorcerers are being called in' .replace('Sorcerers', this.pack.threat?.whos || 'Sorcerers') }); return true;
  },
  gradeOfThreat(p) { const R = ranksOf(this.pack, p.ch); return R[p.ch.rank] || ''; },
  callCmd(q, m) {
    if (m.a === 'on' || m.a === 'off') { q.ch.onCall = m.a === 'on' ? 1 : 0; this.sheetDirty(q); return this.toast(q, q.ch.onCall ? 'You will be called when a spirit gets out of hand.' : 'Nobody will call you.', ''); }
    if (m.a === 'back') return this.goBack(q); if (m.a === 'leave') return void (q.call && this.endCall(q, 'left')); const C = this.calls?.get(m.id | 0); if (!C || !C.who.has(q.id) || q.asked_ !== C.id) return; C.who.delete(q.id); q.asked_ = 0; if (m.a !== 'yes') { q.callNo = this.tick + CALL.no * TICK; if (!C.who.size && !C.yes.length) this.closeCall(C); return; }
    const p = this.players.get(C.t), G = p && this.callGrade(p); if (!p || p.dead || p.leaving || !this.threatOf(p)) { this.toast(q, 'It is already over.', ''); return; } if (this.roomFor(p) < 1) return this.toast(q, 'Enough people are already on their way.', ''); if (!this.mayCall(q, p, Math.min(G.min, q.ch.rank))) return this.toast(q, 'Not in the middle of what you are doing.', 'bad'); C.yes.push(q.id); C.l = Math.max(C.l, this.threatOf(p)); this.sendIn(q, p, C); if (this.roomFor(p) < 1 || !C.who.size) this.closeCall(C);
  },
  /** Close enough to see it, far enough not to land in its mouth, and never in the water or a wall. */
  arrival(p) { const z = this.zones[p.zone], far = z.indoor ? 80 : 240; let best = null; for (let i = 0; i < 24; i++) { const a = Math.random() * 6.283, d = far * (1 - (i >> 3) * .25), f = z.freeNear((p.x + Math.cos(a) * d) / TS | 0, (p.y + Math.sin(a) * d * .75) / TS | 0, 6), w = this.wetAt(z, f.x, f.y), k = Math.hypot(f.x - p.x, f.y - p.y); if (z.solid(f.x, f.y) || w) continue; if (k > 60 && k < far * 1.6) return f; if (!best || Math.abs(k - far) < best.k) best = { ...f, k: Math.abs(k - far) }; } return best || z.freeNear(p.x / TS | 0, p.y / TS | 0, 14); },
  sendIn(q, p, C) {
    const T = this.tick, near = q.zone === p.zone && dist(q, p) < 420; if (!near) { q.callBack = { zone: q.zone, x: q.x, y: q.y, until: 0 }; if (q.channel) this.stopChannel(q); this.fx(q, { e: 'phase', x: q.x, y: q.y - 18, c: '#e8ecf8' }, 500); const f = this.arrival(p); q.route = null; this.freeHands(q); this.moveTo(q, p.zone, f.x, f.y); q.spawnSafe = T + 3 * TICK; q.face = Math.atan2(p.y - q.y, p.x - q.x); this.setDir(q, q.face); this.fx(q, { e: 'entrance', x: q.x, y: q.y, n: q.name, s: ranksOf(this.pack, q.ch)[q.ch.rank], c: '#8ac4ff' }, 700); }
    q.call = { t: p.id, cid: p.ch.id, n: p.name, l: C.l, end: T + CALL.max * TICK, far: 0 }; q.calledT = T; this.count(q, 'called'); q.send({ t: 'call', k: 'go', n: p.name, g: this.gradeOfThreat(p), l: C.l, th: this.threatName(C.l) }); this.toast(q, `${p.name} has to be stopped. It ends when it falls, gets away, or you do.`, 'quest'); p.send({ t: 'news', big: 1, k: 'hunt', text: `${q.name} has been sent for you` }); this.toast(p, `${q.name}, ${ranksOf(this.pack, q.ch)[q.ch.rank]}, is here for you.`, 'bad'); p.huntT = Math.max(p.huntT || 0, T + 60 * TICK); p.huntAt = 0;
  },
  /** Nobody else is coming on this call. If nobody came at all, the ordinary people do. */
  closeCall(C) { for (const id of C.who) { const q = this.players.get(id); if (q?.asked_ === C.id) { q.asked_ = 0; q.callNo = Math.max(q.callNo || 0, this.tick + CALL.rest * TICK); q.send({ t: 'call', k: 'off', id: C.id }); } } this.calls.delete(C.id); const p = this.players.get(C.t); if (p && !p.dead && !C.yes.length && this.threatOf(p)) { if (!this.sentTo(p).length) p.huntT = 0; p.noCall = this.tick + CALL.no * TICK; } },
  tickCalls() {
    const T = this.tick; if (T % 15) return; for (const C of this.calls?.values() || []) { const p = this.players.get(C.t); if (T >= C.until || !p || p.dead) this.closeCall(C); }
    for (const q of this.players.values()) { if (q.asked_ && !this.calls?.has(q.asked_)) q.asked_ = 0; const J = q.call; if (!J) continue; const p = this.players.get(J.t); if (!p || p.leaving || p.linger || p.ch.id !== J.cid) { this.endCall(q, 'fled'); continue; } if (!this.threatOf(p)) { this.endCall(q, 'quiet'); continue; } if (q.party && q.party === p.party) { this.endCall(q, 'left'); continue; } if (T > J.end) { this.endCall(q, 'late'); continue; } if (q.dead || q.wiped) { this.endCall(q, 'fell'); continue; }
      const gone = q.zone !== p.zone || dist(q, p) > 1500; J.far = gone ? J.far + 15 : 0; if (J.far > CALL.lost * TICK) { this.endCall(q, 'lost'); continue; } if (T % 30 === 0) { const d = q.zone === p.zone ? dist(q, p) : 0, L = d > 200 && !p.st.veil; q.send({ t: 'call', k: 'at', on: L ? 1 : 0, x: L ? Math.round(p.x / 32) * 32 : 0, y: L ? Math.round(p.y / 32) * 32 : 0, n: p.name }); } }
  },
  /** It is over. What is paid depends on how, and a spirit that keeps falling to the same friends is soon worth very little. */
  endCall(q, how, p) {
    const J = q.call; if (!J) return; q.call = null; const say = { done: 'It is over. Well done.', fled: `${J.n} is gone. For now that will do.`, quiet: 'It has gone quiet. You can stand down.', late: 'It has gone on too long. You are relieved.', lost: `You have lost ${J.n}. Somebody else will be sent.`, left: 'You have stood down.', fell: '' }[how]; q.send({ t: 'call', k: 'end', how }); if (say) this.toast(q, say, how === 'done' ? 'quest' : ''); if (how === 'done' || how === 'fled') { const key = q.ch.id + '>' + J.cid, W = this.callPaid ||= new Map(), was = W.get(key), n = was && this.tick - was.t < 3600 * TICK ? was.n + 1 : 0; W.set(key, { t: this.tick, n }); if (W.size > 500) W.delete(W.keys().next().value); const k = (how === 'done' ? 1 : .2) * [1, .5, .2, .05][Math.min(3, n)], lv = p?.lvl || q.lvl; this.gainXp(q, Math.round((260 + lv * 75) * (1 + J.l * .3) * k)); this.gain(q, { money: Math.round((250 + lv * 30) * J.l * k) }); this.rankXp(q, Math.round(30 * J.l * k)); if (how === 'done') { this.count(q, 'callsDone'); this.feat(q, Math.round(8 * J.l * k), 'put down ' + J.n); } }
    if (q.callBack && how !== 'fell') { q.callBack.until = this.tick + CALL.back * TICK; q.send({ t: 'call', k: 'back', sec: CALL.back }); } else q.callBack = null;
  },
  goBack(q) { const B = q.callBack; if (!B?.until || B.until < this.tick || q.call) return; if (q.dead || q.down || q.duel || q.box || q.heldBy || q.finBy) return; if (q.combatT > this.tick - 6 * TICK) return this.toast(q, 'Not while somebody is still fighting you.', 'bad'); q.callBack = null; const z = this.zones[B.zone]; if (!z || z.train) return; const f = z.solid(B.x, B.y) ? z.freeNear(B.x / TS | 0, B.y / TS | 0, 12) : B; this.freeHands(q); this.moveTo(q, B.zone, f.x, f.y); },
  /** The one they were sent for has fallen, or one of them has. */
  settleCalls(p) { for (const q of this.sentTo(p)) this.endCall(q, q.zone === p.zone && dist(q, p) < 1100 ? 'done' : 'fled', p); if (p.call) this.endCall(p, 'fell'); for (const C of [...this.calls?.values() || []]) if (C.t === p.id) this.closeCall(C); },
};
