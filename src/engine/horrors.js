// The things only something truly awful can do. All of them can be seen coming: a hand that has to be drawn back first, a lid that has
// to close, a question that has to be asked. What happens to somebody who does nothing about it is meant to be the end of them.
import { TICK } from './rules.js'; import { clamp, dist } from './util.js'; import { has } from './combat.js'; import { REGIONS } from './rules.js';
export const HORRORS = new Set(['soul', 'doom', 'ask', 'rain']);
/** Below this level nobody is unmade outright, only badly hurt. */
export const TENDER = 12;
/** How long a coffin stays shut, and how many hard shoves open it from the inside. */
export const BOX = { sec: 3.2, need: 11 };
export const horrors = {
  horror(e, s, a, sk, H, c) { return this['do_' + s.k](e, s, a, sk, H, c); },
  // ---- a hand on the soul
  /** The chance that one touch is all it takes. Better the more hurt they are and the further above them you stand; nothing at all against what is far beyond you. */
  unmakeOdds(e, t, k, slow) {
    if (!k || t.dead || t.spar || t.duel || t.boss || t.overwhelm || t.kind === 'n' || t.mob?.kit || t.immortal || t.ritual || t.amp || t.simple) return 0; if (t.kind === 'p' && (t.lvl < TENDER || !this.lethal(t, e))) return 0;
    const over = clamp(1 + ((e.tier || 1) - (t.tier || 1)) * .55, 0, 1.9), worn = .65 + 1.35 * (1 - t.hp / t.maxHp); return clamp(k * over * worn * (has(t, 'warped') ? 1.5 : 1) * (t.kind === 'p' ? 1 : 1.7) * (slow || 1), 0, t.kind === 'p' ? .55 : .9);
  },
  do_soul(e, s, a, sk, H, c) {
    const t = this.pickTarget(e, a, s.rng + 14, 60); this.fx(e, { e: 'cone', x: e.x, y: e.y - 12, a: a.ang, r: s.rng, arc: 1, c, s: 'touch' }); if (!t || dist(e, t) > s.rng + (t.r || 7) + 6) return; if (t.untouch && !e.amp) return void this.fx(t, { e: 'inf', x: t.x, y: t.y - 18, a: a.ang + Math.PI });
    const got = this.hit(e, t, { ...H, soul: 1, melee: 1, heavy: 1 }); if (got > 0) this.twist(e, t, s, sk);
  },
  /** The hand has landed. Either the whole shape goes, or a part of it does. */
  twist(e, t, s, sk) {
    if (t.dead || t.wiped || t.down) return false; if (Math.random() < this.unmakeOdds(e, t, s.kill)) { this.unmake(e, t, s); return true; }
    this.fx(t, { e: 'warped', id: t.id, x: t.x, y: t.y, c: s.c || sk?.c || '#7fa8c8', k: 0 }); this.addStatus(t, 'warped', t.boss ? 5 : 12, e); if (t.body && !t.spar) { const L = REGIONS.filter(k => k !== 'head' && !t.lost[k]), k = L[Math.random() * L.length | 0]; if (k) { this.wear(t, k, 55); this.redescribe(t); this.sheetDirty(t); } } return false;
  },
  /** Nothing is left that could get up again. What does get up belongs to whoever did it. */
  unmake(e, t, s) {
    this.fx(t, { e: 'warped', id: t.id, x: t.x, y: t.y, c: s.c || '#7fa8c8', k: 1 }, 700); const o = e.owner ? this.ents.get(e.owner) || e : e, { zone, x, y } = t, was = t.name; if (t.kind === 'p') { if (this.soulOf(t)) return void this.goDown(t, e); this.toast(t, 'It touched your soul, and your body followed.', 'bad'); this.wipe(t, `Unmade by ${e.name}`, e); } else { t.endBy = null; t.noBody = 1; this.die(t, e); if (!t.dead) return; t.gone = 1; }
    if (o.kind === 'p') { this.feat(o, 2, 'unmade ' + was); this.count(o, 'unmade'); } if (s.husk && this.mobs[s.husk]) this.later(14, () => { const L = [...this.ents.values()].filter(q => q.owner === o.id && q.mob?.id === s.husk && !q.dead && !q.gone); if (o.dead || L.length >= 5) return; const m = this.spawnMob(s.husk, zone, x, y, { lvl: Math.max(1, Math.round(o.lvl * .9)), owner: o.id, life: 30 * TICK }); if (m) { m.tier = Math.min(m.tier, o.tier || 1); m.faction = o.faction; } });
  },
  // ---- a lid, a stone, and a count of three
  do_doom(e, s, a, sk, H, c) {
    const p = this.aimPoint(e, s, a), zone = e.zone; this.fx({ zone, ...p }, { e: 'tele', x: p.x, y: p.y, r: s.r, t: s.delay, c, s: 'coffin' });
    this.later(s.delay, () => { if (e.dead || e.gone) return; let n = 0; this.near(zone, p.x, p.y, s.r + 8, o => { if (n >= (s.max || 2) || !this.canHurt(e, o) || o.ifr > 0 || o.untouch || o.box || o.fly || o.overwhelm || Math.hypot(o.x - p.x, o.y - p.y) > s.r + 4) return; n++; this.bury(e, o, s, H, c); }); if (!n) this.fx({ zone, ...p }, { e: 'burst', x: p.x, y: p.y, r: s.r * .7, c, s: 'crush' }); });
  },
  bury(e, o, s, H, c) { this.unhand(o); o.act = o.dodge = o.dash = null; o.guard = false; o.vx = o.vy = 0; const sec = BOX.sec * (o.boss ? .45 : 1); o.box = { by: e.id, t: 0, end: Math.round(sec * TICK), n: 0, need: BOX.need, h: { ...H, st: s.st, pct: s.pct }, c, k: 0 }; (this.boxes ||= new Set()).add(o); this.fx(o, { e: 'coffin', id: o.id, x: o.x, y: o.y, t: o.box.end, c }, 700); },
  /** Whoever is holding or being held by somebody stops. */
  unhand(o) { if (o.hold) this.letGo(o); if (o.heldBy) { const h = this.ents.get(o.heldBy); if (h?.hold) this.letGo(h); o.heldBy = 0; } if (o.channel) this.stopChannel(o); },
  /** Any key at all, as long as it is hit hard. */
  shove(o, k = 1) { const B = o.box; if (!B || B.at > this.tick - 3) return; B.at = this.tick; B.n += k * (has(o, 'might') ? 1.4 : 1); this.fx(o, { e: 'shove', id: o.id, x: o.x, y: o.y, c: B.c }); if (B.n >= B.need) this.unbox(o, 1); },
  unbox(o, free) { if (!o.box) return; const c = o.box.c; o.box = null; this.boxes?.delete(o); delete o.st.stun; o.lockIm = 0; o.stagger = 0; if (free) { o.ifr = Math.max(o.ifr || 0, 12); this.fx(o, { e: 'lidoff', id: o.id, x: o.x, y: o.y, c }); } },
  tickBoxes() {
    for (const o of this.boxes || []) { const B = o.box, e = B && this.ents.get(B.by); if (!B || o.dead || o.gone || o.wiped || o.down) { if (B) this.unbox(o); this.boxes.delete(o); continue; } if (!e || e.dead || e.gone || e.zone !== o.zone || e.stagger > 14) { this.unbox(o, 1); continue; }
      B.t++; o.st.stun = Math.max(o.st.stun || 0, 3); o.mx = o.my = 0; if (o.kind !== 'p' && B.t % 6 === 0 && Math.random() < clamp((o.tier || 1) / (e.tier || 1), .3, 1.6) * .62) this.shove(o, 1.1); if (!o.box) continue;
      const third = Math.floor(B.t / B.end * 3); if (third > B.k && third < 3) { B.k = third; this.fx(o, { e: 'toll', id: o.id, x: o.x, y: o.y, n: third, c: B.c }); }
      if (B.t >= B.end) { const h = B.h; this.unbox(o); this.fx(o, { e: 'toll', id: o.id, x: o.x, y: o.y, n: 3, c: B.c }, 700); this.fx({ zone: o.zone, x: o.x, y: o.y }, { e: 'burst', x: o.x, y: o.y, r: 46, c: B.c, s: 'crush' }); this.hit(e, o, { ...h, sure: 1, heavy: 1 }); } }
  },
  // ---- she only wants an answer
  do_ask(e, s, a, sk, H, c) {
    this.fx(e, { e: 'word', id: e.id, x: e.x, y: e.y - 26, a: a.ang, r: s.r, arc: 6.4, c, n: sk.name }); if (s.say) this.say(e, s.say, s.sec + .4); let n = 0; const until = this.tick + Math.round(s.sec * TICK);
    this.near(e.zone, e.x, e.y, s.r, o => { if (n >= 8 || !this.canHurt(e, o) || o.kind === 'c' || o.untouch) return; n++; o.asked = { by: e.id, until, from: this.tick + 9, h: { ...H, st: s.st, type: 'slash' }, still: o.kind === 'p' ? 0 : Math.random() < .5 ? 1 : 0, cut: 0, c }; o.st.asked = until - this.tick; (this.asks ||= new Set()).add(o); });
  },
  tickAsked() {
    for (const o of this.asks || []) { const A = o.asked, e = A && this.ents.get(A.by); if (!A || o.dead || o.gone || o.down || !e || e.dead || e.gone || e.zone !== o.zone) { o.asked = null; delete o.st.asked; this.asks.delete(o); continue; } if (A.still) { o.mx = o.my = 0; o.stagger = Math.max(o.stagger || 0, 1); }
      const T = this.tick, moved = Math.abs(o.mx || 0) + Math.abs(o.my || 0) > .2 || o.act || o.dodge || o.dash; if (T > A.from && moved && !A.still && T > A.cut) { A.cut = T + 15; this.snip(e, o, A, 1); } if (T >= A.until) { o.asked = null; delete o.st.asked; this.asks.delete(o); if (!A.hurt) this.addStatus(o, 'fear', 2, e); } }
  },
  snip(e, o, A, k) { A.hurt = 1; this.fx(o, { e: 'shears', x: o.x, y: o.y - 16, a: Math.random() * 6.28, c: A.c }); this.hit(e, o, { ...A.h, dmg: A.h.dmg * k, sure: 1 }); },
  // ---- the sky, or the ground, one piece after another
  do_rain(e, s, a, sk, H, c) {
    const p = s.at === 'aim' ? this.aimPoint(e, s, a) : { x: e.x, y: e.y }, zone = e.zone, n = Math.min(16, s.n); for (let i = 0; i < n; i++) this.later(i * (s.gap || 4), () => { if (e.dead || e.gone || e.zone !== zone) return; const c0 = s.follow ? e : p; let x, y; { const L = []; if (s.seek && i % 2 === 0) this.near(zone, c0.x, c0.y, s.R, o => { if (this.canHurt(e, o) && !has(o, 'veil')) L.push(o); }); const t = L[Math.random() * L.length | 0], an = Math.random() * 6.283, d = Math.sqrt(Math.random()) * (t ? 14 : s.R); x = (t || c0).x + Math.cos(an) * d; y = (t || c0).y + Math.sin(an) * d * (t ? 1 : .75); }
      const go = () => { if (e.gone) return; this.fx({ zone, x, y }, { e: 'burst', x, y, r: s.r, c, s: s.shape }); this.area(e, x, y, s.r, H); this.smash(zone, x, y, (s.dmg || 1) * (4 + (e.tier || 1) * 2.6), s.r * .9); if (s.dmg > 2) this.scarGround(zone, x, y, Math.min(18, s.r * .35)); }; if (s.delay) { this.fx({ zone, x, y }, { e: 'tele', x, y, r: s.r, t: s.delay, c, s: s.shape }); this.later(s.delay, go); } else go(); });
  },
  tickHorrors() { if (this.boxes?.size) this.tickBoxes(); if (this.asks?.size) this.tickAsked(); },
};
