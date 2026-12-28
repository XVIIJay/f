// What a beating leaves on a face, what bullets leave everywhere else, and guns themselves.
import { clamp, dist, angDiff } from './util.js'; import { TICK, tierFactor } from './rules.js'; import { has } from './combat.js';
export const FACE = ['eyeL', 'eyeR', 'lip', 'cheek', 'nose', 'teeth'], FACE_NAME = { eyeL: ['Black eye (left)', 'Left eye swollen shut', 'Left eye gone dark'], eyeR: ['Black eye (right)', 'Right eye swollen shut', 'Right eye gone dark'], lip: ['Split lip', 'Torn lip', 'Torn lip'], cheek: ['Bruised cheek', 'Swollen jaw', 'Dislocated jaw'], nose: ['Bloody nose', 'Broken nose', 'Crushed nose'], teeth: ['Loose tooth', 'Missing teeth', 'Mouthful of gaps'] };
export const faceKey = f => f ? FACE.map(k => f[k] || 0).join('') : '';
/** pct: share of full health on top of a flat amount. wound: how deep a hole. mag: rounds before reloading. */
export const GUNS = {
  pistol: { pct: .036, flat: 14, spd: 1150, rng: 330, mag: 12, reload: 40, wound: 15, spread: .035, n: 1 }, revolver: { pct: .062, flat: 24, spd: 1250, rng: 350, mag: 6, reload: 62, wound: 24, spread: .02, n: 1, kick: 90 },
  smg: { pct: .017, flat: 8, spd: 1100, rng: 270, mag: 30, reload: 56, wound: 8, spread: .11, n: 4, gap: 2 }, shotgun: { pct: .021, flat: 9, spd: 950, rng: 150, mag: 5, reload: 74, wound: 9, spread: .26, pel: 7, n: 1, kick: 230 }, rifle: { pct: .1, flat: 40, spd: 1700, rng: 560, mag: 5, reload: 80, wound: 34, spread: .006, n: 1, kick: 120, pierce: 1 },
};
export const marks = {
  // ---- faces ---------------------------------------------------------
  /** A blow to the head may leave something. `p` leans on how hard it was against what they can take. */
  marFace(e, t, f, sure) {
    if (t.spar || t.overwhelm || t.kind === 'c' && !sure || t.mob?.beast || !t.app || t.app.ch && t.app.curse && ![0, 5, 6, 9].includes(t.app.ch)) return; if (!sure && Math.random() > clamp(f * 9, .03, .7)) return; const F = t.kind === 'p' ? t.ch.face ||= {} : t.face_ ||= {}, k = FACE[[0, 0, 1, 1, 2, 2, 3, 4, 4, 5][Math.random() * 10 | 0]], top = f > .06 || sure ? 2 : 1; if ((F[k] || 0) >= top) return; F[k] = (F[k] || 0) + 1; F.at = t.ch?.age || 0; this.fx(t, { e: 'mar', id: t.id, x: t.x, y: t.y - 25, k, n: F[k], a: e ? Math.atan2(t.y - e.y, t.x - e.x) : 0 });
    if (t.kind === 'p') { this.toast(t, FACE_NAME[k][F[k] - 1] + '.', 'bad'); this.refresh(t); } else this.gore(t); this.redescribe(t);
  },
  faceOf(e) { return e.kind === 'p' ? e.ch?.face : e.face_; },
  /** Both eyes shut is a different fight from one. */
  shut(e) { const F = this.faceOf(e); return F ? (F.eyeL > 1 ? 1 : 0) + (F.eyeR > 1 ? 1 : 0) : 0; },
  mendFace(p) { const c = p.ch; if (!c) return; if (!c.face && !c.bu && !p.spl) return; c.face = null; c.bu = null; p.spl = 0; this.refresh(p); this.redescribe(p); },
  /** Swelling goes down by itself, slowly, one thing at a time. A blinded eye does not. */
  easeFace(p) { const F = p.ch.face; if (F && !(p.combatT > this.tick - 600)) { const k = FACE.find(k => F[k] > 0 && F[k] < 3 && k !== 'teeth'); if (k) { F[k]--; if (!FACE.some(k => F[k])) p.ch.face = null; this.refresh(p); this.redescribe(p); } } if (p.spl && !(p.combatT > this.tick - 300)) { p.spl = 0; this.refresh(p); this.redescribe(p); } },
  /** Somebody else's blood, on you. */
  splash(e, violet) { if ((e.spl || 0) >= 3) return; e.spl = (e.spl || 0) + 1; e.splV = violet ? 1 : 0; if (e.kind === 'p') { this.redden(e, 14, violet, 1); this.refresh(e); } else this.gore(e); this.redescribe(e); },
  marksOn(e) { const F = this.faceOf(e), k = faceKey(F), B = e.kind === 'p' ? e.ch?.bu : e.bu, o = {}; if (+k) o.bz = k; if (B?.length) o.bu = B.map(q => q.join(' ')).join(';'); if (e.spl) { o.fs = e.spl; if (e.splV) o.fsv = 1; } return o; },
  bulletHole(t, part) { if (t.kind === 'c' || t.overwhelm) return; const B = t.kind === 'p' ? t.ch.bu ||= [] : t.bu ||= [], R = n => Math.floor(Math.random() * n), q = part === 'head' ? [0, R(5) - 2, R(4)] : part === 'torso' ? [1, R(6) - 3, 1 + R(7)] : part === 'armL' ? [1, 5, 2 + R(5)] : part === 'armR' ? [1, -5, 2 + R(5)] : [2, part === 'legL' ? 2 : -2, 2 + R(5)]; B.push(q); if (B.length > 9) B.shift(); if (t.kind === 'p') this.refresh(t); else this.gore(t); this.redescribe(t); },
  // ---- guns ----------------------------------------------------------
  /** Energy in the way, or something that was never flesh. */
  hardened(o) { return !!(o.reinf || o.amp || o.simple || has(o, 'ward') || has(o, 'armor') || o.overwhelm || o.kind !== 'p' && o.mob?.human !== undefined && (o.tier || 1) > 2.7 && !(o.stagger > 0) || o.kind === 'n' && (o.tier || 1) > 2.7); },
  fire(e, a) {
    const w = e.weapon, G = GUNS[w.gun]; if (!G) return; const M = e.mags ||= {}; M[w.id] ??= G.mag; if (e.reloadT > this.tick) return; if (M[w.id] <= 0) return void this.reload(e); const aimed = a.kind === 'H', n = aimed ? a.m.multi || 1 : G.n; for (let i = 0; i < n; i++) this.later(i * (G.gap || 3), () => { if (e.dead || e.down || e.weapon !== w || M[w.id] <= 0) return; M[w.id]--; const A = i ? e.act?.ang ?? a.ang : a.ang; this.fx(e, { e: 'shot', id: e.id, x: e.x + Math.cos(A) * 16, y: e.y - 15 + Math.sin(A) * 11, a: A, k: w.gun, c: w.ce ? '#8ad0ff' : '#ffe08a' }, 800); for (let q = 0; q < (G.pel || 1); q++) this.projs.push({ id: this.nid++, zone: e.zone, own: e.id, x: e.x + Math.cos(A) * 13, y: e.y + Math.sin(A) * 9 - 2, a: A + (Math.random() - .5) * 2 * G.spread * (aimed ? .3 : 1), spd: G.spd, r: 3, rng: G.rng, life: G.rng / G.spd * TICK * (aimed ? 1.25 : 1), h: { dmg: .5 }, pierce: G.pierce || 0, c: w.ce ? '#8ad0ff' : '#ffe9b0', s: 'bullet', hits: new Set(), gun: w.gun, aimed, ce: w.ce, wd: w.dmg || 1 }); if (G.kick) this.knock(e, A + Math.PI, G.kick * .5); if (M[w.id] <= 0 && e.kind !== 'p') this.reload(e); });
    this.near(e.zone, e.x, e.y, 300, o => { if (o.kind === 'c' && !o.trapped) { o.panic = this.tick + 150; o.pA = Math.atan2(o.y - e.y, o.x - e.x) + (Math.random() - .5); o.idle = 0; } });
  },
  reload(e) { const w = e.weapon, G = GUNS[w?.gun]; if (!G || e.reloadT > this.tick || (e.mags?.[w.id] ?? G.mag) >= G.mag) return false; if (e.kind === 'p' && !(e.ch.inv.rounds > 0)) return this.deny(e, 'No rounds left'); e.reloadT = this.tick + G.reload; this.fx(e, { e: 'reload', id: e.id, x: e.x, y: e.y - 30, t: G.reload }); this.later(G.reload, () => { if (e.dead || e.weapon !== w) return; const need = G.mag - (e.mags[w.id] || 0), n = e.kind === 'p' ? Math.min(need, e.ch.inv.rounds || 0) : need; if (e.kind === 'p' && n) { e.ch.inv.rounds -= n; if (e.ch.inv.rounds <= 0) delete e.ch.inv.rounds; this.sheetDirty(e); } e.mags[w.id] = (e.mags[w.id] || 0) + n; }); return true; },
  /** Flesh stops nothing. Energy stops nearly all of it. */
  bullet(own, o, p) {
    const G = GUNS[p.gun], T = this.tick; if (o.ifr > 0) return 0; const quick = this.ratio(o, own, 'spd'); if (quick > 2 && !(o.stagger > 0) && Math.random() < .55) { this.fx(o, { e: 'txt', x: o.x, y: o.y - 46, s: 'SIDESTEPPED', c: '#9af0d8' }); o.ifr = 3; return 0; }
    const hard = this.hardened(o), ghost = o.app?.curse || o.kind === 'm' && !o.mob?.human, back = Math.abs(angDiff(o.face ?? 0, p.a)) < 1, r = Math.random(), part = r < (p.aimed ? .13 : .05) ? 'head' : r < .55 ? 'torso' : r < .65 ? 'armL' : r < .77 ? 'armR' : r < .88 ? 'legL' : 'legR', head = part === 'head'; let k = hard ? p.ce ? .55 : .12 : ghost ? p.ce ? 1 : .4 : 1; k *= (head ? 3 : 1) * (p.aimed ? 1.35 : 1) * (back ? 1.15 : 1) * (o.boss ? .35 : 1) * p.wd; const flat = (G.flat + o.maxHp * G.pct) * k * (100 + (o.armor || 0)) / 100 / clamp(tierFactor(own.tier ?? 1, o.tier ?? 1), .3, 2);
    const got = this.hit(own, o, { flat, dmg: .5, phys: 1, type: 'pierce', bullet: 1, thrown: 1, stun: 1, region: part, ang: p.a, unseen: !hard, heavy: head, knock: G.pel ? 40 : 12 }); if (!(got > 0) || o.dead) return got; if (hard) { this.fx(o, { e: 'ping', x: o.x, y: o.y - 16, a: p.a + Math.PI, c: this.colourOf(o) }); return got; } if (ghost && !p.ce) return got;
    this.fx(o, { e: 'bhit', x: o.x, y: o.y - (head ? 26 : /leg/.test(part) ? 6 : 16), a: p.a, n: head ? 2 : 1, id: o.id }); this.deepen(o, G.wound * (head ? 1.8 : 1), own, 92); this.bulletHole(o, part); this.count(own, 'shots'); if (head) { this.addStatus(o, 'daze', 6, own); this.fx(o, { e: 'txt', x: o.x, y: o.y - 50, s: 'HEADSHOT', c: '#ff5a6a' }); } else if (/leg/.test(part)) this.addStatus(o, 'slow', 2.5, own); else if (part === 'armR' && Math.random() < .25) this.disarm(o, own); void T; return got;
  },
};
void dist;
