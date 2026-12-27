// The two big bars, painted pixel by pixel. Health is a heavy liquid; energy never sits still.
import { hex } from './pixel.js';
const W = 144, H = 22, B0 = 7; // the bar body starts at row 7: energy is allowed to lick over the top
const P2 = new Uint8Array(512); { let s = 7; const a = [...Array(256).keys()]; for (let i = 255; i > 0; i--) { s = (s * 16807) % 2147483647; const j = s % (i + 1); [a[i], a[j]] = [a[j], a[i]]; } for (let i = 0; i < 512; i++) P2[i] = a[i & 255]; }
const n2 = (x, y) => { const X = Math.floor(x), Y = Math.floor(y), u = x - X, v = y - Y, a = u * u * (3 - 2 * u), b = v * v * (3 - 2 * v), q = (i, j) => P2[(P2[(X + i) & 255] + Y + j) & 255] / 255; return (q(0, 0) * (1 - a) + q(1, 0) * a) * (1 - b) + (q(0, 1) * (1 - a) + q(1, 1) * a) * b; };
const rgb = (c, k = 0) => { const [r, g, b] = hex(c), f = v => Math.max(0, Math.min(255, k > 0 ? v + (255 - v) * k : v * (1 + k))) | 0; return 0xff000000 | f(b) << 16 | f(g) << 8 | f(r); };
export class Bar {
  constructor(kind) { this.kind = kind; const c = this.el = document.createElement('canvas'); c.width = W; c.height = H; c.className = 'px live'; this.g = c.getContext('2d'); this.im = this.g.createImageData(W, H); this.d = new Uint32Array(this.im.data.buffer); this.v = 1; this.lag = 1; this.t = 0; this.surge = 0; this.sparks = []; this.set(kind === 'ce' ? '#3f7fe8' : '#d8323f'); }
  set(c) { if (this.c === c) return; this.c = c; this.pal = [rgb(c, -.72), rgb(c, -.42), rgb(c, -.08), rgb(c, .28), rgb(c, .62), rgb(c, .92)]; }
  /** v: how full, 0..1. hot: how agitated the energy is right now. */
  tick(dt, v, hot = 0) {
    const ce = this.kind === 'ce', drop = this.v - v; if (drop > .012) { this.surge = Math.min(1.6, this.surge + drop * 7); if (ce) for (let i = 0; i < Math.min(22, drop * 120); i++) this.sparks.push([v * W + Math.random() * drop * W, B0 + Math.random() * 13, (Math.random() - .2) * 40, -20 - Math.random() * 46, .35 + Math.random() * .4]); }
    this.v += (v - this.v) * Math.min(1, dt * 16); this.lag = v >= this.lag ? v : Math.max(v, this.lag - dt * (this.lag - v > .3 ? .5 : .22)); this.surge = Math.max(0, this.surge - dt * 1.5); this.acc = (this.acc || 0) + dt; this.t += dt * (1 + this.surge * 1.6 + hot * .8); if (this.acc < .03) return; const st = this.acc; this.acc = 0;
    const d = this.d, P = this.pal, T = this.t, E = this.v * W; d.fill(0); for (let y = B0; y < H - 1; y++) for (let x = 0; x < W; x++) d[y * W + x] = y === B0 ? 0xff241a18 : 0xff100a08;
    if (ce) for (let x = 0; x < W; x++) {
      const near = Math.max(0, 1 - (E - x) / 14), tip = E + (n2(x * .3, T * 5) - .5) * 9; const lick = x < E ? (n2(x * .13 - T * 1.7, T * 1.9) ** 2 * (7 + 7 * (this.surge + hot)) + n2(x * .5, T * 6) * 1.6 * (this.surge + hot + .3)) * Math.min(1, (E - x) / 8) * Math.min(1, x / 4) : 0;
      for (let y = 0; y < H - 1; y++) { if (x > tip + (y - 14) * .35 * near) continue; if (y < B0 && B0 - y > lick) continue; const f = (y - B0) / 14, w = n2(x * .05 - T * .7, y * .12 + T * .3) * 2.4, a = n2(x * .085 - T * 1.9 + w, y * .24 + w * .8), b = n2(x * .21 - T * 3.6, y * .42 - T * .8 + w), c = a * .68 + b * .4 + near * .28 + this.surge * .16; let k = c > .96 ? 5 : c > .84 ? 4 : c > .68 ? 3 : c > .46 ? 2 : c > .3 ? 1 : 0; if (y < B0) k = Math.max(1, Math.min(4, k + 1)); else if (f > .82) k = Math.max(0, k - 1); d[y * W + x] = P[k]; }
    } else { const L = this.lag * W; for (let x = 0; x < W; x++) { if (x >= E && x >= L) break; for (let y = B0 + 1; y < H - 1; y++) { if (x >= E) { d[y * W + x] = 0xff9ac8f0; continue; } const f = (y - B0) / 14, s = Math.sin(x * .09 - T * 1.4) * .9 + Math.sin(x * .21 + T * 2.1) * .5, r = f * 14 - s; let k = r < 2.2 ? 4 : r < 4.2 ? 3 : r > 11.5 ? 1 : 2; if (E - x < 1.6) k = 5; if (n2(x * .16 - T * .5, y * .3) > .84) k = Math.min(4, k + 1); d[y * W + x] = P[k]; } } }
    for (let q = 1; q < 10; q++) { const x = q * W / 10 | 0; if (!ce) for (let y = H - 5; y < H - 1; y++) if (d[y * W + x]) d[y * W + x] = 0xff140a10; }
    for (const s of this.sparks) { s[0] += s[2] * st; s[1] += s[3] * st; s[3] += 90 * st; s[4] -= st; const x = s[0] | 0, y = s[1] | 0; if (x >= 0 && x < W && y >= 0 && y < H) d[y * W + x] = P[s[4] > .3 ? 5 : 4]; } this.sparks = this.sparks.filter(s => s[4] > 0);
    this.g.putImageData(this.im, 0, 0);
  }
}
