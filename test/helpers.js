import { World, newProfile, TICK } from '../shared/world.js'; import { rng, solidAt, TS } from '../shared/map.js'; import * as D from '../shared/data.js';
export const mkWorld = (seed = 7) => new World({ rand: rng(seed) });
export function hero(w, o = {}, tune) { const p = w.addPlayer(newProfile({ name: 'Hero', bg: 'orphan', ...o })); if (tune) tune(p.prof); w.derive(p); p.hp = p.d.maxhp; p.st = p.d.maxst; p.br = p.d.maxbr; p.gd = p.d.maxgd; p.safeT = 0; return p; }
export const run = (w, s, f) => { for (let i = 0; i < s / TICK; i++) { f?.(i); w.step(TICK); w.endTick(); } };
export const input = (w, p, o = {}) => w.handle(p.id, { t: 'in', s: (p.sq = (p.sq || 0) + 1), mx: 0, my: 0, a: p.aim, b: 0, ...o });
export const put = (p, x, y) => { p.x = x * TS + 8; p.y = y * TS + 8; };
export const at = (w, p, k) => { const n = D.NPCS[k]; put(p, n.x, n.y); for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (!solidAt((n.x + dx) * TS + 8, (n.y + dy) * TS + 8)) return put(p, n.x + dx, n.y + dy); };
export { D, TICK };
