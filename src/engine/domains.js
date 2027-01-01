// Domains. Somebody's inner world, built around whoever is standing close enough, and shut. Inside there is nothing but that world: the street is gone,
// its walls with it, and there is more room than there has any right to be. Outside there is a black ball. Neither side sees or touches the other until it
// is broken, forced, or simply over. One kind has no walls at all: it is painted straight onto the world, and everybody can see it.
import { clamp, dist } from './util.js'; import { TICK } from './rules.js'; import { hurtMods } from './body.js'; import { has } from './combat.js'; import { HORRORS } from './horrors.js';
/** How much bigger it is inside, how flat the floor looks in there (f) and out here (g), and how close to the ball counts as touching it. */
export const ROOM = { k: 1.75, min: 260, max: 350, f: .6, g: .8, touch: 30 };
/** The wall: how much it takes, how little it gives from within, how long it takes to push through, and how strong somebody has to be for that. */
export const SHELL = { base: 320, lvl: 42, inside: .1, force: 42, need: .82, cost: .12 };
/** Two in one place: a difference this large ends it at once, and otherwise how fast the better one wins. */
export const CLASH = { crush: 18, ref: .00024, hurt: 1.5, sec: 11, even: .22 };
export const domains = {
  // ---- spaces
  roomBy(id) { if (!id) return null; for (const d of this.domains) if (d.id === id && !d.dead && !d.open) return d; return null; },
  roomOf(e) { if (!e?.domIn) return null; const d = this.roomBy(e.domIn); if (!d || d.zone !== e.zone) { e.domIn = undefined; return null; } return d; },
  /** Everything asked of the world from here on is asked from inside that room, or from outside all of them. */
  enterRoom(d) { const o = this.room; if (o === d) return; if (o) this.zones[o.zone].room = null; this.room = d || null; if (d) this.zones[d.zone].room = d; },
  inRoom(d, f) { const o = this.room; this.enterRoom(d && !d.dead ? d : null); try { return f(); } finally { this.enterRoom(o && !o.dead ? o : null); } },
  sameSpace: (a, b) => (a.domIn || 0) === (b.domIn || 0),
  /** Where a domain takes effect: its own room, the room it was opened in, or wherever the one holding it stands. */
  spaceOf(d) { return d.in || (d.open ? this.ents.get(d.own)?.domIn || 0 : d.id); },
  within(d, x, y, k = 1) { return Math.hypot(x - d.x, (y - d.y) / ROOM.f) <= d.R * k; },
  isInside(e, d) { return e.zone === d.zone && ((e.domIn || 0) === this.spaceOf(d)) && (!d.open || Math.hypot(e.x - d.x, e.y - d.y) <= d.r || !!e.domIn); },
  /** The closed one somebody outside is standing against. */
  shellNear(e, reach = ROOM.touch) { if (e.domIn) return null; let b = null, bd = 1e9; for (const d of this.domains) { if (d.open || d.in || d.dead || d.zone !== e.zone) continue; const q = Math.hypot(e.x - d.x, (e.y - d.y) / ROOM.g) - d.r; if (q < reach && q < bd) { bd = q; b = d; } } return b; },
  // ---- opening
  openDomain(e) {
    const mine = this.domains.find(d => d.own === e.id && !d.dead); if (mine && e.kind === 'p') { if (mine.t > 20) this.endDomain(mine); return true; }
    const T = e.techDef, D = T?.domain; if (!D) return this.deny(e, T ? 'This technique has no domain. Nobody who had it ever opened one' : 'You have no technique to expand'); if (e.kind === 'p') { if (!e.d.U.has('domain')) return this.deny(e, this.howTo(e, 'domain.inc')); const hm = hurtMods(e.body, e.lost); if (hm.s.head === 2) return this.deny(e, 'You cannot hold a shape in your head right now'); if ((hm.noL || hm.noR) && !e.d.U.has('oneHand')) return this.deny(e, 'You need both hands to make the sign'); if (e.d.U.has('vow:nodomain')) return this.deny(e, 'Your vow forbids it'); } if (!this.able(e, e.d?.U.has('oneHand') ? 'h' : 'hh')) return this.deny(e, 'You need a hand to make the sign'); if (!this.canAct(e) || has(e, 'burnout') || (e.cds.domain || 0) > this.tick) return this.deny(e, has(e, 'burnout') ? 'Technique burnout' : (e.cds.domain || 0) > this.tick ? 'You cannot expand again yet' : null);
    { const R = this.roomOf(e), o = R && this.ents.get(R.own); if (o && o !== e && this.isAlly(e, o)) return this.deny(e, 'You are standing in a friend\'s already'); }
    const cost = D.cost * (e.d ? (.45 + .55 * e.d.cost) * (1 - (e.d.M.domCost || 0)) : 0); if (e.maxCe && e.ce < cost) return this.deny(e, 'Not enough energy'); if (e.maxCe) e.ce -= cost; e.cds.domain = this.tick + 100 * TICK; const w = Math.round(D.cast * (1 - (e.d?.M.domCast || 0))); e.act = { kind: 'S', t: 0, w, end: w + 10, ang: e.face || 0, anim: 'sign', sk: { id: 'domain', name: D.name, do: [{ k: 'domain' }], c: T.c } }; this.fx(e, { e: 'domcast', id: e.id, n: D.name, c: T.c, w, th: D.theme, c2: T.c2 }, 900); e.act.sk.do = []; this.later(w, () => { if (!e.dead && e.act?.sk?.id === 'domain') this.raiseDomain(e, D, T); }); return true;
  },
  raiseDomain(e, D, T) {
    const full = e.kind !== 'p' || e.d.U.has('domainFull'), ref = (e.d ? e.d.refine : e.tier * 9) * (full ? 1 : .6), r = D.r * (full ? 1 : .7), d = { id: this.nid++, zone: e.zone, own: e.id, x: e.x, y: e.y, r, R: clamp(r * ROOM.k, ROOM.min, ROOM.max), t: 0, dur: Math.round(D.dur * TICK * (full ? 1 : .55) * (1 + (e.d?.M.domDur || 0))), D, theme: D.theme, c: T.c, c2: T.c2, full, ref, open: D.open ? 1 : 0, name: D.name, tech: T.id, seed: this.tick % 997 };
    d.max = d.hp = (SHELL.base + (e.lvl || 1) * SHELL.lvl) * (.6 + ref * .011) * (full ? 1 : .5); this.count(e, 'domain'); let R = this.roomOf(e);
    /* against somebody's wall: the surest way through one is another one */ if (!R && !d.open) { const S = this.shellNear(e, d.r * .55), o = S && this.ents.get(S.own); if (S && o && !this.isAlly(e, o)) { this.letIn(e, S); this.hitShell(S, S.max * .2, e); R = S.dead ? null : S; } }
    if (R) { d.in = R.id; d.x = R.x; d.y = R.y; d.r = R.r; d.R = R.R; const k = d.ref - R.ref; this.fx(e, { e: 'domain', x: e.x, y: e.y, r: 90, n: D.name, c: T.c, in: 1 }, 900); if (k <= -CLASH.crush) { this.toast(e, 'Your domain is overwritten.', 'bad'); this.addStatus(e, 'burnout', 18 * (1 - (e.d?.M.burnout || 0))); return; } this.domains.push(d); if (k >= CLASH.crush) { this.toast(e, 'Theirs comes apart at the first touch of yours.', 'good'); this.yieldTo(R, d); } else for (const q of [e, this.ents.get(R.own)]) this.toast(q, 'Two domains in one place. Only one of them can stay.', 'quest'); return; }
    this.domains.push(d); this.fx(e, { e: 'domain', x: d.x, y: d.y, r: d.r, n: D.name, c: T.c, open: d.open, D: -1 }, 900); if (!d.open) this.seal(d, e); this.inRoom(d.open ? null : d, () => this.dread(e, d.r + 90, .8));
  },
  /** The walls come up. Whoever is inside them is inside. */
  seal(d, e) {
    const L = []; this.allRooms = 1; this.near(d.zone, d.x, d.y, d.r, q => { if (q.kind === 'o' || q.kind === 'b' || q.gone || q.domIn || !this.caught(e, q)) return; L.push(q); }); this.allRooms = 0; if (!L.includes(e)) L.push(e); for (const q of [...L]) for (const id of [q.hold?.id, q.heldBy, q.cmbBy]) { const o = id && this.ents.get(id); if (o && o.zone === d.zone && !L.includes(o)) L.push(o); } for (const q of L) this.letIn(q, d, 1); /* and from the street, people who were there a second ago are not */ this.inRoom(null, () => this.near(d.zone, d.x, d.y, d.r + 130, q => { if (q.kind === 'c' && !q.domIn) this.scare(q, d.x, d.y, 1, 4 + Math.random() * 14 | 0); }));
  },
  caught(o, q) { if (q === o || q.kind === 'c' || this.isAlly(o, q) || q.kind === 'm') return !(o.duel && q.kind !== 'p'); return this.canHurt(o, q) || this.canHurt(q, o); },
  letIn(q, d, born) { if (q.drive) this.leaveCar(q); const k = d.R / d.r, a = Math.atan2(q.y - d.y, q.x - d.x); if (born) { q.x = d.x + (q.x - d.x) * k; q.y = d.y + (q.y - d.y) * k * ROOM.f / ROOM.g; } else { q.x = d.x + Math.cos(a) * d.R * .86; q.y = d.y + Math.sin(a) * d.R * .86 * ROOM.f; } q.domIn = d.id; this.keepIn(q, d); q.vx = q.vy = 0; q.warp = (q.warp || 0) + 1; q.fly &&= q.flyOn ? q.fly : q.fly; if (q.sw || q.wade) { q.sw = 0; q.wade = null; if (q.z < 0) q.z = 0; } if (q.kind === 'p') { q.route = null; } },
  keepIn(q, d) { const u = (q.x - d.x) / d.R, v = (q.y - d.y) / (d.R * ROOM.f), l = Math.hypot(u, v); if (l > .97) { q.x = d.x + u / l * d.R * .965; q.y = d.y + v / l * d.R * ROOM.f * .965; return true; } return false; },
  // ---- while it stands
  tickDomains() {
    const T = this.tick; for (const d of this.domains) { if (d.dead) continue; const o = this.ents.get(d.own); if (!o || o.dead || o.down || o.zone !== d.zone || o.wiped) { this.endDomain(d); continue; } d.t++; if (d.in && !this.roomBy(d.in)) { this.endDomain(d); continue; } const S = this.spaceOf(d), base = !d.open && !d.in;
      if (base) { this.allRooms = 1; this.near(d.zone, d.x, d.y, Math.max(d.R, d.r) + 40, q => { if (q.domIn === d.id) { this.keepIn(q, d); return; } if (q.domIn || q.kind === 'o' || q.kind === 'b' || q.fly && q.kind === 'p' && false) return; /* from outside it is as solid as a house */ const u = q.x - d.x, v = (q.y - d.y) / ROOM.g, l = Math.hypot(u, v); if (l < d.r + 5) { const k = (d.r + 6) / Math.max(1, l), a = l < 1 ? 0 : Math.atan2(v, u); q.x = d.x + Math.cos(a) * l * k; q.y = d.y + Math.sin(a) * l * k * ROOM.g; if (l < d.r * .7) q.warp = (q.warp || 0) + 1; } }); this.allRooms = 0; this.parted(d); if (T % 30 === 0) this.comrades(d); }
      const L = this.domains.filter(q => q !== d && !q.dead && this.spaceOf(q) === S && (S || Math.hypot(q.x - d.x, q.y - d.y) < q.r + d.r * .5)); d.clash = L[0]?.id || 0; if (L[0] && d.id < L[0].id) this.tussle(d, L[0]); if (d.dead) continue; if (!L[0]) { d.tug = 0; d.tugT = 0; }
      this.inRoom(this.roomBy(S), () => this.sureHit(d, o)); if (d.open && d.t % d.D.every === 0) this.razing(d, o);
      if (T % 15 === 0 && this.isInside(o, d)) o.st.might = Math.max(o.st.might || 0, 16); if (d.t >= d.dur) this.endDomain(d); }
    this.domains = this.domains.filter(d => !d.dead);
  },
  /** Traffic stops for it, and whatever was driving where it came down is not there any more. */
  parted(d) { if (d.zone !== 'world') return; for (const c of this.cars || []) { if (c.gone || c.fly || c.zone !== d.zone) continue; const u = c.x - d.x, v = (c.y - d.y) / ROOM.g, l = Math.hypot(u, v); if (l > d.r + 26) continue; if (!c.by && l < d.r - 4) { c.gone = 1; continue; } const a = Math.atan2(v, u), k = d.r + 26; if (c.by && Math.abs(c.sp) > 120) this.hitShell(d, Math.abs(c.sp) * .3, this.ents.get(c.by)); c.sp = 0; c.x = d.x + Math.cos(a) * k; c.y = d.y + Math.sin(a) * k * ROOM.g; } },
  /** What it does to everybody in it, without ever missing. */
  sureHit(d, o) {
    if (!d.full || d.clash || d.t % d.D.every || d.t <= 8) return; const S = this.spaceOf(d), all = f => this.near(d.zone, d.x, d.y, S ? 700 : d.r, q => { if (this.canHurt(o, q)) f(q); });
    for (const s of d.D.do) if (s.k === 'burst') all(q => { if (q.simple || q.d?.U.has('noSureHit')) { if (q.simple) q.simpleT -= 5; return; } const amp = (q.amp ? .35 : 1) * (o.kind !== 'p' && q.kind === 'p' ? .42 : 1); this.hit(o, q, { dmg: s.dmg * amp, st: q.amp ? null : s.st, sure: 1, soul: s.soul, sever: s.sever, drain: s.drain, mark: s.mark, c: s.c, tech: d.tech, knock: s.knock, sk: { id: 'domain', tech: d.tech, do: [s], name: d.name }, part: s }); if (s.kill && !q.amp && !q.dead) { const k = this.unmakeOdds(o, q, s.kill); if (Math.random() < k) this.unmake(o, q, s); } });
      else if (HORRORS.has(s.k)) { const L = []; all(q => { if (!q.box && !q.asked && !q.simple) L.push(q); }); const q = L[Math.random() * L.length | 0]; if (q) this.step(o, s, { ang: o.face || 0, tx: q.x, ty: q.y }, { id: 'domain', name: d.name, tech: d.tech, c: d.c }); } else if (s.k === 'summon' || s.k === 'shuffle' || s.k === 'release') this.step(o, s, { ang: o.face || 0 }, { id: 'domain', name: d.name, tech: d.tech, c: d.c });
  },
  /** The one without walls cuts whatever stands in it: houses, trees, and other people's walls from the outside. */
  razing(d, o) { if (this.spaceOf(d) || d.clash) return; for (let i = 0; i < 3; i++) { const a = Math.random() * 6.283, l = Math.sqrt(Math.random()) * d.r; this.smash(d.zone, d.x + Math.cos(a) * l, d.y + Math.sin(a) * l, 9 + (o.tier || 1) * 3, 15, a); } for (const q of this.domains) if (!q.open && !q.in && !q.dead && q.zone === d.zone && Math.hypot(q.x - d.x, q.y - d.y) < d.r + q.r) this.hitShell(q, q.max * .05, o); },
  /** Two people insisting on two different worlds. The more refined one wins ground, and so does whoever lands the blows. */
  tussle(a, b) {
    const A = this.ents.get(a.own), B = this.ents.get(b.own); if (!A || !B) return; a.tugT = (a.tugT || 0) + 1; const loss = (d, o) => { const h = o.hp / o.maxHp, l = d.lastH === undefined ? 0 : Math.max(0, d.lastH - h); d.lastH = h; return l; }; a.tug = clamp((a.tug || 0) + (a.ref - b.ref) * CLASH.ref + (loss(b, B) - loss(a, A)) * CLASH.hurt, -1, 1); b.tug = -a.tug; if (a.tugT % 24 === 1) this.fx(A, { e: 'clash', x: a.x, y: a.y, D: this.spaceOf(a) }, 900);
    if (a.tug >= 1) return this.yieldTo(b, a); if (a.tug <= -1) return this.yieldTo(a, b); if (a.tugT > CLASH.sec * TICK) { if (Math.abs(a.tug) > CLASH.even) return a.tug > 0 ? this.yieldTo(b, a) : this.yieldTo(a, b); this.fx(A, { e: 'clash', x: a.x, y: a.y, D: -1 }, 900); this.breakDomain(a, B); this.breakDomain(b, A); }
  },
  /** One gives way to the other. If it was the one whose walls these are, they belong to the winner now, or there are none any more. */
  yieldTo(loser, winner) {
    const o = this.ents.get(loser.own), w = this.ents.get(winner.own); if (!loser.in && !loser.open && winner.in === loser.id) { winner.in = 0; winner.x = loser.x; winner.y = loser.y; winner.r = loser.r; winner.R = loser.R; winner.hp = Math.min(winner.hp, winner.max); loser.dead = 1; for (const q of this.domains) if (q.in === loser.id) q.in = winner.id; for (const q of this.inZone(loser.zone)) if (q.domIn === loser.id) q.domIn = winner.id; if (this.room === loser) this.enterRoom(winner); this.fx({ zone: loser.zone, x: loser.x, y: loser.y }, { e: 'domturn', x: loser.x, y: loser.y, R: loser.R, th: loser.theme, c: loser.c, D: winner.id }, 900); this.spend(o, 1); } else this.breakDomain(loser, w); winner.tug = 0; winner.clash = 0; winner.tugT = 0;
  },
  // ---- the wall
  hitShell(d, n, by, x, y, inside) {
    if (d.dead || d.open || d.in || d.t < 6 || !(n > 0)) return false; const o = this.ents.get(d.own); if (by && o && (by === o || this.isAlly(by, o))) return false; d.hp -= n * (inside ? SHELL.inside : 1); if (!(d.fxT > this.tick - 4)) { d.fxT = this.tick; const a = by ? Math.atan2((by.y - d.y) / ROOM.g, by.x - d.x) : 0; this.fx({ zone: d.zone, x: d.x, y: d.y }, { e: 'shell', id: d.id, x: Math.round(x ?? d.x + Math.cos(a) * d.r), y: Math.round(y ?? d.y + Math.sin(a) * d.r * ROOM.g), a: Math.round(a * 100) / 100, k: Math.round((1 - Math.max(0, d.hp) / d.max) * 100) / 100, D: -1 }, 900); } if (d.hp <= 0) { if (by?.kind === 'p') this.count(by, 'shells'); this.breakDomain(d, by); } return true;
  },
  /** Anything thrown at somebody else's sealed world lands on the outside of it; anything let loose in it, on the inside. */
  atShell(e, s, a) {
    if (!this.domains.length || !(s.dmg > 0)) return; const dm = s.dmg * ((s.phys ? e.phys : e.tech) || 8) * (e.reinf ? 1.15 : 1), R = this.roomOf(e); if (R) { const far = s.at === 'aim' ? 1 : (s.r || s.rng || 40) / R.R; if (Math.hypot(e.x - R.x, (e.y - R.y) / ROOM.f) / R.R + Math.min(.5, far) > .9) this.hitShell(R, dm, e, undefined, undefined, 1); return; }
    const reach = (s.k === 'proj' || s.k === 'beam' ? 0 : s.at === 'aim' ? Math.min(s.rng || 120, a?.tx !== undefined ? Math.hypot(a.tx - e.x, a.ty - e.y) : 120) : 0) + (s.r || s.len || 34), S = this.shellNear(e, Math.min(260, reach)); if (S && s.k !== 'proj' && Math.cos((a?.ang ?? e.face ?? 0) - Math.atan2(S.y - e.y, S.x - e.x)) > (s.k === 'burst' || s.k === 'zone' ? -2 : .1)) this.hitShell(S, dm, e);
  },
  /** Those who came for somebody in there do not stand about. */
  comrades(d) { this.allRooms = 1; this.near(d.zone, d.x, d.y, d.r + 110, q => { if (q.domIn || q.kind !== 'm' && q.kind !== 'n' || q.dead || q.act || q.stagger > 0) return; const w = this.ents.get(q.hunter || q.ally || q.owner || 0); if (!w || w.domIn !== d.id || w.id === d.own) return; const a = Math.atan2(d.y - q.y, d.x - q.x); if (this.shellNear(q, 24)) { q.face = a; this.setDir(q, a); this.attack(q, 'L', a); this.hitShell(d, (q.phys || 8) * 1.3, q); } else this.go(q, a, 1); }); this.allRooms = 0; },
  /** Shoulder first, through somebody else's wall. */
  forceIn(p, d) { if (p.channel || !this.canAct(p)) return false; const o = this.ents.get(d.own); if (o && this.isAlly(p, o)) { this.letIn(p, d); return true; } p.channel = { k: 'force', id: d.id, t: 0, anim: 'push' }; p.face = Math.atan2(d.y - p.y, d.x - p.x); this.setDir(p, p.face); return true; },
  canForce(p, d) { const o = this.ents.get(d.own); return Math.max((p.tier || 1) * 9, p.d?.refine || 0) + (p.amp ? 8 : 0) >= Math.max(d.ref, (o?.tier || 1) * 9) * SHELL.need; },
  tickForce(p, q) { const d = this.roomBy(q.id); if (!d || p.domIn || !this.shellNear(p, ROOM.touch + 8)) { p.channel = null; return; } if (q.t % 12 === 0) this.hitShell(d, d.max * .008, p); if (q.t < SHELL.force) return; p.channel = null; if (this.canForce(p, d)) { if (p.maxCe) p.ce = Math.max(0, p.ce - p.maxCe * SHELL.cost); this.hitShell(d, d.max * .1, p); if (d.dead) return; this.letIn(p, d); this.toast(p, `You are inside ${d.name}.`, 'quest'); const o = this.ents.get(d.own); if (o?.kind === 'p') this.toast(o, `${p.name} has forced a way in.`, 'bad'); } else { const a = Math.atan2(p.y - d.y, p.x - d.x); this.knock(p, a, 300); p.stagger = 14; this.toast(p, 'It does not give. You are not strong enough to walk in, but from out here it can still be broken.', 'bad'); } },
  // ---- the end of it
  /** It ran its course, or the one holding it let go or fell: it thins out and is gone. */
  endDomain(d) { if (d.dead) return; this.close(d, 'dissolve'); this.spend(this.ents.get(d.own), 0); },
  /** Somebody broke it. */
  breakDomain(d, by) { if (d.dead) return; if (!by) return this.endDomain(d); this.close(d, 'shatter'); const o = this.ents.get(d.own); this.spend(o, 1); if (o && !o.dead) o.stagger = Math.max(o.stagger || 0, 30); },
  spend(o, hard) { if (o && !o.dead) this.addStatus(o, 'burnout', (hard ? 20 : 12) * (1 - (o.d?.M.burnout || 0)) * (o.kind === 'p' ? 1 : .5)); },
  close(d, how) {
    d.dead = 1; if (d.in || d.open) { this.fx(this.ents.get(d.own) || { zone: d.zone, x: d.x, y: d.y }, { e: 'domend', x: d.x, y: d.y, r: d.r, R: d.R, c: d.c, th: d.theme, how, open: d.open, in: d.in ? 1 : 0, D: d.in || 0 }, 900); for (const k of this.domains) if (k.clash === d.id) k.clash = 0; return; }
    /* whoever opened another one in here keeps the room */ const heir = this.domains.find(q => q.in === d.id && !q.dead && !q.open); if (heir && how !== 'shatter') { d.dead = 0; return this.yieldTo(d, heir); } for (const q of this.domains) if (q.in === d.id && !q.dead) { q.dead = 1; this.spend(this.ents.get(q.own), 0); }
    if (this.room === d) this.enterRoom(null); const z = this.zones[d.zone], k = d.r / d.R; z.room = null; this.fx({ zone: d.zone, x: d.x, y: d.y }, { e: 'domend', x: d.x, y: d.y, r: d.r, R: d.R, c: d.c, th: d.theme, how, id: d.id, D: -1, seed: d.seed }, 1100); const out = q => { q.domIn = undefined; q.x = d.x + (q.x - d.x) * k; q.y = d.y + (q.y - d.y) * k * ROOM.g / ROOM.f; q.warp = (q.warp || 0) + 1; if (q.kind !== 'o' && !(q.kind === 'p' && q.fly)) this.land(q); }; for (const q of this.inZone(d.zone)) if (q.domIn === d.id) out(q); for (const L of [this.projs, this.areas, this.beams]) for (const q of L) if (q.domIn === d.id) q.dead = 1;
  },
};
