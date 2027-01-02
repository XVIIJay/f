// Pieces of the truly old. Almost always lost; now and then one surfaces somewhere awful, and nobody is told where.
import { TS } from './world.js';
import { clamp } from './util.js'; import { TRAITS } from './rules.js';
/** Seconds between one surfacing and the next, and how long it stays before it is lost again. */
export const RELIC = { first: [1500, 3600], next: [3600, 7800], stay: 2700, dropped: 5400, lvl: 20, zone: 20, most: 20 };
const roll = ([a, b]) => a + Math.random() * (b - a);
/** A spirit that swallows a piece does not become a vessel. It becomes something worse. */
export const bearerMods = n => { const k = Math.min(20, n); return { hp: .3 + .05 * k, ce: .3 + .05 * k, physDmg: .18 + .03 * k, techDmg: .18 + .03 * k, def: .15, speed: .05 }; };
export const bearerLook = a => ({ ...a, ce: 3, sp: a.sp || 2, limbs: Math.max(1, a.limbs || 0), glow: '#c43f3f', evC: '#c43f3f', eyeC: '#ff3a3a' });
export const relics = {
  pieces: S => S.loose.length + (S.hid || 0),
  /** After a restart: only what surfaced recently is still out there. */
  settle(S) { const L = this.newMap ? [] : S.loose.filter(f => f.until > this.time); S.hid = (S.hid || 0) + S.loose.length - L.length; S.loose = L; for (const f of L) f.eid = 0; },
  scatter(S, n) { S.hid = (S.hid || 0) + n; if (S.kind === 'player') for (let i = 0; i < 3 && S.hid; i++) this.surface(S); },
  /** The deep half of dungeons and the worst parts of the map. */
  hidingPlace() {
    const W = this.zones.world, R = W.regions.filter(r => r && r.mobs?.length && !r.newbie && !r.safe && r.level[1] >= RELIC.zone && r.gen !== 'water' && r.w < W.w), D = Object.values(this.zones).filter(z => z.dungeon && z.rooms?.length > 3 && z.id !== 'arena' && (z.regions[1]?.level?.[1] || 0) >= 14); if (D.length && (!R.length || Math.random() < .5)) { const z = D[Math.random() * D.length | 0], q = z.rooms[Math.ceil(z.rooms.length / 2) + (Math.random() * (z.rooms.length >> 1) | 0)] || z.rooms.at(-1), f = z.freeNear(q.x + 1 + Math.random() * (q.w - 2) | 0, q.y + 1 + Math.random() * (q.h - 2) | 0, 6); if (!z.solid(f.x, f.y)) return { z: z.id, x: f.x, y: f.y }; }
    for (let t = 0; t < 200 && R.length; t++) { const q = R[Math.random() * R.length | 0], x = q.x + 4 + Math.random() * (q.w - 8) | 0, y = q.y + 4 + Math.random() * (q.h - 8) | 0; if (!W.b(x, y) && W.regions[W.reg[y * W.w + x]] === q && !this.playerNear('world', x * TS, y * TS, 700) && !this.houseOver(W, x * TS + 8, y * TS + 8)) return { z: 'world', x: x * TS + 8, y: y * TS + 8 }; } return null;
  },
  /** Would a house stand between this spot and whoever is looking for it? */
  houseOver(z, x, y) { for (let j = (y >> 8); j <= (y >> 8) + 2; j++) for (let i = (x >> 8) - 2; i <= (x >> 8) + 1; i++) for (const o of z.chunks?.get(i + ',' + j) || []) if (o.k === 'bld' && x > o.x - 10 && x < o.x + o.w + 10 && y < o.y && y > o.y - o.h - o.d - 40) return true; return false; },
  surface(S) { const h = S.hid > 0 && this.hidingPlace(); if (!h) return false; S.hid--; S.loose.push({ ...h, until: this.time + RELIC.stay }); this.ensureFrags(); this.soulsDirty = 1; return true; },
  ensureFrags() { for (const S of Object.values(this.souls)) if (!S.dead) for (const f of S.loose) if (!f.eid || !this.ents.has(f.eid)) f.eid = this.spawnObj('frag', f.z || 'world', f.x, f.y, { sid: S.id, shape: S.shape, c: S.vmC, name: `${S.name}: ${S.shape}` }).id; },
  tickRelics() {
    const T = this.time; for (const S of Object.values(this.souls)) if (!S.dead && S.loose.length) { const L = S.loose.filter(f => f.until > T || this.playerNear(f.z || 'world', f.x, f.y, 400)); if (L.length !== S.loose.length) { for (const f of S.loose) if (!L.includes(f)) { const e = this.ents.get(f.eid); if (e) e.gone = 1; S.hid = (S.hid || 0) + 1; } S.loose = L; this.soulsDirty = 1; } }
    if (this.relicT === undefined) this.relicT = T + roll(RELIC.first); if (T < this.relicT) return; this.relicT = T + roll(RELIC.next); const L = Object.values(this.souls).filter(S => !S.dead && S.hid > 0); if (L.some(S => S.kind === 'npc' && S.loose.length)) return; const S = L[Math.random() * L.length | 0]; if (S && this.surface(S)) this.broadcast({ t: 'news', k: 'raid', text: 'Something very old has surfaced. Nobody can say where.' });
  },
  dropFrag(sid, p) { const S = this.souls[sid]; if (!S || S.dead) return; let x = p.x, y = p.y; if (p.zone !== 'world') { const q = this.zones[p.zone].portals.find(q => q.to === 'world'); if (q) { x = q.tx; y = q.ty; } } const t = this.zones.world.freeNear((x / TS | 0) + (Math.random() * 5 | 0) - 2, (y / TS | 0) + 1, 6); S.loose.push({ z: 'world', x: t.x, y: t.y, until: this.time + RELIC.dropped }); this.ensureFrags(); },
  takeFrag(p, e) { const S = this.souls[e.sid], c = p.hostCh || p.ch; if (!S || S.dead) { e.gone = 1; return; } if (p.lvl < RELIC.lvl) return this.toast(p, `It burns to be near. You are not strong enough to touch it. (Level ${RELIC.lvl})`, 'bad'); if (TRAITS[c.trait]?.noCe) return this.toast(p, 'It goes cold in your hand. There is nothing in you for it to hold on to.', 'bad'); S.loose = S.loose.filter(f => f.eid !== e.id); e.gone = 1; for (const g of this.ents.values()) if (g.keeps === e.id && !g.dead) { (g.angry ||= new Set()).add(p.id); g.tgt = p.id; } // its own kind forgives a visit, not a theft
    (c.frags ||= {})[S.id] = (c.frags[S.id] || 0) + 1; this.fx(e, { e: 'burst', x: e.x, y: e.y - 8, r: 40, c: S.vmC }); this.toast(p, `You are holding a piece of ${S.name}. Open your bag to decide what to do with it.`, 'quest'); this.count(p, 'frags'); this.refresh(p); p.mustSave = 1; },
  /** Things gather around a piece and grow fat on it. */
  tickFrags(p) { this.near(p.zone, p.x, p.y, 230, e => { if (e.ob !== 'frag' || e.guard) return; e.guard = 1; const Z = this.zones[p.zone], R = Z.regionAt(e.x, e.y), lvl = clamp((R?.level?.[1] || 20) + 5, 20, 55), L = this.pack.mobs.filter(m => !m.human && !m.summon && !m.boss && !m.overwhelm && m.lvl <= lvl + 2).sort((a, b) => b.lvl - a.lvl); for (let i = 0; i < 3; i++) { const M = L[(e.id + i) % Math.min(3, L.length)], q = Z.freeNear((e.x / TS | 0) + 2 - i * 2, (e.y / TS | 0) + (i & 1), 5); this.spawnMob(M.id, p.zone, q.x, q.y, { lvl: lvl - (i ? 3 : 0), elite: 1, name: M.name + ', Relic-Fed', keeps: e.id }); } }); },
  bear(p, S) {
    const c = p.ch; if (S.kind !== 'npc') return this.toast(p, 'Whoever this is, they are waiting for flesh. You have none to offer.', 'bad'); c.frags[S.id]--; if (!c.frags[S.id]) delete c.frags[S.id]; (c.swal ||= {})[S.id] = (c.swal[S.id] || 0) + 1; this.bearMore(p, S, 1);
  },
  /** What that makes of a spirit, however it got there. */
  bearMore(p, S, n) {
    const c = p.ch, first = !c.bearer; c.bearer = clamp((c.bearer || 0) + n, 0, RELIC.most); const top = this.pack.paths.spirit.ctRank ?? 4, title = this.pack.bearer?.title || 'Relic Bearer';
    if (c.rank < top) { c.evo = (c.evo || 0) + top - c.rank; c.rank = top; c.rankXp = 0; c.exam = 0; if (p.examMob) { const e = this.ents.get(p.examMob); if (e) e.gone = 1; p.examMob = 0; } } if (c.pot) { c.pot.ceil = Math.max(c.pot.ceil, top); c.pot.cap = Math.max(c.pot.cap, top); } p.scale = 1 + Math.min(5, c.rank) * .035; this.refresh(p); this.reclothe(p); p.hp = p.maxHp; p.ce = p.maxCe; this.addStatus(p, 'zone', 15); this.fx(p, { e: 'take', id: p.id, c: S.vmC, v: S.vm, n: first ? title : `${c.bearer} pieces`, s: S.name }, 900); this.fx(p, { e: 'level', id: p.id, v: title }); this.toast(p, first ? `You are a ${title}. If you die for good, it falls out of you.` : `It settles beside the others. ${c.bearer} inside you now.`, 'quest'); if (first) this.broadcast({ t: 'news', k: 'raid', big: 1, text: `A ${title} has been born` }); p.mustSave = this.soulsDirty = 1;
  },
};
