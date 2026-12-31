// Small deterministic helpers shared by server, client and content packs.
export const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
export const lerp = (a, b, t) => a + (b - a) * t;
export const dist2 = (a, b) => (a.x - b.x) ** 2 + (a.y - b.y) ** 2;
export const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
export const TAU = Math.PI * 2;
export function angDiff(a, b) { let d = (b - a) % TAU; if (d > Math.PI) d -= TAU; if (d < -Math.PI) d += TAU; return d; }
export function hash2(x, y, s = 0) {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(s | 0, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1274126177); return (h ^ (h >>> 16)) >>> 0;
}
export const rnd2 = (x, y, s) => hash2(x, y, s) / 4294967296;
export function hashStr(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
export class Rng {
  constructor(seed) { this.s = (typeof seed === 'string' ? hashStr(seed) : seed) >>> 0 || 1; }
  next() { let t = this.s += 0x6D2B79F5; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }
  int(a, b) { return a + Math.floor(this.next() * (b - a + 1)); }
  range(a, b) { return a + this.next() * (b - a); }
  chance(p) { return this.next() < p; }
  pick(a) { return a[Math.floor(this.next() * a.length)]; }
  weighted(list, w) { let t = 0; for (const i of list) t += w(i); let r = this.next() * t; for (const i of list) { r -= w(i); if (r <= 0) return i; } return list[list.length - 1]; }
}
// Smooth value noise, 0..1
export function noise(x, y, s) {
  const xi = Math.floor(x), yi = Math.floor(y); let fx = x - xi, fy = y - yi; fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy);
  return lerp(lerp(rnd2(xi, yi, s), rnd2(xi + 1, yi, s), fx), lerp(rnd2(xi, yi + 1, s), rnd2(xi + 1, yi + 1, s), fx), fy);
}
/** A car takes up room. Where somebody at (x, y) has to stand so as not to be inside it, or null if they are not. */
export function besideCar(x, y, cx, cy, a) { const hx = 20 + 16 * Math.abs(Math.cos(a)), hy = 11 + 13 * Math.abs(Math.sin(a)), dx = x - cx, dy = y - (cy - 3), ox = hx - Math.abs(dx), oy = hy - Math.abs(dy); if (ox <= 0 || oy <= 0) return null; return ox < oy ? [Math.min(ox, 5) * (dx < 0 ? -1 : 1), 0] : [0, Math.min(oy, 5) * (dy < 0 ? -1 : 1)]; }
/** A whole body fits here, not only the middle of one. The same corners that walking uses. */
export const roomy = (z, x, y) => !z.solid(x, y) && !z.solid(x - 5, y - 3) && !z.solid(x + 5, y - 3) && !z.solid(x - 5, y + 3) && !z.solid(x + 5, y + 3);
/** Seconds as people say them: 2h 05m, 14m, 40s. */
export const fmtTime = s => { s = Math.ceil(s); const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60); return h ? `${h}h ${String(m).padStart(2, '0')}m` : m ? `${m}m` : `${s}s`; };
