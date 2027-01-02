// Somebody was helping you, and then it was not you any more. People who fight beside a vessel can feel the change before they see it. Some of them back away,
// some of them draw. When you are yourself again you have to tell them so, and they do not have to believe you the first time.
import { clamp, dist } from './util.js'; import { TICK } from './rules.js'; import { has } from './combat.js'; import { shareOf } from './vessel.js';
/** far: how close a helper has to be to feel it. feel: ticks of it before they decide. beg: when each part of the plea begins, and when they answer. again: ticks before you can ask once more. out: how long a beaten one lies there. */
export const TURNED = { far: 460, feel: 42, beg: [0, 46, 98, 142], again: 9 * TICK, out: 14 * TICK, keep: 150 };
const SAY = {
  feel: ['Wait. That is not you.', 'What... what is that?', 'Your eyes. What happened to your eyes?', 'I cannot breathe. Who are you?'], fight: ['Give them back!', 'Get out of them. Now.', 'I will hold you here until you let go.', 'I am sorry. I have to stop you.'], scared: ['Stay away. Stay away from me!', 'No. No, no, no.', 'I cannot fight that.'],
  me: ['Wait! It is me! It is me!', 'Stop! Stop, please, it is me!', 'Don\'t! It is over, I am back!'], beg: ['I had nothing to do with it. It was not me. Please.', 'It was not me. I was in there the whole time. I could not stop it.', 'Please. You know me. Look at me.'], swear: ['It is gone. I swear. Look at my hands.', 'I have it under control. I promise.', 'I would never have hurt you. You know that.'],
  calm: ['...It is you. Do not ever do that to me again.', 'All right. All right. Get up.', 'You scared me half to death. Come on.', 'I believe you. This time.'], doubt: ['That is exactly what it would say.', 'How do I know? Stay where you are!', 'Prove it. Not one step closer.'], home: ['I need a moment. Go without me.'], up: ['...Is it over?', 'Ow. Tell me that is you.'],
};
export const turned = {
  /** In their own words if they have any. */
  turnSay(e, k, sec = 3) { const L = this.pack.turned?.[e.def?.id]?.[k] || SAY[k]; this.say(e, Array.isArray(L) ? L[Math.random() * L.length | 0] : L, sec); },
  /** Whoever is at somebody's side: called for, asked along, or being walked home. */
  besides(p) { const L = []; this.near(p.zone, p.x, p.y, TURNED.far, e => { if (!e.dead && !e.gone && (e.kind === 'n' && e.ally === p.id || e.kind === 'c' && e.follow === p.id)) L.push(e); }); return L; },
  /** The body beside them has somebody else in it. */
  feelTurn(p) {
    for (const e of this.besides(p)) { e.turn = { p: p.id, k: 'feel', t: this.tick + TURNED.feel + Math.random() * 14 | 0, n: (e.turn?.n || 0), hp: e.hp / e.maxHp, left: Math.max(0, (e.allyT || 0) - this.tick), civ: e.kind === 'c' ? 1 : 0 }; (this.changed ||= new Set()).add(e); e.ally = 0; e.follow = 0; e.tgt = 0; e.act = null; e.guard = false; this.addStatus(e, 'awe', 1.3, p); this.fx(e, { e: 'alert', id: e.id }); const a = Math.atan2(e.y - p.y, e.x - p.x); this.knock(e, a, 46); this.later(8, () => { if (e.turn?.p === p.id && !e.dead) this.turnSay(e, 'feel', 2.4); }); }
    if (this.turnedOn(p).length) p.toldTurn = 1;
  },
  /** Whether anybody is near enough to see it or not. */
  tickTurned() { for (const e of this.changed || []) { const U = e.turn, p = U && this.players.get(U.p); if (!U || e.dead || e.gone) this.changed.delete(e); else if (!p || p.zone !== e.zone) { this.turnOver(e, null); this.changed.delete(e); } } },
  turnedOn(p) { const L = []; for (const e of this.ents.values()) if (e.turn?.p === p.id && !e.dead && !e.gone) L.push(e); return L; },
  /** Draw, or run? The braver, the closer to what they are up against, and the less of it there is. */
  standUpTo(e, p) { const S = this.soulOf(p), gap = (e.tier || 1) - (p.tier || 1); return clamp(.56 + gap * .11 - (S ? .12 * shareOf(S) : 0) + ((e.def?.tier || 0) >= 6 ? .2 : 0), .12, .95); },
  /** How likely they are to believe it: who they are to each other, what was done to them, how often this has happened, and how often they have been asked. */
  believes(e, p, was) { const U = e.turn, hurt = Math.max(0, U.hp - e.hp / e.maxHp); return clamp((was === 'scared' ? 1 : .74) + (p.ch.rel[e.def?.id] || 0) * .003 - hurt * .5 - U.n * .08 + (U.asked || 0) * .3, .2, 1); },
  drawOn(e, p) { e.turn.k = 'fight'; delete e.st.awe; const f = e.hp / e.maxHp; this.provoke(e, p); e.hp = Math.max(1, e.maxHp * Math.max(.35, f)); e.turn.hp = e.hp / e.maxHp; this.turnSay(e, 'fight'); },
  /** True while they are doing something other than fighting. */
  thinkTurned(e) {
    const U = e.turn, p = this.players.get(U.p), T = this.tick; if (!p || p.wiped || p.dead || p.leaving || p.zone !== e.zone || dist(p, e) > 1100) { this.turnOver(e, null); return false; } const d = dist(e, p), a = Math.atan2(p.y - e.y, p.x - e.x); if (U.k !== 'fight' && U.k !== 'out' && !e.act) { e.face = a; this.setDir(e, a); }
    if (U.k === 'out') { e.mx = e.my = 0; if (T < U.t) { e.st.ko = Math.max(e.st.ko || 0, 4); return true; } delete e.st.ko; delete e.st.stun; e.hp = Math.max(e.hp, e.maxHp * .3); if (!p.hostCh) { this.turnSay(e, 'up'); this.turnOver(e, p); } else { U.k = 'scared'; this.turnSay(e, 'scared'); } return true; }
    if (U.k === 'feel') { e.mx = e.my = 0; if (T < U.t) return true; if (!p.hostCh) { this.turnOver(e, p); return true; } if (!U.civ && Math.random() < this.standUpTo(e, p)) this.drawOn(e, p); else { U.k = 'scared'; this.turnSay(e, 'scared'); } return true; }
    if (U.k === 'listen') { e.mx = e.my = 0; e.act = null; e.guard = true; e.guardT = 20; return true; }
    if (U.k === 'scared') { e.guard = false; if (d < TURNED.keep) this.go(e, a + Math.PI, 1.25); else { e.mx = e.my = 0; if (!has(e, 'awe') && (T + e.id) % 75 === 0) e.st.awe = 46; } if (!p.hostCh && !(p.channel?.k === 'plead') && T > (p.pleaAt || 0) + 30 * TICK) this.turnOver(e, p); return true; }
    /* nobody is in there but you, and you are standing still: they begin to wonder */ if (U.k === 'fight' && !p.hostCh && !p.act && !p.mx && !p.my && !(p.combatT > T - 75) && T > (p.pleaAt || 0) + TURNED.again && d < 320) this.plead(p); return false;
  },
  /** What was done to somebody who used to be on your side stays short of killing them. They go down, and get up again. */
  laidOut(e, by) { const U = e.turn; e.hostile.clear(); e.boss = 0; e.tgt = 0; e.act = null; e.guard = false; e.hp = Math.max(1, e.maxHp * .06); U.k = 'out'; U.t = this.tick + TURNED.out; U.n++; for (const q of ['bleed', 'hemorrhage', 'burn', 'poison', 'awe']) delete e.st[q]; e.st.ko = TURNED.out; this.fx(e, { e: 'ko', id: e.id, x: e.x, y: e.y, t: TURNED.out }); this.toast(by, `${e.name} is down, and still breathing.`, ''); this.rel(by, e.def.id, -30); return 0; },
  // ---------------------------------------------------------------- it is me
  /** Yourself again, with somebody standing there who is not sure of it. */
  cameBack(p, dying) { if (!dying && p.ch.blame && p.ch.path === 'guardian' && !p.ch.sentence && (this.threatOf(p) || p.ch.heat > 20)) this.later(90, () => { if (p.ch.blame && !p.hostCh && !p.dead) this.toast(p, 'What it did is on your name now. If they come for you, go up to them and tell them it was not you.', 'bad'); }); const L = this.turnedOn(p); if (!L.length) return; if (dying || p.down) { for (const e of L) if (e.turn.k !== 'out') this.turnOver(e, p); return; } if (p.blackout) { this.later(60, () => { for (const e of this.turnedOn(p)) if (e.turn.k !== 'out' && !p.hostCh) this.turnOver(e, p); }); return; } /* they see it leave, and wait half a breath */ for (const e of L) if (e.turn.k === 'fight') { e.act = null; e.cool = e.react = e.turn.truce = this.tick + 46; } if (p.heldBy) { const h = this.ents.get(p.heldBy), w = h?.owner ? this.ents.get(h.owner) : h; if (w?.turn?.p === p.id) { if (h.hold) this.letGo(h); p.heldBy = 0; } } this.later(28, () => this.tryPlead(p, 9)); },
  /** As soon as they have landed on their feet again, and whoever it is for waits that long. */
  tryPlead(p, n) { if (this.plead(p) || n < 1 || p.hostCh || p.down || p.wiped || p.channel?.k === 'plead') return; for (const e of this.turnedOn(p)) if (e.turn.k === 'fight') e.cool = e.react = e.turn.truce = Math.max(e.turn.truce || 0, this.tick + 14); this.later(10, () => this.tryPlead(p, n - 1)); },
  plead(p) {
    if (p.hostCh || p.dead || p.down || p.wiped || p.blackout || p.channel || p.heldBy || p.drive || p.sw || p.thrown || p.fold || p.pinned || p.cmbBy || p.finBy) return false; const L = this.turnedOn(p).filter(e => e.turn.k !== 'out' && e.turn.k !== 'feel' && e.zone === p.zone && dist(e, p) < 560); if (!L.length) return false; L.sort((a, b) => dist(a, p) - dist(b, p)); p.act = p.dash = p.dodge = null; p.guard = false; p.stagger = 0; for (const k of ['stun', 'daze']) delete p.st[k]; p.face = Math.atan2(L[0].y - p.y, L[0].x - p.x); this.setDir(p, p.face); p.channel = { k: 'plead', t: 0, anim: 'plead', L: L.map(e => [e.id, e.turn.k]), i: -1 }; /* kept here as well, so that whoever listens is let go however early it is cut off */ p.pleads = p.channel.L; for (const e of L) { e.turn.k = 'listen'; /* and so does whatever they have called up */ e.turn.truce = this.tick + TURNED.beg[3] + 40; e.act = null; e.tgt = 0; } return true;
  },
  /** Hands up, then down on both knees, then a hand on the heart. All of it has to be said before they answer. */
  tickPlead(p) {
    const q = p.channel; if (q?.k !== 'plead') { if (p.pleads) { /* cut short */ for (const [id, k] of p.pleads) { const e = this.ents.get(id); if (e?.turn?.p === p.id && e.turn.k === 'listen') { e.turn.k = k; e.turn.truce = 0; if (k === 'fight') e.tgt = p.id; } } p.pleads = null; p.pleaAt = this.tick; } return; }
    p.pleads = q.L; p.vx *= .5; p.vy *= .5; const B = TURNED.beg, i = q.t >= B[3] ? 3 : q.t >= B[2] ? 2 : q.t >= B[1] ? 1 : 0; if (i !== q.i) { q.i = i; if (i < 3) { q.anim = ['plead', 'beg', 'swear'][i]; this.turnSay(p, ['me', 'beg', 'swear'][i], 1.9); } } if (i > 0 && q.t % 13 === 0) this.fx(p, { e: 'plea', id: p.id, x: p.x, y: p.y }); if (i < 3) return;
    p.channel = null; p.pleads = null; p.pleaAt = this.tick; q.L.forEach(([id, was], n) => { const e = this.ents.get(id); if (e?.turn?.p !== p.id || e.turn.k !== 'listen') return; const U = e.turn, ok = Math.random() < this.believes(e, p, was); U.asked = (U.asked || 0) + 1; this.later(4 + n * 14, () => { if (e.turn !== U || e.dead) return; if (ok) { this.turnSay(e, 'calm', 3.4); this.turnOver(e, p); } else { U.k = was; U.truce = 0; e.tgt = p.id; e.angryT = this.tick; this.turnSay(e, 'doubt'); } }); });
  },
  /** They are on your side again, or at least not against you. */
  turnOver(e, p) { const U = e.turn; if (!U) return; e.turn = null; for (const k of ['awe', 'ko']) delete e.st[k]; if (e.kind === 'c') { if (p && !p.hostCh) e.follow = p.id; return; } const f = e.hp / e.maxHp; e.hostile.clear(); e.boss = 0; e.tgt = 0; e.guard = false; e.untouch = false; if (e.def) { this.setPower(e, e.def.lvl, e.def.tier, 1.6); this.standsDown(e); } e.hp = Math.max(1, e.maxHp * Math.max(.25, f)); if (p && !p.hostCh && !p.wiped) { e.ally = p.id; e.allyT = this.tick + Math.max(60 * TICK, U.left); } else this.patchUp(e); },
};
