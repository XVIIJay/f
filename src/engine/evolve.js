// Spirits grow into what they already were. Each rank adds to the shape a player chose; nothing they picked is taken away.
import { FIELDS } from './appearance.js';
const T = {
  plant: { hn: [4, 8, 5], tl: 5, sp: 4, pat: 9, glow: '#7de06a', plate: '#6b4a35' }, sea: { hn: [9, 9, 5], tl: 3, sp: 1, pat: 4, glow: '#4ad0e8', plate: '#2f5d73' }, crystal: { hn: [1, 6, 6], tl: 2, sp: 5, pat: 5, glow: '#8ad0ff', plate: '#64c4f0' },
  insect: { hn: [1, 9, 5], tl: 2, sp: 3, pat: 1, glow: '#c8e04a', plate: '#40303f' }, wraith: { hn: [3, 3, 6], tl: 1, sp: 2, pat: 5, glow: '#a08aff', plate: '#3a3458' }, fire: { hn: [1, 6, 2], tl: 2, sp: 1, pat: 5, glow: '#ff7a2a', plate: '#5c1f2c' }, bone: { hn: [1, 2, 6], tl: 2, sp: 2, pat: 3, glow: '#c43f6a', plate: '#d8cbb0' },
};
/** Read the design: what the player chose says what it wants to become. */
export function theme(a) { return a.ch === 5 || a.hn === 8 || a.sp === 4 || a.tl === 5 ? 'plant' : a.ch === 8 || a.hn === 9 || a.tl === 3 || a.pat === 4 || a.form === 3 ? 'sea' : a.sp === 5 ? 'crystal' : a.form === 7 || a.ce === 4 || a.sp === 3 ? 'insect' : a.ch === 4 ? 'fire' : a.form === 4 || a.ce === 6 || a.cm === 6 ? 'wraith' : 'bone'; }
/** `k` 0..1 of the way to the top rank. `ev` 0..5 drives the renderer: longer horns, plates, light under the skin, a crown. */
export function evolved(a, rank, top) {
  const ev = Math.max(0, Math.min(5, rank)); if (!ev || !a.curse) return a; const t = T[theme(a)], o = { ...a, ev, evP: t.plate }, cap = (f, v) => Math.max(FIELDS[f][0], Math.min(FIELDS[f][1], v));
  if (!a.hn) o.hn = t.hn[ev < 2 ? 0 : ev < 4 ? 1 : 2]; if (ev >= 2) { if (!a.pat) o.pat = t.pat; o.h = cap('h', a.h + 1); } if (ev >= 3) { if (!a.tl) o.tl = t.tl; if (!a.sp) o.sp = t.sp; o.b = cap('b', a.b + 1); } if (ev >= 4) { o.limbs = cap('limbs', a.limbs + 1); o.h = cap('h', a.h + 2); if (a.ce === 0) o.ce = 2; } o.evC = a.glow || t.glow; if (ev >= 4) o.glow = o.evC; void top; return o;
}
