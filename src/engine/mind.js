// Living in somebody else's head. A passenger has a grip on the body: it grows while the host bleeds, kills and leans on
// them, it is spent on small intrusions, and only a strong enough grip can take the whole thing.
import { clamp, dist } from './util.js';
import { TICK } from './rules.js';
import { TS } from './world.js';
import { has } from './combat.js';
import { randomAppearance } from './appearance.js';
export const SEIZE = 55;
const AIM = (a, b) => Math.atan2(b.y - a.y, b.x - a.x);
/** cost in grip, seconds between uses */
export const INTRUDE = { mouth: { cost: 3, cd: 4 }, hand: { cost: 14, cd: 10 }, dread: { cost: 26, cd: 40 }, lend: { cost: 0, cd: 120 }, senses: { cost: 5, cd: 12 } };
const NAMES = ['Haru', 'Sota', 'Mio', 'Ren', 'Kaede', 'Itsuki', 'Aoi', 'Tamaki', 'Shin', 'Yori'];
export const mind = {
  grip(S, n) { S.grip = clamp((S.grip || 0) + n, 0, 100); },
  /** Twice a second while the host is driving. */
  tickGrip(p, S) {
    if (S.kind === 'npc' || !S.guestSend && !S.local) return; const c = p.ch, f = p.hp / p.maxHp, k = c.stats.kill || 0; let n = .16 + .34 * S.eaten / S.total; if (f < .5) n += .3; if (f < .25) n += .8; if (p.blood < 60) n += .2; if (p.combatT > this.tick - 90) n += .14; if (S.kc !== undefined && k > S.kc) n += Math.min(6, (k - S.kc) * 1.6); S.kc = k; if (S.vow) n *= 1.3;
    if (p.channel?.k === 'train' && p.channel.kind === 'meditate' || p.channel?.anim === 'meditate') n = -1.2; const cap = c.cage && !S.vow ? 45 : 100; this.grip(S, n); if (S.grip > cap) S.grip = cap; S.guestSend?.({ t: 'mind', g: Math.round(S.grip * 10) / 10, need: SEIZE, cap, hp: Math.round(f * 100), bl: Math.round(p.blood), f: p.combatT > this.tick - 90 ? 1 : 0, q: n < 0 ? 1 : 0, cd: Object.fromEntries(Object.keys(INTRUDE).map(i => [i, Math.max(0, Math.ceil(((S.icd?.[i] || 0) - this.tick) / TICK))])) }); if (S.guestSend && S.grip >= SEIZE && !S.told) { S.told = 1; S.guestSend({ t: 'toast', s: 'Your grip is strong enough to take the body.', k: 'quest' }); if (Math.random() < .5) p.hostSend({ t: 'toast', s: 'Your hand closes. You did not close it.', k: 'bad' }); } if (S.grip < SEIZE - 5) S.told = 0;
  },
  /** How long the body is yours for, given how hard you were holding on. */
  seizeTime: g => Math.round(70 + clamp((g - SEIZE) / (100 - SEIZE), 0, 1) * 230),
  intrude(p, S, k, m) {
    const I = INTRUDE[k], no = s => S.guestSend?.({ t: 'toast', s, k: 'bad' }); if (!I || p.driver !== 'host' || p.down) return; if ((S.icd ||= {})[k] > this.tick) return no('Not yet'); if ((S.grip || 0) < I.cost) return no('Your grip is too weak'); this.grip(S, -I.cost); S.icd[k] = this.tick + I.cd * TICK;
    if (k === 'mouth') { const s = String(m.s || '').slice(0, 90).trim(); if (!s) return; this.fx(p, { e: 'say', id: p.id, s: '« ' + s + ' »', t: 5 }); this.fx(p, { e: 'txt', x: p.x + 8, y: p.y - 30, s: S.name, c: S.vmC === '#17161d' ? '#ff5a6a' : S.vmC }); p.hostSend({ t: 'toast', s: `A mouth opens on your cheek. ${S.name}: ${s}`, k: 'bad' }); }
    else if (k === 'hand') { const t = this.hunt(p, 120) || this.nearestAny(p, 70); if (!t || !this.canAct(p)) { this.grip(S, I.cost); S.icd[k] = 0; return no('Nothing in reach'); } const a = AIM(p, t); p.hostSend({ t: 'toast', s: 'Your arm moves on its own.', k: 'bad' }); p.combo = 3; p.comboT = this.tick; this.attack(p, 'H', a, dist(p, t) > 40 ? 'f' : ''); if (p.act) p.act.bonus = 1.8; }
    else if (k === 'dread') { const t0 = p.tier; p.tier = S.tier; p.flareT = this.tick + 60; this.dread(p, 240, 1); p.tier = t0; p.hostSend({ t: 'toast', s: `${S.name} lets them feel it.`, k: 'bad' }); }
    else if (k === 'lend') { this.addStatus(p, 'might', 14); this.addStatus(p, 'regen', 7); this.grip(S, 10); p.hostSend({ t: 'toast', s: `${S.name} lends you strength. It is not free.`, k: 'good' }); }
    else if (k === 'senses') { const L = []; for (const e of this.inZone(p.zone)) if (e.kind !== 'o' && e !== p && dist(e, p) < 900 && (e.boss || e.elite)) L.push([Math.round(e.x), Math.round(e.y), e.name, Math.round((e.tier || 1) * 10) / 10]); S.guestSend?.({ t: 'sense', L: L.slice(0, 8) }); }
  },
  nearestAny(p, r) { let b = null, d = r; this.near(p.zone, p.x, p.y, r, o => { if (o !== p && o.kind !== 'o' && !o.dead && o.kind !== 'c' && this.canHurt(p, o)) { const q = dist(p, o); if (q < d) { d = q; b = o; } } }); return b; },
  strangerLook: () => ({ ...randomAppearance(Math.random() * 1e9 | 0), hat: 0, fw: 0, bk: 0, mark: 0 }),
  // ---- strangers: when no player carries you, somebody else will do
  /** Puts a sealed player inside an ordinary person who found a piece. Losing them scatters you again; it does not end you. */
  findStranger(S) {
    if (!S || S.dead || S.host || S.kind !== 'player') return null; if (!this.pieces(S)) return null; const f = S.loose.shift(), o = f && this.ents.get(f.eid); if (!f) S.hid--; if (o) o.gone = 1; const tech = Object.values(this.pack.techniques).filter(t => t.paths.includes('guardian') && t.rar < 3), T = tech[Math.random() * tech.length | 0], lvl = clamp(Math.round((S.ch.lvl || 30) * .55), 10, 32), c = this.newChar({ name: NAMES[Math.random() * NAMES.length | 0], path: 'guardian', app: this.strangerLook() }); c.tech = T.id; c.trait = 'none'; c.awake = 1; c.nodes = {}; c.bar = c.bar.map(() => null); c.lvl = lvl; c.rank = Math.min(3, lvl / 9 | 0); for (const k in c.attr) c.attr[k] = 8 + Math.round(lvl * .75); for (const s of T.skills) if (s.lv <= lvl) { c.nodes['tech.' + s.id] = 1; if (!c.bar.includes(s.id)) { const i = c.bar.indexOf(null); if (i >= 0) c.bar[i] = s.id; } } for (const n of this.moveNodes()) if (n.lv <= lvl) c.nodes[n.id] = 1;
    const m = this.zones.world.freeNear(f.x / TS | 0, f.y / TS | 0, 8); c.pos = { zone: 'world', x: m.x, y: m.y }; c.soul = S.id; c.cage = 0; c.bot = 1; S.host = c.id; S.hostName = c.name; S.vow = null; S.eaten = Math.max(1, S.eaten + 1); S.cd = 0; S.grip = 12; S.bot = 1; const p = this.join(c, () => {}); if (!p) return null; p.bot = 1; p.hostSend = () => {}; this.soulsDirty = 1; return p;
  },
  /** A stranger's body is gone, or its passenger has left. */
  dropStranger(p, dead) { const c = p.hostCh || p.ch, S = this.souls[c.soul]; if (p.hostCh) this.giveBack(p, 1); c.soul = null; if (S) { const g = S.guestSend, d = S.guestDone; S.host = S.hostName = null; S.bot = 0; S.guestSend = null; S.grip = 0; const n = S.eaten; S.eaten = 0; this.scatter(S, n); if (g && dead) { g({ t: 'toast', s: `${c.name} is dead. You are scattered again.`, k: 'bad' }); this.joinGuest(S, g, d); } } p.wiped = 1; p.gone = 1; this.players.delete(p.id); this.ents.delete(p.id); this.soulsDirty = 1; },
  /** An ordinary person getting on with a dangerous life, unaware of being watched. */
  tickBot(p) {
    const T = this.tick, S = this.soulOf(p); if (!S?.guestSend && T % 30 === 0 && !(S?.wait)) return this.dropStranger(p, 0); if (p.driver !== 'host') { if (p.mg) { const M = p.mg; if (T >= M.t0 && !M.lock && Math.abs(this.mgPos(M, T) - M.at) < M.w * .4 && Math.random() < .5) this.mgStrike(p); } else if (T % 90 === 0 && Math.random() < .12) this.startReclaim(p); return; }
    let t = this.ents.get(p.tgt); if (!t || t.dead || t.zone !== p.zone || !this.canHurt(p, t) || dist(p, t) > 340 || T % 60 === 0) { t = this.hunt(p, 230); if (t && t.tier > p.tier + 2) t = null; p.tgt = t?.id || 0; } const low = p.hp < p.maxHp * .3; if (T % 240 === 0 && Math.random() < .5) this.botThink(p, S, t, low);
    if (!t || low) { p.in.guard = false; if (low && t) { const a = AIM(t, p); p.in = { mx: Math.cos(a), my: Math.sin(a), run: true }; return; } if (low) { p.in = { mx: 0, my: 0 }; return; } if (!p.goal || dist(p, p.goal) < 60 || T > p.goalT) { const L = this.pack.world.landmarks.map(l => this.marks[l.id]).filter(m => m && m.zone === 'world' && Math.hypot(m.x - p.x, m.y - p.y) < 2600), g = L[Math.random() * L.length | 0] || { x: p.x + 300, y: p.y }; p.goal = { x: g.x, y: g.y }; p.goalT = T + 2400; p.route = null; } p.bump = p.bump || 0; const o = { mx: 0, my: 0 }; const keep = { mx: p.mx, my: p.my }; this.steer(p, p.goal.x, p.goal.y, .8); o.mx = p.mx; o.my = p.my; p.mx = keep.mx; p.my = keep.my; p.in = { ...o, run: false }; return; }
    this.drive(p);
  },
  botThink(p, S, t, low) { const L = low ? ['Not like this. Not like this.', 'Breathe. Breathe. Where is it?', 'I should have stayed home.'] : t ? ['One more. Just one more.', 'Left side is open.', 'Do not think about it. Hit it.'] : ['Why do I keep dreaming about teeth?', 'Someone is standing behind me. There is nobody behind me.', 'I should eat something. I am not hungry. When was I last hungry?', 'My hand did that on its own again.', 'If I tell anyone, they will kill me.']; S?.guestSend?.({ t: 'thought', s: L[Math.random() * L.length | 0], n: p.name }); },
};
export { has };
