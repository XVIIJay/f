import { ramp, toneOf } from './pixel.js';
/** A part layer: material+tone per pixel; flush() auto-shades edges and composites with a dark contour. */
export class Layer {
  constructor(w = 72, h = 72) { this.w = w; this.h = h; this.m = new Array(w * h); this.t = new Int8Array(w * h).fill(-1); this.m.fill(null); this.x0 = 0; this.x1 = w - 1; this.y0 = 0; this.y1 = h - 1; this.clear(); }
  /** Wipes only what was painted. */
  clear() { const { w, m, t } = this; for (let y = this.y0, a = this.x0, b = this.x1 + 1; y <= this.y1; y++) { m.fill(null, y * w + a, y * w + b); t.fill(-1, y * w + a, y * w + b); } this.x0 = this.w; this.x1 = 0; this.y0 = this.h; this.y1 = 0; }
  put(x, y, m, t = -1) { x = Math.round(x); y = Math.round(y); if (x < 1 || y < 1 || x >= this.w - 1 || y >= this.h - 1) return; const i = y * this.w + x; this.m[i] = m; this.t[i] = t; if (x < this.x0) this.x0 = x; if (x > this.x1) this.x1 = x; if (y < this.y0) this.y0 = y; if (y > this.y1) this.y1 = y; }
  has(x, y) { return this.m[(y | 0) * this.w + (x | 0)]; }
  row(x0, x1, y, m, t = -1) { for (let x = Math.round(x0); x <= Math.round(x1); x++) this.put(x, y, typeof m === 'function' ? m(x, y) : m, t); }
  brush(x, y, r, m, t = -1) {
    x = Math.round(x); y = Math.round(y);
    if (r <= 1) this.put(x, y, m, t); else if (r === 2) { this.put(x, y, m, t); this.put(x + 1, y, m, t); this.put(x, y + 1, m, t); this.put(x + 1, y + 1, m, t); }
    else { const h = r / 2; for (let j = -Math.ceil(h); j <= h; j++) for (let i = -Math.ceil(h); i <= h; i++) if (i * i + j * j <= h * h + .3) this.put(x + i, y + j, m, t); }
  }
  limb(pts, wid, matAt) { // pts projected polyline; matAt(t) material along 0..1
    let L = 0; const seg = []; for (let i = 1; i < pts.length; i++) { const l = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); seg.push(l); L += l; }
    let acc = 0; for (let i = 0; i < seg.length; i++) { const n = Math.max(1, Math.ceil(seg[i] * 1.6)); for (let k = 0; k <= n; k++) { const t = (i + k / n) / seg.length; const x = pts[i][0] + (pts[i + 1][0] - pts[i][0]) * k / n, y = pts[i][1] + (pts[i + 1][1] - pts[i][1]) * k / n; const m = matAt(t); if (m) this.brush(x, y, typeof wid === 'function' ? wid(t) : wid, m); } acc += seg[i]; }
  }
  tri(a, b, c, f) {
    const x0 = Math.floor(Math.min(a[0], b[0], c[0])), x1 = Math.ceil(Math.max(a[0], b[0], c[0])), y0 = Math.floor(Math.min(a[1], b[1], c[1])), y1 = Math.ceil(Math.max(a[1], b[1], c[1]));
    const d = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1]); if (Math.abs(d) < .01) return;
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) { const u = ((b[1] - c[1]) * (x - c[0]) + (c[0] - b[0]) * (y - c[1])) / d, v = ((c[1] - a[1]) * (x - c[0]) + (a[0] - c[0]) * (y - c[1])) / d, w = 1 - u - v; if (u >= -.03 && v >= -.03 && w >= -.03) f(x, y, w, u - v); }
  }
  /** Lay this part on the picture. Where it covers another part it leaves a shadow there, in that part's own colours, rather than a black line.
   *  o.soft: [x, y, r], a place where the part grows out of what is beneath it (a shoulder, a hip), so there is no edge there at all.
   *  o.own: the old way, an edge in the part's own dark: for eyes, teeth and markings, which need it to be read. */
  flush(buf, shade = true, contour = true, ct = 0, o = null) {
    const { m, t, w } = this, d = buf.d, y1 = Math.min(this.h - 2, this.y1), x1 = Math.min(this.w - 2, this.x1), S = o?.soft, own = o?.own || !this.ease, near = S ? (x, y) => (x - S[0]) ** 2 + (y - S[1]) ** 2 <= S[2] * S[2] : () => false;
    if (contour) for (let y = this.y0; y <= y1; y++) for (let x = this.x0; x <= x1; x++) { const i = y * w + x, mm = m[i]; if (!mm) continue; const R = ramp(mm), sf = near(x, y); if (o?.hair) { /* a lock throws its shadow down and to the right on the hair it lies over, and softly on skin all round */ if (!sf) for (const [j, side] of [[i + 1, 1], [i + w, 1], [i - 1, 0]]) { if (m[j] || !d[j]) continue; const u = toneOf(d[j]); if (u) d[j] = u[0].length === 7 ? u[0][Math.max(1, u[1] - (side && !o.clump ? 2 : side || !o.clump ? 1 : 0))] : u[0][Math.max(Math.min(1, u[1]), u[1] - 1)]; } continue; } for (const j of [i - 1, i + 1, i - w, i + w]) { if (m[j] || !d[j]) continue; if (own) { d[j] = R[ct]; continue; } let u = toneOf(d[j]); if (!u) { if (!ct) d[j] = R[0]; continue; } if (u[0] !== R) { const q = 2 * j - i, v = toneOf(d[q]); /* a chink between two locks is not worth showing */ if (ct && (m[q] || v?.[0] === R)) { d[j] = R[1]; continue; } /* a button or a stitch in the shade is lost in the cloth round it */ if (v && v[0] !== u[0] && !m[q]) u = [v[0], Math.min(2, v[1])]; } if (sf) { if (u[0] !== R && u[1] > 1) d[j] = u[0][u[1] - 1]; } else d[j] = u[0] === R ? R[!m[2 * j - i] && !d[2 * j - i] ? Math.min(u[1], 1) : Math.min(u[1], ct)] : u[0][ct ? Math.max(Math.min(u[1], 1), u[1] - 1) : Math.max(0, u[1] - 2)]; } }
    for (let y = this.y0; y <= y1; y++) for (let x = this.x0; x <= x1; x++) { const i = y * w + x, mm = m[i]; if (!mm) continue; let k = t[i]; if (k < 0) { const sf = S && near(x, y), low = j => !m[j] && !(sf && d[j]), high = j => !m[j] && !(S && d[j]); k = !shade ? 2 : low(i + 1) || low(i + w) ? 1 : high(i - 1) || high(i - w) ? 3 : 2; } d[i] = ramp(mm)[k]; }
    this.clear();
  }
}
