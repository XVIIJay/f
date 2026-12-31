// Friends who go about together: who is in, who leads, who only lost their connection, and what each of them is told about the others.
// Where somebody is goes to their party and to nobody else.
import { TICK, ranksOf } from './rules.js';
export const PARTY = { max: 5, ask: 45 * TICK, again: 8 * TICK, hold: 600000, regroup: 180 * TICK };
const chOf = p => p.hostCh || p.ch;
export const party = {
  /** What a party knows about itself apart from who is online: its leader, and whose place is being kept. */
  clubOf(id, lead, wait = 0) { const C = this.clubs ||= new Map(); let c = C.get(id); if (!c) C.set(id, c = { lead, seat: [], gone: new Map(), wait }); return c; },
  sizeOf(id) { return this.partyOf({ party: id }).length + this.clubOf(id).gone.size; },
  tellParty(id, s, k, not) { for (const q of this.players.values()) if (q.party === id && q !== not) this.toast(q, s, k); },
  inviteTo(p, o) {
    if (!o) return this.toast(p, 'Nobody by that name is here', 'bad'); if (o === p) return this.toast(p, 'You are already with yourself', 'bad'); if (o.party && o.party === p.party) return this.toast(p, `${o.name} is already with you`); if (o.party) return this.toast(p, `${o.name} is in another party`, 'bad'); if (p.party && this.sizeOf(p.party) >= PARTY.max) return this.toast(p, 'Your party is full', 'bad');
    const A = p.asked ||= {}; if (A[o.id] > this.tick) return this.toast(p, `${o.name} has been asked. Give them a moment`); A[o.id] = this.tick + PARTY.again; o.invite = { from: p.id, k: 'party', till: this.tick + PARTY.ask }; o.send({ t: 'ask', k: 'party', from: p.name, l: p.lvl, n: p.party ? this.partyOf(p).length : 1 }); this.toast(p, `Invitation sent to ${o.name}`, 'good');
  },
  /** `o` asked, `p` said yes. */
  joinParty(p, o) {
    if (o.party && o.party === p.party) return; if (o.party && this.sizeOf(o.party) >= PARTY.max) return this.toast(p, 'That party is full', 'bad'); if (p.party) this.leaveParty(p); if (!o.party) { o.party = 'p' + Math.random().toString(36).slice(2, 10); this.clubOf(o.party, chOf(o).id); }
    p.party = o.party; this.clubOf(p.party).gone.delete(chOf(p).id); this.tellParty(p.party, `${p.name} joined the party`, 'good', p); this.toast(p, `You are in ${o.name}'s party`, 'good'); p.mustSave = o.mustSave = 1; this.tickParties(1);
  },
  leaveParty(p, why) { const id = p.party; if (!id) return; p.party = null; chOf(p).pty = null; p.mustSave = 1; this.tellParty(id, why === 'out' ? `${p.name} was removed from the party` : `${p.name} left the party`); this.toast(p, why === 'out' ? 'You were removed from the party' : 'You left the party', why === 'out' ? 'bad' : ''); this.tickParties(1); },
  /** Only the leader decides who stays and who leads next. People are named, because somebody offline has nothing else. */
  leadParty(p, a, name) {
    const id = p.party, C = id && this.clubOf(id); if (!C || C.lead !== chOf(p).id) return this.toast(p, 'Only the leader can do that', 'bad'); const o = this.partyOf(p).find(q => q.name === name); if (o === p) return;
    if (a === 'kick') { if (o) return this.leaveParty(o, 'out'); for (const [k, g] of C.gone) if (g.n === name) { C.gone.delete(k); this.tellParty(id, `${name} was removed from the party`); } return this.tickParties(1); }
    if (o) { C.lead = chOf(o).id; this.tellParty(id, `${o.name} leads the party now`, 'good'); this.tickParties(1); }
  },
  /** The line dropped, or they closed the game. Their place is kept for a while. */
  partyAway(p) { const id = p.party; if (!id) return; const c = chOf(p); this.clubOf(id, c.id).gone.set(c.id, { n: p.name, l: p.lvl, p: p.path, app: p.app, till: Date.now() + PARTY.hold }); this.tellParty(id, `${p.name} lost touch with the party`, '', p); },
  /** Back again, even if it was the server that went away in between. */
  partyBack(p) { const c = chOf(p), y = c.pty; if (!y || p.party) return; if (Date.now() - y.at > PARTY.hold || this.partyOver?.has(y.id)) { c.pty = null; return; } const had = this.clubs?.has(y.id), C = this.clubOf(y.id, y.lead, this.tick + PARTY.regroup); /* after a restart nobody remembers who else there was: for a few minutes, whoever says so belongs */ if (had && !C.gone.has(c.id) && this.tick > C.wait || this.sizeOf(y.id) > PARTY.max) { c.pty = null; return; } C.gone.delete(c.id); p.party = y.id; this.tellParty(y.id, `${p.name} is back`, 'good', p); },
  partyNote(p) { return p.party ? { id: p.party, lead: this.clubOf(p.party, chOf(p).id).lead, at: Date.now() } : null; },
  endParty(id, L) { this.clubs.delete(id); (this.partyOver ||= new Set()).add(id); if (this.partyOver.size > 500) this.partyOver.delete(this.partyOver.values().next().value); for (const q of L) { q.party = null; chOf(q).pty = null; q.mustSave = 1; this.toast(q, 'The party has broken up'); } },
  /** The roster when it changes, and how everybody is doing five times a second while that does. */
  tickParties(now) {
    if (!now && this.tick % 6) return; const by = new Map(); for (const p of this.players.values()) if (p.party) by.has(p.party) ? by.get(p.party).push(p) : by.set(p.party, [p]); else if (p.ptk) { p.ptk = p.pvk = null; p.send({ t: 'party', R: null }); }
    for (const [id, C] of this.clubs || []) { const L = by.get(id) || []; for (const [k, g] of C.gone) if (g.till < Date.now()) { C.gone.delete(k); this.tellParty(id, `${g.n} is no longer in the party`); } if (!L.length && !C.gone.size) { this.clubs.delete(id); continue; } if (L.length && L.length + C.gone.size < 2 && (this.tick > C.wait || C.met)) { this.endParty(id, L); for (const q of L) if (q.ptk) { q.ptk = q.pvk = null; q.send({ t: 'party', R: null }); } by.delete(id); } }
    for (const [id, L] of by) { if (L.length > 1 && this.clubOf(id).seat.length > 1) this.clubOf(id).met = 1;
      const C = this.clubOf(id, chOf(L[0]).id); if (!L.some(p => chOf(p).id === C.lead) && !C.gone.has(C.lead)) C.lead = chOf(L[0]).id;
      const R = L.map(p => ({ i: p.id, n: p.name, l: p.lvl, p: p.path, r: ranksOf(this.pack, chOf(p))[chOf(p).rank], lead: chOf(p).id === C.lead ? 1 : 0, off: p.linger ? 1 : 0, app: p.app })).concat([...C.gone].map(([k, g]) => ({ i: 0, n: g.n, l: g.l, p: g.p, r: '', lead: k === C.lead ? 1 : 0, off: 1, app: g.app, k }))); /* everybody keeps the place, and so the colour, they came in with */ L.forEach((p, i) => { R[i].k = chOf(p).id; }); C.seat = C.seat.filter(k => R.some(q => q.k === k)); for (const q of R) if (!C.seat.includes(q.k)) C.seat.push(q.k); if (C.seat[0] !== C.lead && !C.met) C.seat = [C.lead, ...C.seat.filter(k => k !== C.lead)]; R.sort((a, b) => C.seat.indexOf(a.k) - C.seat.indexOf(b.k)); for (const q of R) delete q.k;
      const V = L.map(p => [p.id, Math.round(p.hp / p.maxHp * 100), p.maxCe ? Math.round(p.ce / p.maxCe * 100) : -1, p.dead ? 3 : p.down ? 2 : p.combatT > this.tick - 90 ? 1 : 0, p.zone, Math.round(p.x), Math.round(p.y)]), pvk = V.join('|');
      for (const p of L) { const was = p.pst || 0, is = p.down ? 1 : 0; p.pst = is; if (is && !was) this.tellParty(id, `${p.name} is down`, 'bad', p); }
      const ptk = R.map(q => [q.i, q.n, q.l, q.r, q.lead, q.off].join()).join('|'); for (const p of L) { if (p.ptk !== ptk || L.some((q, i) => p.pap?.[i] !== q.app)) { p.ptk = ptk; p.pap = L.map(q => q.app); p.pvk = null; p.send({ t: 'party', R, max: PARTY.max }); } if (p.pvk !== pvk) { p.pvk = pvk; p.send({ t: 'pv', V }); } }
    }
  },
};
