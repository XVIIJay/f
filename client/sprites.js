// Every sprite is drawn in code from a small skeleton, so proportions, clothes, injuries and weapons stay consistent in every pose.
export const PAL = {
  skin: ['#f0c9a4', '#d9a47a', '#b97f55', '#8d5a3b', '#5f3b28', '#c9b8a8'], hairc: ['#2a2226', '#5b3a29', '#a8622d', '#d6b36a', '#8e8f94', '#7a2e33', '#37506b', '#e6e0d2'],
  coat: ['#3f5a5c', '#7a4a34', '#c2963e', '#5d3f58', '#4b5a36', '#8f3b3b', '#38435c', '#8b8577'], legs: ['#2d2f38', '#4a4036', '#3a4a4f', '#5b4a55', '#6a6252', '#26302b'], eyes: ['#20242a', '#3f6a8a', '#4c7a4a', '#8a5a2a', '#7a7f88', '#a03c3c'],
};
const cache = new Map();
const mk = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
const rgb = h => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
export const shade = (h, k) => '#' + rgb(h).map(v => Math.max(0, Math.min(255, Math.round(k > 0 ? v + (255 - v) * k : v * (1 + k)))).toString(16).padStart(2, '0')).join('');

class Grid {
  constructor(w, h) { this.w = w; this.h = h; this.d = new Array(w * h).fill(null); }
  p(x, y, c) { x = Math.round(x); y = Math.round(y); if (c && x >= 0 && y >= 0 && x < this.w && y < this.h) this.d[y * this.w + x] = c; }
  clr(x, y) { this.d[Math.round(y) * this.w + Math.round(x)] = null; }
  r(x, y, w, h, c) { for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) this.p(x + i, y + j, c); }
  l(x0, y0, x1, y1, w, c) { const n = Math.max(1, Math.ceil(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0)))), o = (w - 1) / 2; for (let i = 0; i <= n; i++) { const x = x0 + (x1 - x0) * i / n, y = y0 + (y1 - y0) * i / n; for (let a = 0; a < w; a++) for (let b = 0; b < w; b++) this.p(x - o + a, y - o + b, c); } }
  e(cx, cy, rx, ry, c, c2) { for (let y = -Math.ceil(ry); y <= ry; y++) for (let x = -Math.ceil(rx); x <= rx; x++) if ((x / rx) ** 2 + (y / ry) ** 2 <= 1.05) this.p(cx + x, cy + y, c2 && y > ry * .25 ? c2 : c); }
  outline(c = '#14151b') { const s = this.d.slice(); for (let y = 0; y < this.h; y++) for (let x = 0; x < this.w; x++) if (!s[y * this.w + x] && ((x && s[y * this.w + x - 1]) || (x < this.w - 1 && s[y * this.w + x + 1]) || (y && s[(y - 1) * this.w + x]) || (y < this.h - 1 && s[(y + 1) * this.w + x]))) this.d[y * this.w + x] = c; return this; }
  canvas() { const c = mk(this.w, this.h), g = c.getContext('2d'); for (let y = 0; y < this.h; y++) for (let x = 0; x < this.w; x++) { const v = this.d[y * this.w + x]; if (v) { g.fillStyle = v; g.fillRect(x, y, 1, 1); } } return c; }
}
const memo = (k, f) => { let c = cache.get(k); if (!c) { if (cache.size > 5000) cache.clear(); cache.set(k, c = f()); } return c; };

const NPC_LOOKS = {
  1: { skin: 1, hair: 5, hairc: 0, coat: 1, legs: 1, eyes: 0, build: 2, hat: 2 }, 2: { skin: 2, hair: 1, hairc: 1, coat: 7, legs: 0, eyes: 0, build: 0, hat: 3 }, 3: { skin: 0, hair: 2, hairc: 1, coat: 2, legs: 2, eyes: 1, build: 1, hat: 1 },
  4: { skin: 3, hair: 4, hairc: 4, coat: 2, legs: 0, eyes: 3, build: 1, hat: 0, scar: 1 }, 5: { skin: 5, hair: 3, hairc: 7, coat: 3, legs: 3, eyes: 5, build: 0, hat: 0, scar: 2 }, 6: { skin: 2, hair: 3, hairc: 5, coat: 5, legs: 0, eyes: 2, build: 1, hat: 4, scar: 1 }, 7: { skin: 0, hair: 1, hairc: 3, coat: 2, legs: 1, eyes: 1, build: 2, hat: 1 },
  10: { skin: 3, hair: 3, hairc: 0, coat: 2, legs: 2, eyes: 0, build: 0, hat: 0 }, 11: { skin: 1, hair: 6, hairc: 2, coat: 1, legs: 1, eyes: 0, build: 2, hat: 0 }, 12: { skin: 4, hair: 4, hairc: 0, coat: 7, legs: 0, eyes: 0, build: 0, hat: 0 }, 13: { skin: 0, hair: 2, hairc: 4, coat: 2, legs: 0, eyes: 1, build: 1, hat: 1 },
  14: { skin: 2, hair: 3, hairc: 0, coat: 3, legs: 0, eyes: 3, build: 0, hat: 4 }, 16: { skin: 4, hair: 0, hairc: 0, coat: 4, legs: 4, eyes: 0, build: 2, hat: 0, scar: 1 }, 17: { skin: 1, hair: 4, hairc: 7, coat: 4, legs: 1, eyes: 2, build: 0, hat: 2 },
};
export const MW = 56, MH = 56, FX = 28, FY = 46;
const lerp = (a, b, t) => a + (b - a) * Math.max(0, Math.min(1, t)), ease = t => t < 0 ? 0 : t > 1 ? 1 : 1 - (1 - t) ** 3;
const FRAMES = { idle: 4, walk: 8, run: 8, block: 1, hurt: 1, dodge: 4, cast: 4, mend: 4, still: 4, dead: 1 };

// o: {look, lost[], pros[], path, evo[], weapon}
export function man(o, dir, anim, u, clock) {
  const n = FRAMES[anim] || 8; let f = anim === 'walk' ? (clock / 95 | 0) % 8 : anim === 'run' ? (clock / 62 | 0) % 8 : n === 4 && !['dodge', 'cast'].includes(anim) ? (clock / 260 | 0) % 4 : Math.min(n - 1, u * n | 0);
  const L = typeof o.look === 'object' ? o.look : NPC_LOOKS[o.look] || NPC_LOOKS[3], tide = o.path === 'tideling';
  const key = 'm' + Object.values(L).join() + '|' + (o.lost || '') + '|' + (o.pros || '') + '|' + (tide ? 't' + o.evo : '') + '|' + (o.weapon || '') + '|' + dir + anim + f;
  return memo(key, () => drawMan(L, o, tide, dir, anim, f, n));
}
function drawMan(L, o, tide, dir, anim, f, n) {
  const g = new Grid(MW, MH), th = dir * Math.PI / 4, cx = Math.cos(th), cy = Math.sin(th), side = Math.abs(cx) > .5 ? Math.sign(cx) : 0, back = cy < -.5, front = cy > .5;
  let skin = PAL.skin[L.skin], coat = PAL.coat[L.coat], leg = PAL.legs[L.legs], hair = PAL.hairc[L.hairc]; const evo = o.evo || [], lost = o.lost || [], pros = o.pros || [];
  if (tide) { skin = ['#8fb8b0', '#7aa0b8', '#9aa8c0', '#6f9a8a', '#5f7f98', '#a8b8b0'][L.skin]; coat = shade(coat, -.35); leg = shade(skin, -.4); }
  const skinD = shade(skin, -.25), coatD = shade(coat, -.28), coatL = shade(coat, .18), legD = shade(leg, -.3), boot = '#1f1c1f', bw = 3 + (L.build === 2 ? 1 : 0) + (L.build === 0 ? 0 : .5);
  const t = n > 1 ? f / (n - 1) : 0, atk = !FRAMES[anim]; let bx = 0, by = 0, lean = 0, step = 0, lift = 0;
  if (anim === 'idle' || anim === 'still') by = f === 1 || f === 2 ? 1 : 0;
  if (anim === 'walk' || anim === 'run') { step = Math.sin(f / 8 * 6.283); lift = Math.cos(f / 8 * 6.283); by = Math.abs(step) > .7 ? 1 : 0; lean = anim === 'run' ? 2.4 : .6; }
  if (anim === 'block') { by = 1; lean = -1; } if (anim === 'hurt') { lean = -3; by = 1; } if (anim === 'dodge') { by = 5; lean = 5 - f; } if (anim === 'mend') by = 5;
  let ph = 0; if (atk) { ph = t < .4 ? -ease(t / .4) : t < .65 ? lerp(-1, 1, (t - .4) / .2) : lerp(1, .15, (t - .65) / .35); lean = ph * (anim === 'jab' ? 2 : 3.4); by = ph > 0 ? 1 : 0; }
  bx = cx * lean; by += cy * lean * .45;
  if (anim === 'dead') { // lying flat
    g.e(FX, FY - 2, 11, 3, coat, coatD); g.e(FX - 12, FY - 3, 4, 3.4, skin, skinD); g.e(FX - 13, FY - 4, 4, 2.6, hair); g.l(FX + 10, FY - 2, FX + 17, FY - 1, 3, leg); return g.outline().canvas();
  }
  const hipY = FY - 11 + by * .6, shY = FY - 21 + by, X = FX + bx, spread = side ? 1.5 : 2.6;
  // legs
  const kick = anim === 'kick';
  const legAt = (s, name) => {
    if (lost.includes(name)) { g.l(FX + s * spread, hipY, FX + s * spread, hipY + 3, 3, leg); g.p(FX + s * spread, hipY + 5, '#8f3b3b'); if (s > 0) g.l(FX + s * 7, shY + 6, FX + s * 7, FY, 1, '#8a6a42'); return; }
    let sw = step * s, fx = FX + s * spread + (anim === 'run' ? 1.35 : 1) * sw * (side ? 5.5 : 1) * (side || 1), fy = FY - (sw * 0 + Math.max(0, lift * s)) * (anim === 'run' ? 3.4 : 2) + (side ? 0 : sw * 2.2 * (cy || 1) * .8);
    if (atk && !kick) { fx += cx * s * 2.6 * Math.max(0, ph) + (side ? s * 1.5 : s); fy += cy * s * .8; }
    if (kick && s > 0) { const e = Math.max(0, ph); fx = lerp(FX + 2, FX + cx * 15, e); fy = lerp(FY - 3, FY - 9 + cy * 9, e); }
    if (anim === 'dodge') { fx = FX + s * 4 - cx * 4; fy = FY - 1; } if (anim === 'mend') { fx = FX + s * 5; fy = FY - 1; } if (anim === 'block') fx += s * 1.4;
    const kx = (FX + bx * .4 + s * spread + fx) / 2 + side * 1.2, ky = (hipY + fy) / 2, pro = pros.includes(name); g.l(FX + bx * .4 + s * spread, hipY, kx, ky, 3, s < 0 ? legD : leg); g.l(kx, ky, fx, fy - 1, pro ? 2 : 3, pro ? '#a88a55' : s < 0 ? legD : leg); g.r(fx - 1.5 + (side > 0 ? 0 : side < 0 ? -1 : 0), fy - 1, side ? 4 : 3, 2, pro ? '#6a5433' : boot);
  };
  // arms: hand positions follow the true aim angle, so eight directions read correctly
  const main = side < 0 || (back && !side) ? -1 : 1, shX = s => X + s * (side ? 1.6 : bw + 1), W = o.weapon, two = W === 'spear' || W === 'hammer';
  const pose = s => {
    const isM = s === main; let hx = shX(s) + s * .8, hy = shY + 9, wa = th + .9 * (side || 1);
    if (anim === 'walk' || anim === 'run') { hx += -step * s * (side ? 4.6 : .8) * (side || 1); hy -= Math.abs(step) * (anim === 'run' ? 3 : 1.2); }
    if (anim === 'idle') hy += by * .3;
    if (anim === 'block') { hx = X + cx * 7 + -cy * s * 2.4; hy = shY + 3 + cy * 4 + (isM ? -1 : 1); wa = th - 1.5; }
    if (anim === 'cast') { const e = ease((f + 1) / 4); hx = X + cx * 10 * e - cy * s * 3; hy = shY + 3 + cy * 7 * e - 2 * e; wa = th; }
    if (anim === 'mend' || anim === 'still') { hx = X + s * 2; hy = shY + 6; wa = -Math.PI / 2; } if (anim === 'hurt') { hx = shX(s) + s * 5; hy = shY + 3; } if (anim === 'dodge') { hx = X + cx * 4 + s * 2; hy = shY + 7; }
    if (atk) {
      const R = (a, r) => { hx = X + Math.cos(a) * r; hy = shY + 3 + Math.sin(a) * r * .8; wa = a; }, w = Math.max(0, ph), arm = 11;
      if (kick) { hx = shX(s) + s * 3 - cx * 2; hy = shY + 5; } else if (['jab', 'cross', 'thrust', 'grab'].includes(anim)) { const lead = (anim === 'cross') !== isM || (W && isM) || anim === 'grab'; if (lead) { R(th, lerp(2, anim === 'thrust' ? 13 : arm + 1, (ph + 1) / 2)); if (anim === 'grab') hy += s; } else R(th + s * .5, W && two ? 5 : 4); wa = th; }
      else if (anim === 'hook') isM ? R(th + lerp(-1.9, .5, (ph + 1) / 2) * main, arm) : R(th, 4); else if (anim === 'haymaker') isM ? R(th + lerp(-2.6, .15, (ph + 1) / 2) * main, arm + 1.5 * w) : R(th + .4, 5 - w * 3);
      else if (anim === 'slash' || anim === 'back') { const k = anim === 'back' ? -1 : 1, a = th + lerp(-2, 1.5, (ph + 1) / 2) * k; isM || two ? R(a, isM ? 10 : 6) : R(th + 2, 5); wa = a; }
      else if (anim === 'spin') { const a = th + (ph + 1) * Math.PI; R(a, isM ? 9 : 5); } else if (anim === 'overhead') { const e = (ph + 1) / 2; if (isM || two) { hx = X + cx * lerp(-4, 12, e) + (isM ? 0 : s); hy = lerp(shY - 9, shY + 8 + cy * 6, e); wa = lerp(-Math.PI / 2 - .5 * (side || 1), side ? (side > 0 ? .3 : Math.PI - .3) : cy > 0 ? 1.57 : -1.57, e); if (side < 0) wa = lerp(-Math.PI / 2 + .5, -Math.PI - .3 + .6 * 0, e); } else R(th + 2, 5); }
    }
    return [hx, hy, wa];
  };
  const armAt = s => {
    const nm = s === main ? 'rarm' : 'larm', x0 = shX(s), y0 = shY + 1.5; if (lost.includes(nm)) { g.l(x0, y0, x0 + s, y0 + 3, 3, s === main ? coat : coatD); g.p(x0 + s, y0 + 5, '#a04a44'); return; }
    const [hx, hy, wa] = pose(s), pro = pros.includes(nm), ex = (x0 + hx) / 2 + (atk ? 0 : s * .8), ey = (y0 + hy) / 2 + 1; if (s === main && W) weapon(g, W, hx, hy, wa, anim, two);
    g.l(x0, y0, ex, ey, 3, s === main ? coat : coatD); g.l(ex, ey, hx, hy, pro ? 2 : 3, pro ? '#a88a55' : tide && evo.includes('t2') ? '#c9c2a4' : s === main ? coat : coatD); g.r(hx - 1, hy - 1, 3, 3, pro ? '#c8a55e' : skin);
  };
  const extra = () => { if (!evo.includes('t3')) return; for (const s of [-1, 1]) { const w = atk ? Math.max(0, ph) : 0; g.l(X + s * 3, shY + 5, X + s * 8, shY + 4 + by, 2, skinD); g.l(X + s * 8, shY + 4 + by, X + s * 9 + cx * 9 * w, shY + 11 + cy * 8 * w - 4 * w, 2, skin); } };
  const torso = () => {
    const w = side ? bw - .5 : bw + .5, flare = anim === 'run' ? 2 : anim === 'walk' ? 1 : 0; for (let y = 0; y < 15; y++) { const k = y / 14, ww = w + (y > 8 ? (y - 8) * .45 : 0) - (y > 5 && y < 8 ? .5 : 0), ox = X - bx * k * .6 - (side ? side * flare * Math.max(0, k - .5) * 3 : 0); for (let x = -Math.round(ww); x <= Math.round(ww); x++) g.p(ox + x, shY + y, x < -ww + 1.6 ? coatD : x > ww - 1.4 && !back ? coatL : y > 12 ? coatD : coat); }
    if (!back) { const ox = X + (side ? side * 1.5 : 0); for (let y = 2; y < 14; y++) g.p(ox - bx * y / 24, shY + y, coatD); g.p(ox + 1, shY + 4, '#c8a55e'); g.p(ox + 1, shY + 8, '#c8a55e'); }
    g.l(X - w, shY + 8, X + w, shY + 8, 1, '#3a2c22'); g.l(X - w + 1, shY, X + w - 1, shY, 2, back ? coatD : shade(coat, -.15));
    if (!tide) { const lx = X + (side ? -side * 2 : -bw), ly = shY + 10 + (f % 2 && step ? 1 : 0); g.r(lx - 1, ly, 3, 3, '#5a4a32'); g.p(lx, ly + 1, '#ffd47a'); } // belt lantern
    if (evo.includes('t2')) { g.l(X - bw - 1, shY + 1, X - bw + 1, shY + 1, 2, '#d8d0b0'); g.l(X + bw - 1, shY + 1, X + bw + 1, shY + 1, 2, '#d8d0b0'); }
  };
  const head = () => {
    const hx = X + cx * 1.2 + bx * .25, hy = shY - 5 + (anim === 'hurt' ? 1 : 0); g.e(hx, hy, 4.3, 4.4, skin); if (!back) { g.l(hx - 3, hy + 4, hx + 3, hy + 4, 1, skinD); const ec = tide ? '#f4e9a0' : PAL.eyes[L.eyes], shut = anim === 'mend' || anim === 'still' || anim === 'hurt'; if (side) { g.r(hx + side * 2, hy, 1, shut ? 1 : 2, ec); if (cy > .3) g.r(hx - side, hy, 1, shut ? 1 : 2, ec); g.p(hx + side * 4.6, hy + 1, skin); } else { g.r(hx - 2, hy, 1, shut ? 1 : 2, ec); g.r(hx + 2, hy, 1, shut ? 1 : 2, ec); } if (L.scar === 1) g.l(hx + 1, hy - 2, hx + 3, hy + 2, 1, '#a8604f'); if (L.scar === 2) g.l(hx - 3, hy + 2, hx + 3, hy + 2, 1, skinD); if (L.scar === 3) { g.p(hx - 2, hy + 2, '#b06a50'); g.p(hx + 2, hy + 2, '#b06a50'); } }
    const hd = shade(hair, -.25), H = L.hair; if (H) { for (let y = -5; y <= (back ? 3 : -1); y++) for (let x = -5; x <= 5; x++) if ((x / 5) ** 2 + ((y + .3) / 5) ** 2 <= 1.05 && (back || y < -1 || (side ? x * side < -1 : Math.abs(x) > 3))) g.p(hx + x, hy + y, y > 0 || x < -2 ? hd : hair);
      if (H === 2) { g.r(hx - 4, hy - 6, 3, 2, hair); g.r(hx + 1, hy - 6, 3, 1, hair); } if (H === 3) { const s = side ? -side : 0; for (const k of side ? [s] : [-1, 1]) g.l(hx + k * 4, hy, hx + k * (4.6 + (step ? .8 : 0)), hy + 9, 2, hd); if (back) g.r(hx - 4, hy, 9, 9, hair); } if (H === 4) { g.e(hx - (side || 0) * 4, hy - 4 + (back ? 1 : 0), 2.4, 2.4, hair); } if (H === 5) { g.l(hx, hy - 7, hx, hy - 4, 3, hair); g.l(hx - side * 3, hy - 6, hx - side * 4, hy - 1, 2, hair); } if (H === 6) { g.e(hx, hy - 3, 5.6, 4, hair, hd); if (!back) { g.r(hx - 3, hy + 3, 7, 2, hd); g.e(hx, hy, 3, 1.6, skin); g.r(hx + (side || -2), hy, 1, 2, PAL.eyes[L.eyes]); if (!side) g.r(hx + 2, hy, 1, 2, PAL.eyes[L.eyes]); } } }
    if (L.hat === 1) { g.r(hx - 4, hy - 7, 9, 3, coatD); g.r(hx - 5, hy - 4, 11, 1, shade(coat, -.5)); g.p(hx + (side || 0) * 2, hy - 5, '#ffd47a'); } if (L.hat === 2) { g.e(hx, hy - 5, 4.4, 2.4, '#8f3b3b'); g.r(hx - 4, hy - 4, 9, 1, '#6a2a2a'); } if (L.hat === 3) { g.r(hx - 7, hy - 4, 15, 1, '#5a4a32'); g.e(hx, hy - 5, 4.4, 2.6, '#7a6444'); } if (L.hat === 4) { g.r(hx - 6, hy - 4, 13, 2, '#23242c'); g.r(hx - 4, hy - 7, 9, 3, '#2e303a'); g.p(hx, hy - 5, '#d9cfb4'); }
    if (tide) { for (const s of [-1, 1]) if (!side || s === -side) { g.p(hx + s * 5, hy, skinD); g.p(hx + s * 6, hy - 1, skinD); g.p(hx + s * 5, hy + 2, skinD); } if (evo.includes('t4')) { g.l(hx, hy - 5, hx + cx * 6, hy - 10, 1, skinD); g.r(hx + cx * 6 - 1, hy - 10, 3, 2, '#bff4e0'); } if (evo.includes('t6')) for (let i = -2; i <= 2; i++) g.l(hx + i * 2, hy - 5, hx + i * 3, hy - 9 - (i ? 0 : 2), 1, '#e8dcc0'); }
  };
  const near = main, far = -main; const behindW = cy < -.3; legAt(-1, 'lleg'); legAt(1, 'rleg'); if (behindW) { armAt(near); extra(); } armAt(far); torso(); if (!behindW) extra(); head(); if (!behindW) armAt(near);
  return g.outline().canvas();
}
function weapon(g, w, x, y, a, anim, two) {
  const c = Math.cos(a), s = Math.sin(a), rest = ['idle', 'walk', 'run', 'hurt', 'dodge'].includes(anim); if (rest) { a = c >= 0 ? -.9 : Math.PI + .9; if (w === 'knife') a = c >= 0 ? .5 : Math.PI - .5; } const C = Math.cos(a), S = Math.sin(a) * (rest ? 1 : .85), at = r => [x + C * r, y + S * r];
  if (w === 'knife') { g.l(...at(1), ...at(8), 1, '#dfe6e6'); g.l(...at(2), ...at(6), 2, '#a9b6ba'); g.p(...at(1), '#c8a55e'); }
  if (w === 'blade') { g.l(...at(-2), ...at(1), 2, '#5a4030'); g.l(...at(2), ...at(16), 2, '#9fb0b6'); g.l(...at(3), ...at(17), 1, '#eaf2f0'); const [gx, gy] = at(2); g.l(gx - S * 2.5, gy + C * 2.5, gx + S * 2.5, gy - C * 2.5, 1, '#c8a55e'); }
  if (w === 'spear') { g.l(...at(rest ? -12 : -11), ...at(15), 1, '#8a6a42'); g.l(...at(15), ...at(21), 1, '#eaf2f0'); g.l(...at(16), ...at(18), 3, '#b9c6c8'); }
  if (w === 'hammer') { g.l(...at(-6), ...at(12), 2, '#7a5a3a'); const [hx, hy] = at(13); g.l(hx - S * 4, hy + C * 4, hx + S * 4, hy - C * 4, 6, '#5f6870'); g.l(hx - S * 4 - 1, hy + C * 4 - 1, hx + S * 4 - 1, hy - C * 4 - 1, 2, '#8d989e'); }
}

// ---- creatures. frame 0-3 loops; u is the attack phase, 0 when calm
export function beast(art, face, anim, u, clock, seed = 0) {
  const f = (clock / 150 | 0) % 4, a = anim === 'walk' || anim === 'idle' ? 0 : u < .4 ? 1 : u < .62 ? 2 : 3, mv = anim === 'walk' ? 1 : 0, fl = face ? 1 : 0;
  return memo(`b${art}${fl}${f}${a}${mv}${anim === 'hurt' ? 'h' : ''}${art === 'kelp' ? seed % 3 : ''}`, () => { const c = BEASTS[art](f, a, mv, anim === 'hurt'); if (!fl) return c; const d = mk(c.width, c.height), g = d.getContext('2d'); g.translate(c.width, 0); g.scale(-1, 1); g.drawImage(c, 0, 0); return d; });
}
const S4 = [0, 1, 0, -1];
const BEASTS = {
  crab(f, a, mv) { const g = new Grid(36, 28), y = 18 - (f & 1), s = mv ? S4[f] * 2 : 0; for (const i of [-3, -1, 1, 3]) { g.l(18 + i * 2, y + 2, 18 + i * 4 + s * Math.sign(i), 25, 1, '#6b3a3e'); } g.e(18, y, 9, 6, '#a8585a', '#7d3f45'); for (const [x, q] of [[13, -3], [18, -5], [23, -2]]) g.p(x, y + q, '#d99a86'); const c = a === 2 ? 7 : a === 1 ? -3 : 0; g.l(25, y, 28 + c, y - 3, 2, '#a8585a'); g.e(29 + c, y - 4, 3, 3, '#c26d66'); g.p(31 + c, y - 5, null); g.l(11, y, 8, y - 2, 2, '#7d3f45'); g.e(7, y - 3, 2.4, 2.4, '#a8585a'); g.r(20, y - 9, 1, 4, '#7d3f45'); g.r(24, y - 8, 1, 4, '#7d3f45'); g.r(20, y - 10, 2, 2, '#f4e9a0'); g.r(24, y - 9, 2, 2, '#f4e9a0'); return g.outline().canvas(); },
  kelp(f, a, mv) { const g = new Grid(48, 52), c = ['#4a6b3f', '#37532f', '#6d8f4c'], s = S4[f]; for (const i of [-1, 1]) g.l(24 + i * 3, 34, 24 + i * 5 + (mv ? s * i * 2 : 0), 48, 3, c[1]); for (let i = -3; i <= 3; i++) g.l(24 + i * 2, 12 + Math.abs(i), 24 + i * 3 + s * (i & 1 ? 1 : -1), 41 - Math.abs(i) * 2, 3, c[(i + 3) % 3]); g.e(24, 14, 6, 6, c[1]); g.r(25, 13, 2, 3, '#f0d060'); g.r(29, 13, 2, 3, '#f0d060'); const r = a === 1 ? [16, 4] : a === 2 ? [44, 27] : [33, 33 + s]; g.l(28, 21, ...r, 3, c[2]); g.l(20, 21, a === 2 ? 36 : 14, a === 2 ? 34 : 34 - s, 3, c[1]); for (const [x, y] of [[20, 24], [27, 30], [23, 36]]) g.e(x, y, 1.6, 1.6, '#a8b45a'); return g.outline().canvas(); },
  eel(f, a, mv) { const g = new Grid(52, 30), L = a === 2 ? 5 : a === 1 ? -3 : 0; for (let i = 0; i < 26; i++) g.e(9 + i + L * i / 26, 15 + Math.sin(i * .34 + f * 1.57) * 2.2, 1.6 + Math.sin(i / 26 * 3) * 3, 1.6 + Math.sin(i / 26 * 3) * 3.2, '#3e5f6e', '#c4b88a'); for (const [x, q] of [[17, 0], [21, 2], [31, 1], [34, 3]]) { const s = mv ? S4[(f + q) % 4] * 3 : 0; g.l(x, 18, x + s, 26, 2, '#2c4552'); } g.e(38 + L, 13, 6, 4.4, '#4c7384', '#c4b88a'); g.l(39 + L, 16, 45 + L, a === 1 ? 19 : 16, 1, '#e8f0e8'); g.r(40 + L, 11, 2, 2, '#ffe08a'); g.l(16, 9, 30, 8 + (f & 1), 1, '#7fa8b0'); return g.outline().canvas(); },
  jelly(f, a) { const g = new Grid(40, 46), y = 16 + S4[f], q = a === 1 ? 2 : a === 2 ? -2 : 0; for (let i = -3; i <= 3; i++) for (let j = 0; j < 16 + (i & 1) * 4; j++) g.p(20 + i * 2.6 + Math.sin(j * .5 + f * 1.57 + i) * 1.4, y + 4 + j, i & 1 ? '#c98fb5' : '#8f6a9e'); g.e(20, y, 10 + q, 8 - q * .6, '#d8a8c8', '#a878a8'); g.e(17, y - 3, 3, 2, '#f6dcea'); g.l(11, y + 5, 29, y + 5, 1, '#f0c8dc'); g.r(17, y + 1, 2, 2, '#3a2440'); g.r(23, y + 1, 2, 2, '#3a2440'); return g.outline('#33203a').canvas(); },
  brute(f, a, mv) { const g = new Grid(68, 60), s = mv ? S4[f] * 2 : 0, b = f & 1, C = '#6c7466', D = '#4b5349'; g.l(28, 42, 26 + s, 55, 7, D); g.l(38, 42, 40 - s, 55, 7, C); g.e(33, 32 + b, 14, 14, C, D); g.e(40, 19 + b, 6, 5, D); g.r(41, 18 + b, 2, 2, '#ffb060'); g.r(45, 18 + b, 2, 2, '#ffb060'); for (const [x, y, r] of [[25, 24, 4], [32, 20, 5], [22, 32, 3.4], [30, 34, 3], [38, 30, 3.4]]) { g.e(x, y + b, r, r, '#c9c2a4', '#97917a'); g.e(x, y + b, r / 3, r / 3, '#2c2a26'); } const h = a === 1 ? [30, 6] : a === 2 ? [58, 40] : [50, 44 + b]; g.l(42, 28 + b, ...h, 6, C); g.e(...h, 6, 6, '#c9c2a4', '#97917a'); g.l(22, 28 + b, a === 2 ? 34 : 14, 44 + b, 6, D); return g.outline().canvas(); },
  shade(f, a) { const g = new Grid(48, 56), y = S4[f], R = '#4a5f8a', Q = '#7f9fc4'; for (let i = 0; i < 26; i++) { const w = 4 + i * .28 + Math.sin(i * .6 + f * 1.57); for (let x = -w; x <= w; x++) if (i < 20 || (Math.round(x) + i) % 3) g.p(24 + x + Math.sin(i * .3 + f) * 1.2, 20 + y + i, x < -w * .3 ? '#35466c' : x > w * .5 ? Q : R); } g.e(24, 14 + y, 5, 6, '#c4d4e4', '#94a9c4'); g.r(23, 13 + y, 2, 3, '#101826'); g.r(27, 13 + y, 2, 3, '#101826'); g.r(24, 18 + y, 3, a ? 4 : 1, '#101826'); for (let i = 0; i < 18; i++) { g.p(18 - Math.sin(i * .4 + f) * 2, 9 + y + i, '#22304c'); g.p(17 - Math.sin(i * .4 + f) * 2, 9 + y + i, '#2e4064'); } g.l(18, 8 + y, 29, 8 + y, 3, '#22304c'); const h = a === 2 ? [42, 22] : a === 1 ? [30, 8] : [35, 32]; g.l(28, 23 + y, ...h, 2, '#c4d4e4'); return g.outline('#18203a').canvas(); },
  verger(f, a, mv) { const g = new Grid(84, 86), y = f & 1, s = mv ? S4[f] * 2 : 0, R = '#3a3f4e', D = '#282c39'; for (let i = 0; i < 48; i++) { const w = 7 + i * .26; for (let x = -w; x <= w; x++) if (i < 42 || Math.round(x + s) % 4) g.p(38 + x + s * i / 48, 30 + y + i, x < -w * .4 ? D : x > w * .6 ? '#555c70' : R); } g.l(38, 34, 38 + s, 74, 3, '#7a6a3e'); g.e(38, 22 + y, 8, 9, '#aeb8a8', '#7c887c'); g.r(38, 20 + y, 3, 4, '#0e1420'); g.r(44, 20 + y, 2, 4, '#0e1420'); g.l(38, 28 + y, 44, 28 + y, 1, '#0e1420'); g.l(30, 14 + y, 46, 14 + y, 5, D); g.e(38, 9 + y, 5, 6, D); const h = a === 1 ? [30, 12] : a === 2 ? [66, 62] : [60, 46 + y], t = a === 1 ? [18, 4] : a === 2 ? [74, 68] : [66, 20 + y]; g.l(46, 36, ...h, 6, R); g.l(...h, ...t, 3, '#7a5a3a'); g.e(...t, 8, 7, '#b08a40', '#7c5f2a'); g.l(t[0] - 7, t[1] + 6, t[0] + 7, t[1] + 6, 2, '#d8b45e'); g.l(30, 36, 24, 54, 5, D); return g.outline().canvas(); },
  matriarch(f, a) { const g = new Grid(120, 100), y = S4[f], C = '#b8566a', D = '#7f3850'; for (let i = 0; i < 9; i++) { const b = i / 8 * Math.PI, r = 48 + S4[(f + i) % 4] * 2 + (a === 2 ? 5 : a === 1 ? -7 : 0); g.l(60, 72, 60 - Math.cos(b) * r, 82 + Math.sin(b) * 12, 5, i & 1 ? D : C); g.e(60 - Math.cos(b) * r, 82 + Math.sin(b) * 12, 3, 3, '#e8a090'); } g.e(60, 62 + y, 28, 24, C, D); for (const [x, h, k] of [[38, 26, 5], [48, 38, 6], [60, 46, 7], [72, 36, 6], [82, 24, 5]]) { g.l(x, 54 + y, x + (x - 60) * .3, 54 - h + y, k, x % 4 ? '#d8786e' : C); g.e(x + (x - 60) * .3, 54 - h + y, k * .7, k * .7, '#f0b89a'); } g.e(60, 64 + y, 14, a ? 9 : 5, '#2a1424'); for (let i = -4; i <= 4; i++) { g.p(60 + i * 3, 64 + y - (a ? 7 : 4), '#f4ead0'); g.p(60 + i * 3, 64 + y + (a ? 7 : 4), '#f4ead0'); } for (const [x, q] of [[44, 50], [52, 46], [68, 46], [76, 50]]) { g.e(x, q + y, 3, 3, '#ffe08a'); g.r(x, q + y - 1, 1, 3, '#2a1424'); } return g.outline('#26101e').canvas(); },
  ninth(f, a, mv) { const g = new Grid(100, 100), y = S4[f], C = '#2f6f7c', D = '#1c4656', L = '#7fd0cc', W = '#e8fff6'; for (let i = 0; i < 40; i++) { const w = 20 - i * .3 + Math.sin(i * .5 + f * 1.57) * 2; for (let x = -w; x <= w; x++) g.p(46 + x, 90 - i + y * .3, x < -w * .4 ? D : x > w * .5 ? '#4696a0' : C); } g.e(46, 44 + y, 15, 13, C, D); for (let i = 0; i < 30; i++) { const b = i / 30 * 3.6 - 2.6; g.e(46 + Math.cos(b) * (20 + i * .16), 32 + y + Math.sin(b) * 17, 3 - i * .05, 3 - i * .05, i % 3 ? L : W); } g.e(47, 32 + y, 8, 9, '#d8e8e0', '#9fc0bc'); g.r(46, 30 + y, 2, 5, '#0c2430'); g.r(51, 30 + y, 2, 5, '#0c2430'); g.r(47, 38 + y, 5, a ? 4 : 1, '#0c2430'); const h = a === 1 ? [58, 14] : a === 2 ? [90, 54] : [74, 64 + y]; g.l(56, 46 + y, ...h, 5, C); g.l(...h, h[0] + (a === 2 ? 8 : 4), h[1] + 7, 3, W); g.l(36, 46 + y, a === 2 ? 64 : 20, a === 2 ? 62 : 66 - y, 5, D); for (let i = 0; i < 12; i++) g.p(28 + i * 3.4, 90 + ((i + f) & 1), W); return g.outline('#0c2430').canvas(); },
  post() { const g = new Grid(28, 40); g.l(14, 12, 14, 36, 5, '#8a6a42'); g.l(6, 18, 22, 18, 3, '#7a5a3a'); g.e(14, 9, 5, 5, '#b9a27a', '#97825c'); g.l(10, 24, 18, 24, 2, '#d9cfb4'); g.p(12, 9, '#3a2c22'); g.p(16, 9, '#3a2c22'); return g.outline().canvas(); },
  lure(f) { const g = new Grid(28, 40), y = f & 1; g.e(14, 12 + y, 4, 4, '#ffe9a8'); for (let i = 0; i < 18; i++) g.l(14 - 3 - i * .15, 17 + i + y, 14 + 3 + i * .15, 17 + i + y, 1, (i + f) % 3 ? '#f0a94a' : '#ffd47a'); return g.outline('#a8582a').canvas(); },
  board() { const g = new Grid(40, 40); g.l(7, 10, 7, 37, 3, '#5a4030'); g.l(33, 10, 33, 37, 3, '#5a4030'); g.r(4, 8, 32, 19, '#8a6a42'); g.r(4, 25, 32, 2, '#6a5033'); for (const [x, y, w, h] of [[7, 11, 7, 9], [16, 10, 8, 7], [26, 12, 7, 10], [17, 19, 6, 5]]) { g.r(x, y, w, h, '#e2d8bc'); g.r(x + 1, y + 2, w - 3, 1, '#8d8470'); g.r(x + 1, y + 4, w - 2, 1, '#8d8470'); g.p(x + w / 2, y, '#8f3b3b'); } return g.outline().canvas(); },
};

// ---- scenery
const OBJ = {
  house(v) { // a ship's hull turned over to make a roof
    const g = new Grid(100, 84), R = ['#7a4a38', '#46626a', '#6b6a4a', '#5d4560'][v % 4], D = shade(R, -.25), wall = ['#b7a98a', '#a59c86', '#c0ae8c'][v % 3]; g.r(6, 48, 88, 33, wall); g.r(6, 74, 88, 7, shade(wall, -.25)); for (let x = 6; x < 94; x += 11) g.r(x, 48, 1, 33, shade(wall, -.18));
    for (let y = 0; y < 40; y++) { const w = 50 * Math.sqrt(Math.min(1, (y + 4) / 40)) + 0; for (let x = -w; x < w; x++) g.p(50 + x, 13 + y, y % 6 === 5 ? D : x > w - 3 ? D : y < 3 ? shade(R, .2) : (Math.round(x) + (y / 6 | 0) * 9) % 23 === 0 ? D : R); } g.r(1, 52, 98, 2, shade(R, -.45)); g.l(50, 6, 50, 14, 3, '#4a3a2c');
    const dx = v % 2 ? 24 : 62; g.r(dx, 58, 13, 23, '#3a2c26'); g.r(dx + 1, 59, 11, 22, '#5a4030'); g.p(dx + 10, 70, '#c8a55e'); for (const wx of v % 2 ? [48, 70] : [16, 38]) { g.r(wx, 58, 12, 11, '#3a2c26'); g.r(wx + 1, 59, 10, 9, v % 3 ? '#f2c66a' : '#51707a'); g.r(wx + 6, 59, 1, 9, '#3a2c26'); g.r(wx + 1, 63, 10, 1, '#3a2c26'); } if (v % 3 === 0) { g.e(dx + 6, 50, 5, 4, '#c8a55e', '#8a6a42'); } return g.outline('#1d1a20').canvas();
  },
  kelp(v) { const g = new Grid(30, 58), c = ['#4c6e42', '#3a5836', '#62854a', '#54703a']; for (let i = 0; i < 4; i++) for (let y = 0; y < 44 - i * 5; y++) { const x = 8 + i * 4.6 + Math.sin(y * .22 + i * 2 + v) * 2.4; g.p(x, 54 - y, c[(i + v) % 4]); g.p(x + 1, 54 - y, c[1]); if (y % 6 === 3) { const s = (y / 6 | 0) & 1 ? 1 : -1; g.l(x, 54 - y, x + s * 5, 50 - y, 2, c[(i + v + 1) % 4]); } } g.e(15, 54, 8, 2.4, '#5d5546'); return g.outline('#1c2a20').canvas(); },
  rock(v) { const g = new Grid(28, 28); g.e(14, 17, 9 + v % 2, 8, '#7d8078', '#5a5e5a'); g.e(11, 13, 5, 3.6, '#9da096'); g.l(17, 14, 20, 20, 1, '#4a4e4c'); return g.outline().canvas(); },
  coral(v) { const g = new Grid(30, 36), c = ['#c26d6a', '#c98a55', '#a8688f', '#6fa09a'][v]; const br = (x, y, a, l, w) => { if (l < 3) { g.e(x, y, 1.4, 1.4, shade(c, .35)); return; } const X = x + Math.cos(a) * l, Y = y + Math.sin(a) * l; g.l(x, y, X, Y, w, w > 2 ? c : shade(c, .12)); br(X, Y, a - .55, l * .66, w - 1 || 1); br(X, Y, a + .5, l * .62, w - 1 || 1); }; br(15, 32, -1.57, 10, 4); return g.outline().canvas(); },
  crates(v) { const g = new Grid(32, 36), b = (x, y) => { g.r(x, y, 14, 13, '#8f6d42'); g.r(x, y, 14, 2, '#b08a55'); g.r(x, y + 6, 14, 1, '#6a5033'); g.l(x + 1, y + 3, x + 12, y + 11, 1, '#6a5033'); }; b(2, 20); b(15, 21); if (v % 2) b(9, 8); else { g.e(9, 15, 5, 3, '#6a5033'); g.r(4, 15, 11, 5, '#7a5a3a'); } return g.outline().canvas(); },
  ribs(v) { const g = new Grid(48, 56), c = '#d6ccb0', d = '#a39a80'; for (let i = 0; i < 3; i++) for (let k = 0; k < 22; k++) { const t = k / 21; g.e(6 + i * 13 + Math.sin(t * 2.2) * 9, 52 - t * (42 - i * 5), 2 - t, 2 - t, k % 7 ? c : d); } return g.outline('#2a2622').canvas(); },
  pillar() { const g = new Grid(28, 60); g.r(6, 6, 16, 50, '#7f8790'); g.r(6, 6, 4, 50, '#5d646e'); g.r(18, 6, 3, 50, '#a2abb2'); g.r(3, 3, 22, 5, '#98a1a8'); g.r(3, 52, 22, 5, '#6a727c'); for (let y = 14; y < 50; y += 9) g.r(6, y, 16, 1, '#5d646e'); g.e(9, 40, 4, 6, '#4c6e42'); return g.outline().canvas(); },
  lamp() { const g = new Grid(20, 48); g.l(10, 14, 10, 45, 2, '#3a3a42'); g.r(6, 43, 9, 3, '#2c2c34'); g.r(6, 5, 9, 9, '#3a3a42'); g.r(7, 6, 7, 7, '#ffd47a'); g.r(9, 8, 3, 4, '#fff4cc'); g.r(5, 3, 11, 2, '#2c2c34'); return g.outline().canvas(); },
  u_lamp() { const g = new Grid(20, 48); g.l(10, 14, 10, 45, 2, '#3a3a42'); g.r(6, 43, 9, 3, '#2c2c34'); g.r(6, 5, 9, 9, '#3a3a42'); g.r(7, 6, 7, 7, '#2a3440'); g.r(5, 3, 11, 2, '#2c2c34'); return g.outline().canvas(); },
  u_trace() { const g = new Grid(28, 18); for (let i = 0; i < 16; i++) { const a = i / 16 * 6.28; g.p(14 + Math.cos(a) * 9, 9 + Math.sin(a) * 5, '#e8fff6'); } g.l(8, 9, 20, 9, 1, '#9fe0d8'); g.l(14, 6, 14, 12, 1, '#9fe0d8'); return g.canvas(); },
  u_ledger() { const g = new Grid(22, 20); g.r(3, 5, 16, 11, '#7a2e33'); g.r(5, 6, 13, 8, '#e2d8bc'); g.r(11, 5, 1, 11, '#5a2026'); return g.outline().canvas(); },
  u_crate() { const g = new Grid(22, 22); g.r(3, 5, 16, 13, '#a8623a'); g.r(3, 5, 16, 2, '#d08a55'); g.r(8, 9, 6, 5, '#e2d8bc'); return g.outline().canvas(); },
  u_page() { const g = new Grid(16, 14); g.l(3, 4, 11, 2, 1, '#f2ead0'); g.r(3, 4, 10, 7, '#f2ead0'); g.r(5, 6, 6, 1, '#8d8470'); g.r(5, 8, 5, 1, '#8d8470'); return g.outline().canvas(); },
  u_chest() { const g = new Grid(26, 24); g.r(3, 10, 20, 11, '#7a5a3a'); g.e(13, 10, 10, 5, '#96703f'); g.r(3, 11, 20, 1, '#c8a55e'); g.r(12, 11, 3, 4, '#e8c878'); return g.outline().canvas(); },
  u_n_fibre() { const g = new Grid(22, 24); for (let i = 0; i < 5; i++) g.l(11, 21, 4 + i * 3.5, 5 + Math.abs(i - 2) * 3, 1, i & 1 ? '#a8c46a' : '#7fa04c'); return g.outline().canvas(); },
  u_n_iron() { const g = new Grid(24, 22); g.e(12, 13, 9, 7, '#6a6460', '#4c4846'); for (const [x, y] of [[8, 11], [13, 9], [16, 14], [10, 16]]) g.r(x, y, 3, 2, '#d08a55'); return g.outline().canvas(); },
  u_n_sand() { const g = new Grid(24, 18); g.e(12, 12, 9, 4, '#dccf9f', '#b8a878'); g.p(8, 9, '#ffffff'); g.p(14, 10, '#ffffff'); g.l(16, 3, 17, 9, 1, '#a9dfe6'); g.l(12, 5, 13, 9, 1, '#d8f4f4'); return g.outline().canvas(); },
};
export const obj = (k, v = 0) => memo('o' + k + v, () => OBJ[k](v));
export { mk };
