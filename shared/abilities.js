// Behaviour of each Calling ability. (w = World, p = caster, ab = data row, x/y = aimed point)
import { solidAt, moveBox } from './map.js';
const st = (ab, p) => ab.status && [ab.status[0], ab.status[1] * (1 + p.prof.stats.control * .01)];
const near = (w, p, x, y, r) => w.foes(p).filter(e => Math.hypot(e.x - x, e.y - y) <= r + e.rad);
const segDist = (px, py, a, b) => { const dx = b.x - a.x, dy = b.y - a.y, L = dx * dx + dy * dy || 1, t = Math.max(0, Math.min(1, ((px - a.x) * dx + (py - a.y) * dy) / L)); return Math.hypot(px - a.x - dx * t, py - a.y - dy * t); };
const closest = (list, x, y) => list.slice().sort((a, b) => Math.hypot(a.x - x, a.y - y) - Math.hypot(b.x - x, b.y - y))[0];
const pinsOf = (w, p) => w.zones.filter(z => z.k === 'pin' && z.owner === p.id);

export const CAST = {
  hook(w, p, ab) { w.shoot(p, p.aim, { kind: 'hook', v: 330, life: ab.reach * (1 + (p.d.hookReach || 0)) / 330, h: { dmg: w.callDmg(p, ab.dmg), kind: 'call', key: 'hook', stun: .45, kb: 0 }, pull: 1, root: p.d.hookRoot }); },
  nova(w, p, ab) { w.fx('nova', p.x, p.y, { r: ab.r, c: ab.fx }); for (const e of near(w, p, p.x, p.y, ab.r)) w.hit(p, e, { dmg: w.callDmg(p, ab.dmg), kind: 'call', key: ab.fx, st: st(ab, p), guard: ab.guard, stun: .2, kb: 30 }); },
  buff(w, p, ab) { w.addStatus(p, ab.buff, ab.dur * (1 + p.prof.stats.control * .01), 1, p); w.fx('buff', p.x, p.y, { c: ab.buff }); },
  rush(w, p, ab) { p.act = { k: 'rush', t: 0, m: { startup: 0, active: ab.dist / 420, recover: .3, anim: 'thrust' }, v: 420, aim: p.aim, seen: new Set(), drag: ab.drag, id: w.nid++, h: { dmg: w.callDmg(p, ab.dmg), kind: 'call', key: 'keelhaul', st: st(ab, p), stun: .6, kb: 60, part: 'leg' } }; },
  fan(w, p, ab) {
    const c = ab.n + (ab.proj === 'shard' ? p.d.shardN || 0 : p.d.mothN || 0);
    for (let i = 0; i < c; i++) w.shoot(p, p.aim + (c > 1 ? (i / (c - 1) - .5) * ab.spread : 0), { kind: ab.proj, v: ab.seek ? 150 : 300, life: ab.seek ? 1.8 : .5, seek: ab.seek, h: { dmg: w.callDmg(p, ab.dmg), kind: 'call', key: ab.proj, st: st(ab, p), stun: .12, kb: 25 } });
  },
  pane(w, p, ab) { const x = p.x + Math.cos(p.aim) * 30, y = p.y + Math.sin(p.aim) * 30; const mine = w.zones.filter(z => z.k === 'pane' && z.owner === p.id); if (mine.length > 3) mine[0].t = 0; w.zone({ k: 'pane', x, y, r: 16, a: p.aim, t: ab.dur, owner: p.id }); },
  shatter(w, p, ab) {
    for (const z of w.zones.filter(z => z.k === 'pane' && z.owner === p.id && Math.hypot(z.x - p.x, z.y - p.y) < 260)) { z.t = 0; w.fx('shatter', z.x, z.y, { r: ab.r }); for (const e of near(w, p, z.x, z.y, ab.r)) w.hit(p, e, { dmg: w.callDmg(p, ab.dmg), kind: 'call', key: 'shatter', stun: .3, kb: 80, st: ['bleed', 6] }); }
    for (const e of near(w, p, p.x, p.y, 150)) { const b = e.status.bleed; if (!b) continue; w.fx('shatter', e.x, e.y, { r: 20 }); w.hit(p, e, { dmg: w.callDmg(p, ab.dmg * (.3 + .2 * b.n) * (1 + (p.d.shatterBleed || 0) * b.n)), kind: 'call', key: 'shatter', stun: .3, kb: 0 }); }
  },
  pin(w, p, ab, x, y) { const d = Math.min(190, Math.hypot(x - p.x, y - p.y)); x = p.x + Math.cos(p.aim) * d; y = p.y + Math.sin(p.aim) * d; if (solidAt(x, y)) return false; const mine = pinsOf(w, p); if (mine.length >= 3 + (p.d.pins || 0)) mine[0].t = 0; w.zone({ k: 'pin', x, y, r: 5, t: 45, owner: p.id }); },
  fold(w, p, ab, x, y) { const z = closest(pinsOf(w, p).filter(z => Math.hypot(z.x - p.x, z.y - p.y) < 380), x, y); if (!z) return false; w.fx('fold', p.x, p.y); p.x = z.x; p.y = z.y; p.hist.length = 0; w.fx('fold', p.x, p.y); if (p.d.foldOpen) w.addStatus(p, 'opening', 1.5, 1, p); },
  lines(w, p, ab) {
    const ps = pinsOf(w, p); if (ps.length < 2) return false;
    for (let i = 0; i < ps.length; i++) for (let j = i + 1; j < ps.length; j++) { w.fx('line', ps[i].x, ps[i].y, { x2: ps[j].x, y2: ps[j].y }); for (const e of w.foes(p)) if (segDist(e.x, e.y, ps[i], ps[j]) < 12 + e.rad) w.hit(p, e, { dmg: w.callDmg(p, ab.dmg), kind: 'call', key: 'lines', stun: .35, kb: 20, part: 'leg', st: ['bleed', 5] }); }
  },
  redraw(w, p, ab) { const z = closest(pinsOf(w, p), p.x, p.y); if (!z) return false; for (const e of near(w, p, p.x, p.y, ab.r)) if (!e.boss && w.hit(p, e, { dmg: w.callDmg(p, ab.dmg), kind: 'call', key: 'redraw', stun: .7, kb: 0 }) > 0) { w.fx('fold', e.x, e.y); e.x = z.x; e.y = z.y; } },
  toll(w, p, ab, x, y) { const d = Math.min(170, Math.hypot(x - p.x, y - p.y)); w.zone({ k: 'toll', x: p.x + Math.cos(p.aim) * d, y: p.y + Math.sin(p.aim) * d, r: ab.r * (1 + (p.d.tollR || 0)), t: .75 * (2 + (p.d.tollN || 0)) + .05, every: .75, owner: p.id, h: { dmg: w.callDmg(p, ab.dmg), kind: 'call', key: 'toll', stun: .4, kb: 40, st: ['dazed', 2] } }); },
  cone(w, p, ab) { w.fx('cone', p.x, p.y, { a: p.aim, r: ab.reach, c: ab.status[0] }); for (const e of near(w, p, p.x, p.y, ab.reach)) if (w.facing(p, e, ab.arc)) w.hit(p, e, { dmg: w.callDmg(p, ab.dmg), kind: 'call', key: ab.status[0], st: st(ab, p), stacks: ab.stacks, stun: .25, kb: 50 }); },
  lure(w, p, ab) { w.spawnLure(p, ab.dur); },
  cloud(w, p, ab, x, y) { const d = Math.min(150, Math.hypot(x - p.x, y - p.y)); w.zone({ k: 'cloud', x: p.x + Math.cos(p.aim) * d, y: p.y + Math.sin(p.aim) * d, r: ab.r, t: ab.dur, every: .6, owner: p.id, h: { dmg: w.callDmg(p, ab.dmg), kind: 'call', key: 'cloud', st: st(ab, p), stun: 0, kb: 0, dot: 1 } }); },
  seize(w, p, ab) { let any = false; for (const e of near(w, p, p.x, p.y, ab.r)) if ((e.status.rust?.n || 0) >= 3) { any = true; w.fx('buff', e.x, e.y, { c: 'rust' }); w.hit(p, e, { dmg: w.callDmg(p, ab.dmg), kind: 'call', key: 'seize', st: ['stun', e.boss ? .8 : 1.8], stun: .2, kb: 0 }); } return any; },
  reclaim(w, p, ab) { let c = 0; for (const e of near(w, p, p.x, p.y, ab.r)) { const r = e.status.rust; if (!r) continue; c += r.n; w.hit(p, e, { dmg: w.callDmg(p, ab.dmg * r.n), kind: 'call', key: 'reclaim', stun: .2, kb: 0 }); delete e.status.rust; } if (!c) return false; w.heal(p, c * 4); p.br = Math.min(p.d.maxbr, p.br + c * 3); w.fx('buff', p.x, p.y, { c: 'rust' }); },
  chain(w, p, ab) {
    let from = p, any = false; const seen = new Set(), n = ab.jumps + (p.d.circuit || 0); for (let i = 0; i < n; i++) { let b = null, bd = ab.r + (i ? 0 : 40); for (const e of w.foes(p)) { const d = Math.hypot(e.x - from.x, e.y - from.y); if (!seen.has(e.id) && d < bd) { bd = d; b = e; } } if (!b) break; seen.add(b.id); any = true; w.fx('bolt', from.x, from.y - 10, { x2: Math.round(b.x), y2: Math.round(b.y - 10) }); from = { x: b.x, y: b.y }; w.hit(p, b, { dmg: w.callDmg(p, ab.dmg), kind: 'call', key: 'circuit', st: st(ab, p), st2: p.d.circuit ? ['burn', 4] : null, stun: .25, kb: 20, ranged: 1 }); } return any;
  },
  suture(w, p, ab) { const k = ab.heal * (1 + p.prof.stats.control * .01); for (const q of w.players()) if (!q.dead && !w.hostile(p, q) && Math.hypot(q.x - p.x, q.y - p.y) < ab.r) { w.cure(q, ['bleed', 'fracture']); w.heal(q, w.maxhp(q) * k); if (p.d.sutureBone) w.mendWorst(q, p.d.sutureBone); w.fx('buff', q.x, q.y, { c: 'tonic' }); } },
  wall(w, p, ab) { w.fx('wall', p.x, p.y, { r: ab.r }); for (const e of near(w, p, p.x, p.y, ab.r)) w.hit(p, e, { dmg: w.callDmg(p, ab.dmg), kind: 'call', key: 'seawall', guard: ab.guard, stun: .6, kb: 300 }); w.addStatus(p, 'moor', 3, 1, p); if (p.d.buttress) p.gd = p.d.maxgd; },
  flurry(w, p, ab) { const e = closest(near(w, p, p.x, p.y, ab.r).filter(e => w.facing(p, e, 2.4)), p.x, p.y); if (!e) return false; const a = Math.atan2(e.y - p.y, e.x - p.x); for (let i = 0; i < Math.hypot(e.x - p.x, e.y - p.y) - 20; i += 4) if (moveBox(p, Math.cos(a) * 4, Math.sin(a) * 4)) break; w.zone({ k: 'flurry', x: e.x, y: e.y, r: 34, t: ab.n * .07 + .03, every: .07, owner: p.id, target: e.id, h: { dmg: w.physDmg(p, ab.dmg), kind: 'phys', key: 'ninecuts', stun: .16, kb: 6 } }); },
};
// What a High Water does to a foe each half second. k = 1 when complete, .5 when unfinished.
export const HIGH = {
  anchor(w, z, o, e, k) { w.addStatus(e, 'heavy', 1, 1, o); if (!e.boss) moveBox(e, (z.x - e.x) * .12 * k, (z.y - e.y) * .12 * k); return { dmg: 7, part: 'leg' }; },
  glass() { return { dmg: 5, st: ['bleed', 6] }; },
  chart(w, z, o, e, k) { w.fx('line', e.x - 40, e.y - 30, { x2: e.x + 40, y2: e.y + 30 }); if (!e.boss && w.rand() < .2 * k) { const a = w.rand() * 6.28, d = 50; moveBox(e, Math.cos(a) * d, Math.sin(a) * d); w.fx('fold', e.x, e.y); } return { dmg: 8, part: 'arm' }; },
  bell(w, z, o, e, k) { return z.n % 4 === 0 ? { dmg: 14, st: ['interference', 2], stun: e.boss ? .15 : .7 * k } : { dmg: 2 }; },
  lantern() { return { dmg: 5, st: ['burn', 3], st2: ['blind', 1] }; },
  rust() { return { dmg: 4, st: ['rust', 8], guard: 14 }; },
};
