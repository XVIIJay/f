// What particular weapons can do that others of their kind cannot. All of it is data on the item:
//   own     replacements for single moves: L0 L1 L2 lights, n heavy, f forward, b backward, c heavy after three lights
//   tether  id of a chain; carrying both lets a heavy throw this blade on the end of it
//   grow    each swing in a row reaches further   fray  shortens as it cancels, and is slowly rewoven
//   tip     hits near full reach hurt more        crush breaks guards    seventh  one round more than it holds
import { MOVES, TICK } from './rules.js'; import { clamp, dist } from './util.js';
/** How long a weapon that scatters techniques seals somebody (light, heavy), how long they are safe from it afterwards, and what it costs them (seconds, share of energy). */
export const SEAL = { light: .5, heavy: 1.4, rest: 5, ce: .02 };
export const FRAY = { per: .05, least: .35, rest: 5 * 30, mend: .02 }, SEVENTH = { wait: 40 * 30, ce: .15 };
export const edge = {
  /** The move as this weapon does it. */
  fitMove(e, kind, dirKey, m, n) {
    const w = e.weapon, k = kind === 'L' ? 'L' + n % MOVES[w.cat].light.length : dirKey === 'f' ? 'f' : dirKey === 'b' ? 'b' : n >= 3 ? 'c' : 'n', o = w.own?.[k], q = { ...m, ...o }; if (!o?.range) q.range = m.range * (w.reach || 1);
    if (w.tether && k === 'n' && e.kind === 'p' && e.ch.inv[w.tether] > 0) Object.assign(q, { anim: 'thrust', w: 10, a: 3, r: 15, dmg: 2.5, range: 160, arc: .5, step: 0, knock: 20, pull: 190, gb: 1, cast: w.tether });
    if (w.grow) { e.swings = this.tick - (e.lastAtk ?? -999) < 45 ? Math.min(5, (e.swings || 0) + 1) : 0; q.range *= 1 + w.grow * e.swings; }
    if (w.fray) q.range *= this.ropeLeft(e);
    if (w.bank && kind === 'H' && e.bank >= 1) { q.jet = 1; q.step = Math.max(q.step || 0, 60) + 170; q.w = Math.max(4, Math.round(q.w * .7)); q.range *= 1.15; }
    if (q.hop) { e.ifr = Math.max(e.ifr || 0, q.w); this.fx(e, { e: 'hop', id: e.id, t: q.w + 2 }); }
    return q;
  },
  /** Once, as the blow comes round. */
  flourish(e, a) {
    const m = a.m; if (m.jet) this.fx(e, { e: 'jets', id: e.id, a: a.ang }); if (m.quake2) { const x = e.x + Math.cos(a.ang) * 20, y = e.y + Math.sin(a.ang) * 16; this.fx({ zone: e.zone, x, y }, { e: 'burst', x, y: y + 4, r: m.quake2, c: '#d8d0c0' }); }
  },
  /** Moves that land more than once. */
  again(e, a) { const m = a.m, t = a.t - a.w; if (!m.reps || t <= 0 || t % m.every || (a.rep || 1) >= m.reps) return; a.rep = (a.rep || 1) + 1; a.hits.clear(); this.fx(e, { e: 'swing', id: e.id, a: a.ang, r: m.range, arc: .5, h: 0, w: 'short' }); },
  edgeMul(att, def, W, h) {
    let k = 1; if (W.tip && h.act && dist(att, def) > h.act.m.range * .62) { k += W.tip; this.fx(def, { e: 'tip', x: def.x, y: def.y - 16, c: W.c }); } if (h.act?.m.jet) { this.fx(def, { e: 'burst', x: def.x, y: def.y - 14, r: 56, c: '#ffb050' }); this.fx(def, { e: 'txt', x: def.x, y: def.y - 50, s: 'RELEASE', c: '#ffb050' }); k *= 2.1; att.bank = 0; this.redescribe(att); return k; }
    if (W.bank && !h.act?.m.jet) { const was = att.bank || 0; att.bank = Math.min(1, was + .1); if (att.bank >= .999 && was < .999) { att.bank = 1; this.fx(att, { e: 'charged', id: att.id }); this.redescribe(att); } } return k;
  },
  // ---- the rope that burns
  ropeLeft(e) { return 1 - (1 - FRAY.least) * (e.fray || 0); },
  /** What scatters techniques does it for a moment, and then that body knows the feeling for a while. Whatever keeps blows away is gone either way for as long as the thing is touching them. */
  unravel(t, by, h) { if (t.sealIm > this.tick) return; const sec = (h.heavy ? SEAL.heavy : SEAL.light) * (t.lore ? clamp(1.1 - t.lore * .13, .3, 1) : 1); this.addStatus(t, 'silence', sec, by); t.sealIm = this.tick + Math.round((sec + SEAL.rest) * TICK); if (h.heavy) t.reinf = t.amp = t.simple = false; if (t.maxCe) t.ce = Math.max(0, t.ce - t.maxCe * SEAL.ce); },
  burnRope(e) { const was = this.lenOf(e); e.fray = clamp((e.fray || 0) + FRAY.per, 0, 1); e.frayT = this.tick; this.fx(e, { e: 'fray', id: e.id }); if (this.lenOf(e) !== was) this.redescribe(e); },
  mendRope(e) { if (!(e.fray > 0) || this.tick - e.frayT < FRAY.rest) return; const was = this.lenOf(e); e.fray = Math.max(0, e.fray - FRAY.mend); if (this.lenOf(e) !== was) this.redescribe(e); },
  lenOf(e) { const w = e.weapon; return w?.fray ? Math.max(6, Math.round(w.len * this.ropeLeft(e))) : w?.len; },
  // ---- one more than it holds
  conjure(e) { const w = e.weapon; if (!w?.seventh || this.tick < (e.sevT || 0) || e.maxCe && e.ce < e.maxCe * SEVENTH.ce) return false; if (e.maxCe) e.ce -= e.maxCe * SEVENTH.ce; e.sevT = this.tick + SEVENTH.wait; e.sev = 1; e.mags[w.id] = 1; this.fx(e, { e: 'txt', x: e.x, y: e.y - 48, s: 'ONE MORE', c: '#8ad0ff' }); this.fx(e, { e: 'charged', id: e.id }); return true; },
};
