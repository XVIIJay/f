// "Are you a person?" without a third party: match drawn seals in order, or answer a sentence. It stops casual scripts,
// not a determined attacker; the per-address limits below are the other half of the job.
import crypto from 'node:crypto';
const N = 40, rnd = n => crypto.randomInt(n), TAU = Math.PI * 2, arc = (cx, cy, r, a0, a1, n = 14) => Array.from({ length: n + 1 }, (_, i) => { const a = a0 + (a1 - a0) * i / n; return [cx + Math.cos(a) * r, cy + Math.sin(a) * r]; });
const SEALS = [
  [arc(0, 0, .72, 0, TAU, 22), arc(0, 0, .28, 0, TAU, 12)], [[[-.7, .6], [0, -.75], [.7, .6], [-.7, .6]]], [[[-.65, -.65], [.65, -.65], [.65, .65], [-.65, .65], [-.65, -.65]], [[-.65, 0], [.65, 0]]], [[[0, -.8], [0, .8]], [[-.8, 0], [.8, 0]]],
  [arc(0, 0, .72, .9, TAU - .9), arc(.35, 0, .5, 1.3, TAU - 1.3)], [[[-.8, .3], [-.4, -.4], [0, .3], [.4, -.4], [.8, .3]]], [[[0, -.8], [.6, 0], [0, .8], [-.6, 0], [0, -.8]]], [[[.25, -.85], [-.4, .1], [.3, .1], [-.25, .85]]],
  [Array.from({ length: 34 }, (_, i) => [Math.cos(i * .42) * i * .024, Math.sin(i * .42) * i * .024])], [[[-.7, -.6], [.7, -.6]], [[-.45, -.1], [.45, -.1]], [[0, -.6], [0, .8]]], [[[-.7, .7], [-.7, -.5], [0, .1], [.7, -.5], [.7, .7]]], [arc(0, -.2, .5, 0, TAU, 16), [[0, .3], [0, .85]], [[-.35, .6], [.35, .6]]],
];
function draw(id) { const b = Buffer.alloc(N * N / 8), a = (rnd(61) - 30) / 60, k = .8 + rnd(25) / 100, C = Math.cos(a) * k * 17, S = Math.sin(a) * k * 17, ox = N / 2 + rnd(5) - 2, oy = N / 2 + rnd(5) - 2, w = 1.5 + rnd(8) / 10, set = (x, y, v = 1) => { if (x >= 0 && y >= 0 && x < N && y < N) { const i = y * N + x; v ? b[i >> 3] |= 1 << (i & 7) : b[i >> 3] &= ~(1 << (i & 7)); } };
  const line = (x0, y0, x1, y1, r) => { const n = Math.ceil(Math.hypot(x1 - x0, y1 - y0) * 2) + 1; for (let i = 0; i <= n; i++) { const x = x0 + (x1 - x0) * i / n, y = y0 + (y1 - y0) * i / n; for (let j = -2; j <= 2; j++) for (let q = -2; q <= 2; q++) if (j * j + q * q <= r * r) set(Math.round(x + q), Math.round(y + j)); } };
  for (const s of SEALS[id]) for (let i = 1; i < s.length; i++) { const f = ([x, y]) => [ox + x * C - y * S, oy + x * S + y * C]; line(...f(s[i - 1]), ...f(s[i]), w); }
  for (let i = 0; i < 26; i++) set(rnd(N), rnd(N), rnd(3)); line(rnd(N), 0, rnd(N), N - 1, .4); return b.toString('base64'); }
const WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'];
export function challenge(alt) {
  if (alt) { const a = 2 + rnd(11), b = 1 + rnd(9), plus = rnd(2) || b > a; return { ans: String(plus ? a + b : a - b), msg: { t: 'gate', q: plus ? `If you hold ${WORDS[a]} seals and find ${WORDS[b]} more, how many do you have?` : `If you hold ${WORDS[a]} seals and ${WORDS[b]} burn, how many are left?` } }; }
  const ids = SEALS.map((_, i) => i); for (let i = ids.length - 1; i > 0; i--) { const j = rnd(i + 1); [ids[i], ids[j]] = [ids[j], ids[i]]; } const pick = ids.slice(0, 6), ask = [...pick].sort(() => rnd(2) - .5).slice(0, 3); return { ans: ask.map(i => pick.indexOf(i)).join(), msg: { t: 'gate', w: N, ask: ask.map(draw), pick: pick.map(draw) } };
}
/** Sliding-window counters per address. */
export class Limits { constructor() { this.m = new Map(); } hit(ip, k, max, ms) { const id = k + ip, now = Date.now(), L = (this.m.get(id) || []).filter(t => now - t < ms); L.push(now); this.m.set(id, L); return L.length > max; } over(ip, k, max, ms) { const now = Date.now(); return (this.m.get(k + ip) || []).filter(t => now - t < ms).length >= max; } sweep(ms = 3600000) { const now = Date.now(); for (const [k, L] of this.m) if (!L.length || now - L[L.length - 1] > ms) this.m.delete(k); } }
