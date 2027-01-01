// Living in somebody else's head. A passenger has a grip on the body: it grows while the host bleeds, kills and leans on
// them, it is spent on small intrusions, and only a strong enough grip can take the whole thing.
import { clamp, dist } from './util.js';
import { TICK } from './rules.js';
import { has } from './combat.js'; import { VESSEL, fitOf, shareOf, strainOf } from './vessel.js';
export const SEIZE = 55;
const AIM = (a, b) => Math.atan2(b.y - a.y, b.x - a.x);
/** cost in grip, seconds between uses */
export const INTRUDE = { mouth: { cost: 0, cd: 0 }, hand: { cost: 14, cd: 10, from: .1 }, dread: { cost: 26, cd: 20, from: .15 }, lend: { cost: 0, cd: 15 }, senses: { cost: 5, cd: 12 }, gulp: { cost: 8, cd: 20 } };
export const mind = {
  grip(S, n) { S.grip = clamp((S.grip || 0) + n, 0, 100); },
  /** Twice a second while the host is driving. */
  tickGrip(p, S) {
    if (S.kind === 'npc' || !S.guestSend && !S.local) return; const c = p.ch, f = p.hp / p.maxHp, k = c.stats.kill || 0; const x = shareOf(S), fit = fitOf(c); let n = .1 + .42 * x + .04 * strainOf(c, S); if (f < .5) n += .3; if (f < .25) n += .8; if (p.blood < 60) n += .2; if (p.combatT > this.tick - 90) n += .14; if (S.kc !== undefined && k > S.kc) n += Math.min(6, (k - S.kc) * 1.6); S.kc = k; if (S.vow) n *= 1.3; n *= VESSEL.grow[fit];
    if (p.channel?.k === 'train' && p.channel.kind === 'meditate' || p.channel?.anim === 'meditate') n = -1.2; const cap = this.gripCap(c, S), need = VESSEL.need[fit]; this.grip(S, n); if (S.grip > cap) S.grip = cap; S.guestSend?.({ t: 'mind', g: Math.round(S.grip * 10) / 10, need: fit === 2 ? 100 : need, fit, x: Math.round(x * 100), un: this.under(p) || this.failing(p) ? 1 : 0, dn: p.down ? 1 : 0, rt: Math.max(0, Math.ceil((S.riseT || 0) - this.time)), has: c.frags?.[S.id] || 0, cap, hp: Math.round(f * 100), bl: Math.round(p.blood), f: p.combatT > this.tick - 90 ? 1 : 0, q: n < 0 ? 1 : 0, cd: Object.fromEntries(Object.keys(INTRUDE).map(i => [i, Math.max(0, Math.ceil(((S.icd?.[i] || 0) - this.tick) / TICK))])) }); if (S.guestSend && S.grip >= need && !S.told) { S.told = 1; S.guestSend({ t: 'toast', s: 'Your grip is strong enough to take the body.', k: 'quest' }); if (Math.random() < .5) p.hostSend({ t: 'toast', s: 'Your hand closes. You did not close it.', k: 'bad' }); } if (S.grip < need - 5) S.told = 0;
  },
  /** How long the body is yours for, given how hard you were holding on. */
  seizeTime: g => Math.round(70 + clamp((g - SEIZE) / (100 - SEIZE), 0, 1) * 230),
  intrude(p, S, k, m) {
    const I = INTRUDE[k], no = s => S.guestSend?.({ t: 'toast', s, k: 'bad' }); if (!I || p.driver !== 'host' || p.down) return; const x = shareOf(S); if (x < (I.from || 0)) return no('There is too little of you in here for that'); if ((S.icd ||= {})[k] > this.tick) return no('Not yet'); if (k === 'gulp' && !(p.ch.frags?.[S.id] > 0)) return no('They are not carrying any of you'); if ((S.grip || 0) < I.cost) return no('Your grip is too weak'); this.grip(S, -I.cost); S.icd[k] = this.tick + I.cd * TICK;
    if (k === 'mouth') { const s = String(m.s || '').slice(0, 90).trim(); if (!s) return; this.fx(p, { e: 'say', id: p.id, s: '« ' + s + ' »', t: 5 }); this.fx(p, { e: 'txt', x: p.x + 8, y: p.y - 30, s: S.name, c: S.vmC === '#17161d' ? '#ff5a6a' : S.vmC }); p.hostSend({ t: 'toast', s: `A mouth opens on your cheek. ${S.name}: ${s}`, k: 'bad' }); }
    else if (k === 'hand') { const t = this.hunt(p, 120) || this.nearestAny(p, 70); if (!t || !this.canAct(p)) { this.grip(S, I.cost); S.icd[k] = 0; return no('Nothing in reach'); } const a = AIM(p, t); p.hostSend({ t: 'toast', s: 'Your arm moves on its own.', k: 'bad' }); p.combo = 3; p.comboT = this.tick; this.attack(p, 'H', a, dist(p, t) > 40 ? 'f' : ''); if (p.act) p.act.bonus = 1.2 + .8 * x; }
    else if (k === 'gulp') this.gulp(p, S);
    else if (k === 'dread') { const t0 = p.tier; p.tier = t0 + (S.tier - t0) * this.eff(S); p.flareT = this.tick + 60; this.dread(p, 110 + 190 * x, .6 + .5 * x); p.tier = t0; p.hostSend({ t: 'toast', s: `${S.name} lets them feel it.`, k: 'bad' }); }
    else if (k === 'lend') { this.addStatus(p, 'might', 6 + 12 * x); this.addStatus(p, 'regen', 3 + 6 * x); this.grip(S, 10); p.hostSend({ t: 'toast', s: `${S.name} lends you strength. It is not free.`, k: 'good' }); }
    else if (k === 'senses') { const L = []; for (const e of this.inZone(p.zone)) if (e.kind !== 'o' && e !== p && dist(e, p) < 900 && (e.boss || e.elite)) L.push([Math.round(e.x), Math.round(e.y), e.name, Math.round((e.tier || 1) * 10) / 10]); S.guestSend?.({ t: 'sense', L: L.slice(0, 8) }); }
  },
  nearestAny(p, r) { let b = null, d = r; this.near(p.zone, p.x, p.y, r, o => { if (o !== p && o.kind !== 'o' && !o.dead && o.kind !== 'c' && this.canHurt(p, o)) { const q = dist(p, o); if (q < d) { d = q; b = o; } } }); return b; },
};
export { has };
