// How seriously the people in charge are taking you. Bodies are counted, a grade is declared, and the answer matches it.
import { TS } from './world.js';
import { clamp, dist } from './util.js';
import { TICK } from './rules.js';
/** Score needed for each level, and what the levels are called unless a pack has its own words. */
export const THREAT = [0, 6, 13, 24, 38, 58], PREY = THREAT[1];
const NAMES = ['Unnoticed', 'Low', 'Raised', 'Serious', 'Severe', 'Catastrophic'];
export const levelOf = n => { let l = 0; for (let i = 1; i < THREAT.length; i++) if (n >= THREAT[i]) l = i; return l; };
/** Seconds without a victim before the threat starts to fall. */
export const QUIET = 45;
const WAIT = [0, 150, 140, 125, 110, 95];                      // seconds of quiet between one answer and the next
export const threat = {
  threatName(l) { return (this.pack.threat?.names || NAMES)[l]; },
  threatOf: p => levelOf((p.hostCh || p.ch).prey || 0),
  /** Somebody died. In a crowded street, one after another, every one of them weighs more. */
  preyed(p, n) {
    if (p.kind !== 'p') return; const c = p.hostCh || p.ch, T = this.tick, was = levelOf(c.prey || 0), R = this.zones[p.zone]?.regionAt?.(p.x, p.y), town = R?.gen === 'city'; p.spree = (p.spree || []).filter(t => T - t < 120 * TICK); p.spree.push(T); const k = p.spree.length, m = town ? k >= 10 ? 2.2 : k >= 5 ? 1.5 : 1 : 1; c.prey = Math.min(90, (c.prey || 0) + n * m); p.preyT = T; this.blameFor(p); const l = levelOf(c.prey);
    if (!l && c.prey >= PREY * .6 && c.prey - n * m < PREY * .6) this.toast(p, 'People are starting to notice the missing.', 'bad'); if (l > was) this.declare(p, l);
  },
  declare(p, l) {
    const c = p.hostCh || p.ch, N = this.threatName(l), who = c.path === 'spirit' ? `A ${this.pack.terms.spirit}` : 'Somebody'; p.send({ t: 'news', big: 1, k: 'hunt', text: `Threat level: ${N}` }); if (l >= 3) for (const q of this.players.values()) if (q !== p) q.send({ t: 'news', big: l >= 5 ? 1 : 0, k: 'raid', text: l >= 5 ? `${N} threat declared. ${who} is slaughtering people. Everyone who can fight is being called in` : `${who} has been declared a ${N} threat.` });
    if (l >= 4) this.toast(p, 'The streets are being cleared of people. Whoever is coming, it will not be a patrol.', 'bad'); if (l > 1) { p.huntT = Math.min(p.huntT || 0, this.tick); p.huntAt = 0; } this.sheetDirty(p);
  },
  /** Who comes, how many, and how good they are: your own strength first, then what you have done. */
  squadFor(p) { const c = p.hostCh || p.ch, r = clamp(c.rank || 0, 0, 5), l = Math.max(1, this.threatOf(p)), top = Math.max(r, l - 1), G = this.pack.paths.guardian.ranks; return { l, r, top, n: clamp([1, 2, 2, 3, 3, 4][r] + (l > 1 ? 1 : 0) + (l > 3 ? 1 : 0), 1, 6), lvl: Math.max(1, p.lvl + [-1, 0, 0, 1, 1, 2][r] + (l - 1)), tier: p.tier + [-.25, -.15, -.05, 0, .1, .2][r] + (l - 1) * .09, grade: G[Math.min(G.length - 1, [0, 1, 3, 5, 6, 6][top])] }; },
  stalk(p) {
    const c = p.hostCh || p.ch, T = this.tick; if (this.tickSentence(p) || !c.prey) return; this.coolOff(p, c);
    const l = levelOf(c.prey), z = this.zones[p.zone]; if (p.huntAt) { if (T < p.huntAt || p.down || p.dead || p.duel || z.indoor && l < 4) return; p.huntAt = 0; return this.sendHunters(p); }
    if (!l || p.cool || p.duel || p.huntT > T || this.huntersOf(p).length) return; if (!(p.noCall > T) && !p.down && !p.dead && this.callOut(p)) return; if (this.sentTo(p).length) return; const q = this.squadFor(p); p.huntAt = T + (l >= 4 ? 12 : 9) * TICK; p.send({ t: 'news', big: 1, k: 'hunt', text: l >= 5 ? 'They are sending the strongest' : 'You are being hunted' }); this.toast(p, `${q.n === 1 ? 'A sorcerer has' : q.n + ' sorcerers have'} been sent ${c.path === 'spirit' ? 'to exorcise you' : 'to carry out your sentence'}. Threat: ${this.threatName(l)}.`.replace('sorcerer', this.pack.threat?.who || 'sorcerer'), 'bad');
  },
  /** Lie low and the noise dies down: slowly at first sight, steadily after, until nobody is looking at all. Killing again starts it over; so does fighting. */
  coolOff(p, c) {
    const T = this.tick; p.preyT ??= T; const quiet = T - Math.max(p.preyT ?? -1e9, (p.combatT ?? -1e9) + (QUIET - 15) * TICK) > QUIET * TICK && !p.down && !p.dead; if (!quiet) { p.cool = 0; return; } const was = levelOf(c.prey); if (!p.cool) { p.cool = 1; if (was) this.toast(p, 'It has been quiet for a while. They are starting to lose interest.', ''); this.sheetDirty(p); }
    c.prey = Math.max(0, c.prey - (.1 + c.prey * .0022)); /* called twice a second */ const l = levelOf(c.prey); if (l < was) { if (l) this.toast(p, `Threat level lowered: ${this.threatName(l)}.`, 'good'); else { this.toast(p, 'Nobody is looking for you any more.', 'good'); c.prey = Math.min(c.prey, PREY * .5); p.huntAt = 0; p.spree = []; } this.sheetDirty(p); }
  },
  /** How far through the current level it still is, for the meter: 1 just reached, 0 about to drop. */
  threatLeft(p) { const n = (p.hostCh || p.ch).prey || 0, l = levelOf(n); return l ? clamp((n - THREAT[l]) / ((THREAT[l + 1] || 90) - THREAT[l]), 0, 1) : 0; },
  huntersOf(p) { return [...this.ents.values()].filter(e => e.hunter === p.id && !e.dead && !e.gone); },
  sendHunters(p) {
    const q = this.squadFor(p), S = this.pack.mobs.filter(m => m.faction === 'society' && !m.boss && !m.summon).sort((a, b) => a.lvl - b.lvl); if (!S.length) return; const top = Math.round(q.top / 5 * (S.length - 1)), z = this.zones[p.zone], a0 = Math.random() * 6.28, spot = i => { const a = a0 + i * .5, d = z.indoor ? 70 : 230; return z.freeNear((p.x + Math.cos(a) * d) / TS | 0, (p.y + Math.sin(a) * d * .75) / TS | 0, 8); };
    for (let i = 0; i < q.n; i++) { const f = spot(i), M = S[Math.max(0, i ? top - (i & 1) : top)], e = this.spawnMob(M.id, p.zone, f.x, f.y, { lvl: q.lvl, life: 300 * TICK }); if (!e) continue; e.grade = q.grade; this.setPower(e, q.lvl, clamp(q.tier + (i ? 0 : .12), .8, 10), M.hp); e.phys *= M.dmg; e.tech *= M.dmg; e.hp = e.maxHp; this.setOn(e, p); }
    if (q.l >= 4) this.callIn(p, q.l, spot(q.n + 2)); p.huntT = this.tick + WAIT[q.l] * TICK; this.toast(p, 'They have found you.', 'bad');
  },
  /** On a job: nothing else in the world matters to them, and nothing else gets in their way. */
  setOn(e, p) { e.hunter = p.id; e.tgt = p.id; (e.angry ||= new Set()).add(p.id); },
  /** At the top, people with names come themselves. */
  callIn(p, l, f) {
    const busy = id => [...this.ents.values()].some(e => e.responder && !e.gone && this.rootOf(this.npcDef[e.responder]) === id), L = (this.pack.threat?.[l] || []).filter(id => this.npcDef[id] && !busy(id)), N = this.nowInPlace(L[Math.random() * L.length | 0]), id = N?.id; if (!N) return null; this.leavePost(N); const T = N.tech && this.pack.techniques[N.tech], e = this.add({ kind: 'm', mob: { id: 'responder', name: N.name, lvl: N.lvl, tier: N.tier, human: 1, faction: 'society', hp: 6, dmg: 1, drops: {} }, name: N.name, zone: p.zone, x: f.x, y: f.y, app: N.trait === 'eyes' ? { ...N.app, six: 1 } : N.app, faction: 'society', ai: 'duelist', boss: 1, responder: id, st: {}, cds: {}, threat: {}, scale: 1, r: 7, smart: clamp(.4 + N.tier * .07, .4, .95), grade: N.title, telegraph: 1.2, dieAt: this.tick + 240 * TICK });
    if (T) { e.techDef = T; e.skills = T.skills; } this.wield(e, N.weapon); this.setPower(e, Math.max(N.lvl, p.lvl), N.tier, 5 + Math.max(0, N.tier - 6) * 2); this.towers(e, N); e.hp = e.maxHp; e.flashy = this.flashOdds(e); this.setOn(e, p); this.fx(e, { e: 'phase', x: e.x, y: e.y - 18, c: T?.c || '#ffffff' }, 900); const say = this.pack.threat?.say?.[id] || N.say; if (say) this.later(20, () => this.say(e, say, 5)); for (const q of this.players.values()) if (q.zone === p.zone && dist(q, p) < 900) q.send({ t: 'news', big: 1, k: 'hunt', text: `${N.name} has arrived` }); p.send({ t: 'boss', name: N.name }); return e;
  },
  /** They do not die here. Beaten, they get out, and somebody writes a longer report. */
  standDown(e, by) { this.vendBeaten(e, by); this.execBeaten(e, by); if (e.avenger && this.avengerBeaten(e, by)) return; { const N = this.npcDef[e.responder]; if (by?.kind === 'p' && this.mortalName(N)) { /* they came, and they did not go home */ e.responder = null; e.avenger = null; this.famous(N, e, by); this.outcry(N, by); this.passAway(N, e, by); return this.die(e, by); } } e.gone = 1; const T = e.techDef; this.fx(e, { e: 'phase', x: e.x, y: e.y - 18, c: T?.c || '#ffffff' }, 700); if (by?.kind !== 'p') return; const c = by.hostCh || by.ch; if (!this.famous(this.npcDef[e.responder], e, by)) this.gainXp(by, 400 + e.lvl * 90); this.feat(by, 25, 'survived ' + e.name); this.count(by, 'responders'); c.prey = Math.max(0, (c.prey || 0) * .75); by.huntT = this.tick + 300 * TICK; by.huntAt = 0; for (const q of this.players.values()) q.send({ t: 'news', big: 1, k: 'raid', text: `${e.name} was forced to withdraw` }); },
  /** It is over, one way or another. */
  callOff(p) { this.settleCalls(p); for (const e of this.huntersOf(p)) { e.gone = 1; this.fx(e, { e: 'poof', x: e.x, y: e.y }); } const c = p.hostCh || p.ch; if (c.prey) { c.prey = 0; this.sheetDirty(p); } p.huntAt = 0; p.huntT = this.tick + 60 * TICK; p.spree = []; },
  /** How much of a moving fighter somebody can follow: 0 clearly, 9 hardly at all, 10 gone until the dash is over. Standing still, anybody can be seen. */
  blurOf(e, v, an) { if (e === v || e.dead || e.down || e.kind === 'c' || e.kind === 'b' || !/^(run|dodge)$/.test(an) || v.d?.M && v.ch?.trait === 'eyes') return 0; const P = q => (q.speed || 80) * (1 + (q.tier || 1) * .2) * (q.d?.U.has('sense') ? 1.18 : 1), k = P(e) * (e.d?.U.has('sense') ? 1 / 1.18 : 1) / P(v); if (e.dodge || e.dash) return k > 1.05 ? 10 : 0; return Math.round(clamp((k - 1.28) / .75, 0, 1) * 9); },
  /** Flash strikes belong to anybody good enough. */
  flashOdds(e) { const t = e.tier || 1; return e.boss || t >= 5 ? clamp(.05 + (t - 3) * .012, .05, .14) : 0; },
};
