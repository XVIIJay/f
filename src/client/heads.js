// Drawn heads: masks, creatures and beards that content packs bring along. Hair lives in hair.js. Each is a set of small polygons per view (front, side facing right, back), in pixels
// relative to the skull: x from its centre, y from its top. The face spans x -5..5, y 0..10; eyes sit at y 5..7.
// op = "colour[tone]:x,y x,y ..."  A leading '<' draws behind the skull, '=' draws last, over the face.
// Colours: h hair, H second hair colour, s skin, p pattern, e eye colour, or #hex.
const NAMED = new Map();
/** Content packs may add heads for their own cast, including entirely inhuman ones. */
export const registerHeads = H => { for (const k in H || {}) NAMED.set(k, H[k]); };
const parsed = new WeakMap();
const parse = o => { const m = /^([<=]?)(#[0-9a-f]{6}|[a-zA-Z])(\d?):(.*)$/.exec(o); const P = m[4].trim().split(/\s+/).map(q => q.split(',').map(Number)); return { l: m[1], c: m[2], t: m[3] ? +m[3] : -1, P }; };
export function headSpec(a) { const h = typeof a.hd === 'string' ? NAMED.get(a.hd) : null; if (!h) return null; let p = parsed.get(h); if (!p) { const V = k => [...(h[k] || []), ...(h['+' + k] || [])].map(parse); p = { ...h, f: V('f'), s: V('s'), b: V('b') }; for (const k of ['f', 's', 'b']) p[k].own = !!h.whole; parsed.set(h, p); } return p; }
/** Fill polygons through the caller's layer so they shade and outline like every other part. */
const OWN = { own: 1 };
export function paintHead(ops, layer, L, buf, a, cx, y0, keep = null) {
  for (const o of ops) { if (o.l !== layer) continue; const c = o.c[0] === '#' ? o.c : { h: a.hairC, H: a.hairC2, s: a.skin, p: a.patC, e: a.eyeC, j: a.jkC, w: '#f4f4fb', k: '#1b1620' }[o.c]; const P = o.P; let y1 = -99, yy = 99; for (const p of P) { y1 = Math.max(y1, p[1]); yy = Math.min(yy, p[1]); } /* one narrow strand in front of the ear */ if (o.strand === undefined) { const X = P.map(p => p[0]); const w = Math.max(...X) - Math.min(...X); o.strand = o.c !== 's' && (Math.min(...X) >= 3.2 && y1 > 8 || o.t < 0 && w <= 3.4 && y1 > 12 && Math.max(...X) < 1); }
    for (let y = Math.floor(yy); y <= Math.ceil(y1); y++) { const X = []; const Y = y + .01; for (let i = 0; i < P.length; i++) { const [ax, ay] = P[i], [bx, by] = P[(i + 1) % P.length]; if (ay <= Y !== by <= Y) X.push(ax + (Y - ay) / (by - ay) * (bx - ax)); } X.sort((p, q) => p - q); for (let i = 0; i + 1 < X.length; i += 2) for (let x = Math.ceil(X[i] - .5); x <= Math.floor(X[i + 1] + .5); x++) if (!keep || keep(x, y, o)) L.put(cx + x, y0 + y, c, o.t); }
    L.flush(buf, true, o.t < 0, 1, o.c !== 'h' || ops.own ? OWN : null); }
}
