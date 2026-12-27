import { MAP, TS, W, H, T, REGIONS, PIT, tileAt, regionAt } from '../shared/map.js';
import { STATUS, CALLINGS, ENEMIES } from '../shared/data.js';
import { man, beast, obj, mk, MW, MH, FX, FY } from './sprites.js';

const hash = (x, y) => { let h = x * 374761393 + y * 668265263 | 0; h = (h ^ h >>> 13) * 1274126177 | 0; return ((h ^ h >>> 16) >>> 0) / 4294967296; };
const G = { [T.SAND]: ['#b39e78', '#a8936d', '#c0ac86'], [T.MUD]: ['#6f6a58', '#655f4f', '#7b7663'], [T.COBBLE]: ['#77777a', '#66666b', '#898a8b'], [T.PLANK]: ['#8c7252', '#7a6246', '#9b8160'], [T.DEEP]: ['#1d3f4d', '#1a3845', '#275264'], [T.WALL]: ['#4f535d', '#3f434d', '#666b75'], [T.SHALLOW]: ['#4f7f86', '#47747b', '#6a9a9c'], [T.TILE]: ['#5f6770', '#545b64', '#6d767f'], [T.DARK]: ['#46484a', '#3d3f41', '#525557'], [T.ROAD]: ['#4a4c56', '#42444e', '#555762'] };
const chunks = new Map(), CH = 16;
const baseOf = (x, y) => { const t = x < 0 || y < 0 || x >= W || y >= H ? T.DEEP : MAP.t[y * W + x]; if (G[t]) return t; const g = REGIONS.find(g => x >= g.x && y >= g.y && x < g.x + g.w && y < g.y + g.h); return g ? g.ground : T.SAND; };
function chunk(cx, cy) {
  const k = cx + ',' + cy; if (chunks.has(k)) return chunks.get(k); if (chunks.size > 60) chunks.clear();
  const c = mk(CH * TS, CH * TS), g = c.getContext('2d'), P = (x, y, w, h, s) => { g.fillStyle = s; g.fillRect(x, y, w, h); };
  for (let j = 0; j < CH; j++) for (let i = 0; i < CH; i++) {
    const x = cx * CH + i, y = cy * CH + j, t = baseOf(x, y), [a, b, l] = G[t], X = i * TS, Y = j * TS, r = hash(x, y); P(X, Y, TS, TS, a);
    for (let n = 0; n < 7; n++) { const u = hash(x * 7 + n, y * 13 - n), v = hash(x * 3 - n, y * 5 + n * 9); P(X + (u * 14 | 0), Y + (v * 15 | 0), n < 3 ? 2 : 1, 1, n & 1 ? b : l); }
    if (t === T.COBBLE) for (let q = 0; q < 4; q++) for (let p = 0; p < 2; p++) { const o = q & 1 ? 4 : 0, sx = X + (p * 8 + o) % 16, sy = Y + q * 4; P(sx, sy, 7, 3, hash(x * 5 + p, y * 5 + q) < .3 ? l : a); P(sx, sy + 3, 8, 1, b); P(sx + 7, sy, 1, 4, b); }
    if (t === T.PLANK) for (let q = 0; q < 4; q++) { P(X, Y + q * 4 + 3, TS, 1, '#5d4a35'); P(X + (hash(x, y * 4 + q) * 15 | 0), Y + q * 4, 1, 3, '#5d4a35'); }
    if (t === T.TILE || t === T.DARK) { P(X, Y + 15, TS, 1, b); P(X + 15, Y, 1, TS, b); if (r < .12) { P(X + 3, Y + 5, 5, 1, b); P(X + 7, Y + 6, 1, 4, b); } if (r > .93 && t === T.TILE) P(X + 4, Y + 4, 8, 8, '#4f6a5a'); }
    if (t === T.WALL) { const open = baseOf(x, y + 1) !== T.WALL; P(X, Y, TS, TS, '#5f646e'); P(X, Y, TS, 2, '#7a808a'); if (open) { P(X, Y + 6, TS, 10, '#3f434d'); for (let q = 0; q < 2; q++) { P(X, Y + 10 + q * 5, TS, 1, '#2f323a'); P(X + (q ? 4 : 11), Y + 6 + q * 5, 1, 5, '#2f323a'); } } }
    if (t === T.SAND) { if (r < .1) { P(X + 4, Y + 8, 8, 1, b); P(X + 6, Y + 9, 7, 1, l); } else if (r > .975) { P(X + 6, Y + 7, 4, 3, '#e6dcc4'); P(X + 7, Y + 6, 2, 1, '#e6dcc4'); P(X + 7, Y + 9, 1, 1, '#b08a7a'); } else if (r > .955) { P(X + 5, Y + 9, 6, 1, '#d6ccb0'); P(X + 4, Y + 8, 1, 3, '#d6ccb0'); P(X + 7, Y + 7, 1, 5, '#d6ccb0'); } }
    if (t === T.MUD) { if (r < .07) { P(X + 3, Y + 6, 9, 4, '#4f6468'); P(X + 4, Y + 5, 7, 1, '#4f6468'); P(X + 5, Y + 7, 4, 1, '#7a9496'); } else if (r > .92) { P(X + 6, Y + 5, 1, 6, '#5d7a48'); P(X + 9, Y + 7, 1, 4, '#5d7a48'); P(X + 7, Y + 8, 2, 1, '#6d8f4c'); } }
    if (t !== T.DEEP && t !== T.SHALLOW && t !== T.WALL) for (const [dx, dy, ex, ey, ew, eh] of [[0, -1, 0, 0, 16, 1], [0, 1, 0, 15, 16, 1], [-1, 0, 0, 0, 1, 16], [1, 0, 15, 0, 1, 16]]) { const o = baseOf(x + dx, y + dy); if (o !== t && G[o] && o < t && o !== T.WALL) for (let q = 0; q < 16; q += 2) if (hash(x * 16 + q, y * 16 + dx + dy * 3) < .6) P(X + (ew > 1 ? q : ex + (dx > 0 ? -1 : 0)), Y + (eh > 1 ? q : ey + (dy > 0 ? -1 : 0)), 2, 2, G[o][0]); }
  }
  chunks.set(k, c); return c;
}
const buckets = new Map(); for (const o of MAP.objs) { const k = (o.x >> 7) + ',' + (o.y >> 7); (buckets.get(k) || buckets.set(k, []).get(k)).push(o); }
const HIGHBG = { anchor: ['#14303f', '#1d4252'], glass: ['#5e9298', '#77adb0'], chart: ['#b89c6c', '#c9af80'], bell: ['#3b3020', '#4c3e29'], lantern: ['#2a2140', '#372b52'], rust: ['#6e3018', '#843c20'] };

export class Renderer {
  constructor(cv) { this.cv = cv; this.g = cv.getContext('2d'); this.lo = mk(1, 1); this.l = this.lo.getContext('2d'); this.li = mk(1, 1); this.lg = this.li.getContext('2d'); this.parts = []; this.texts = []; this.rings = []; this.says = new Map(); this.shake = 0; this.freeze = 0; this.flash = 0; this.dark = 0; this.resize(); }
  resize() { const d = Math.min(2, devicePixelRatio || 1), w = innerWidth, h = innerHeight; this.cv.width = w * d; this.cv.height = h * d; this.s = Math.max(1, Math.round(Math.max(w * d / 440, h * d / 270))); if (Math.min(w, h) < 520) this.s = Math.max(2, Math.round(Math.min(w, h) * d / 215)); this.w = Math.ceil(w * d / this.s); this.h = Math.ceil(h * d / this.s); this.d = d; this.lo.width = this.li.width = this.w; this.lo.height = this.li.height = this.h; }
  toWorld(px, py) { return [px * this.d / this.s + this.cx, py * this.d / this.s + this.cy]; }
  spark(x, y, n, c, sp = 60, life = .4, g = 0) { for (let i = 0; i < n && this.parts.length < 500; i++) { const a = Math.random() * 6.28, v = sp * (.3 + Math.random()); this.parts.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, t: life * (.5 + Math.random() * .7), c: Array.isArray(c) ? c[i % c.length] : c, s: Math.random() < .3 ? 2 : 1, g }); } }
  ring(x, y, r, c, t = .35) { this.rings.push({ x, y, r, c, t, T: t }); }
  event(v, me) {
    const near = me && Math.hypot(v.x - me.x, v.y - me.y) < 160;
    switch (v.k) {
      case 'hit': { const mine = v.i === me?.i; if (v.n >= 2) this.texts.push({ x: v.x + (Math.random() - .5) * 10, y: v.y - 16, t: v.n, c: mine ? '#ff8f7a' : v.c === 2 ? '#e8fff6' : v.c === 1 ? '#a9e0ea' : v.c === 3 ? '#a0a4a8' : '#f6ead0', big: v.c === 2 || v.h, l: .75 }); if (v.a !== undefined) for (let i = 0; i < (v.h ? 9 : 5); i++) { const a = v.a + (Math.random() - .5) * 1.3, s = 60 + Math.random() * 120; this.parts.push({ x: v.x, y: v.y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, t: .22, c: i & 1 ? '#fff4d8' : '#e0a86a', s: 1 }); } if (near && v.h) { this.shake = Math.max(this.shake, 2); this.freeze = Math.max(this.freeze, .035); } break; }
      case 'whitecap': this.freeze = .085; this.shake = 5; this.flash = .12; this.texts.push({ x: v.x, y: v.y - 34, t: 'WHITECAP', c: '#e8fff6', big: 1, l: 1.1 }); this.rings.push({ x: v.x, y: v.y, r: 46, c: '#e8fff6', t: .5, T: .5, wave: 1 }); this.spark(v.x, v.y, 40, ['#ffffff', '#7fd0cc', '#2f9a9c'], 190, .5, 160); break;
      case 'parry': this.ring(v.x, v.y, 18, '#fff4cc', .22); this.spark(v.x, v.y - 6, 12, ['#fff4cc', '#ffd47a'], 130, .25); this.freeze = .06; break;
      case 'block': this.spark(v.x, v.y - 6, 4, '#c8d0d0', 70, .2); break; case 'gbreak': this.spark(v.x, v.y - 6, 18, ['#c8d0d0', '#7a8088'], 120, .5, 200); this.texts.push({ x: v.x, y: v.y - 30, t: 'GUARD BROKEN', c: '#e08a7a', l: .9 }); break;
      case 'pdodge': this.ring(v.x, v.y, 20, '#a9e0ea', .3); this.texts.push({ x: v.x, y: v.y - 30, t: 'Slipped', c: '#a9e0ea', l: .6 }); break; case 'miss': this.texts.push({ x: v.x, y: v.y - 24, t: 'miss', c: '#a0a4a8', l: .4 }); break;
      case 'nova': { const c = { weight: '#7f97a8', ring: '#d8b45e', flare: '#fff0c0', slam: '#d0a080' }[v.c] || '#e8fff6'; this.ring(v.x, v.y, v.r, c, .4); this.spark(v.x, v.y, 16, c, v.r * 2, .35); if (v.c === 'flare' && near) this.flash = .1; break; }
      case 'quake': this.ring(v.x, v.y, v.r || 30, '#c0a880', .3); this.spark(v.x, v.y, 14, ['#8a7a60', '#5d5546'], 90, .45, 180); if (near) this.shake = Math.max(this.shake, 2.5); break;
      case 'cone': for (let i = 0; i < 26; i++) { const a = v.a + (Math.random() - .5) * 1.2, s = v.r * (2 + Math.random() * 2); this.parts.push({ x: v.x, y: v.y - 6, vx: Math.cos(a) * s, vy: Math.sin(a) * s, t: .28, c: v.c === 'rust' ? '#c06a35' : '#e8c878', s: 2 }); } break;
      case 'line': this.rings.push({ x: v.x, y: v.y, x2: v.x2, y2: v.y2, c: '#fff0c8', t: .3, T: .3, line: 1 }); break;
      case 'fold': this.spark(v.x, v.y - 10, 14, ['#d8b878', '#f2ead0'], 80, .35); this.ring(v.x, v.y, 14, '#d8b878', .25); break; case 'shatter': this.spark(v.x, v.y - 6, 26, ['#e8ffff', '#9fe0e4', '#5fa8b0'], 170, .45, 120); this.ring(v.x, v.y, v.r, '#9fe0e4', .3); break;
      case 'buff': this.spark(v.x, v.y - 8, 14, STATUS[v.c]?.color || '#ffd47a', 45, .7, -60); break; case 'heal': this.texts.push({ x: v.x, y: v.y - 26, t: '+' + v.n, c: '#8fd49a', l: .8 }); break;
      case 'die': this.spark(v.x, v.y - 8, 30, ['#2c4552', '#7fa8b0', '#c4d4d0'], 70, .8, -30); break; case 'limb': this.spark(v.x, v.y - 8, 16, ['#8f3b3b', '#6a2a2a'], 80, .5, 220); if (near) this.shake = 3; break;
      case 'levelup': this.ring(v.x, v.y, 40, '#ffd47a', .7); this.spark(v.x, v.y - 10, 30, ['#ffd47a', '#fff4cc'], 70, 1, -50); break; case 'phase': this.ring(v.x, v.y, 90, '#e8fff6', .6); this.shake = 4; break; case 'spark': this.spark(v.x, v.y, 5, '#c8d0d0', 60, .2); break;
      case 'high': this.shake = 5; this.flash = .15; this.ring(v.x, v.y, v.r, CALLINGS[v.c].color, .8); this.texts.push({ x: v.x, y: v.y - 60, t: CALLINGS[v.c].high[0], c: '#fff4d8', big: 1, l: 2 }); break; case 'clash': this.texts.push({ x: v.x, y: v.y - 30, t: 'The waters meet', c: '#fff4d8', big: 1, l: 1.6 }); this.shake = 6; break;
      case 'still': this.ring(v.x, v.y, 14, '#a9e0ea', .2); break; case 'adapt': this.texts.push({ x: v.x, y: v.y - 40, t: 'learned', c: '#c090d0', l: .5 }); break; case 'say': this.says.set(v.i, { m: v.m, t: 3.4 }); break;
    }
  }
  draw(st, dt) {
    if (this.freeze > 0) { this.freeze -= dt; return; }
    const { ents, me, z: zones, projs, time, weather, clock } = st, g = this.l, S = this.s; if (!me) return;
    this.shake = Math.max(0, this.shake - dt * 14); const sh = st.reduced ? 0 : this.shake;
    const tx = me.rx - this.w / 2 + (st.aimLead || 0) * Math.cos(me.a) * 14, ty = me.ry - this.h / 2 - 6 + (st.aimLead || 0) * Math.sin(me.a) * 10; if (this.fx === undefined || Math.hypot(this.fx - tx, this.fy - ty) > 220) { this.fx = tx; this.fy = ty; } const k = 1 - Math.exp(-dt * 12); this.fx += (tx - this.fx) * k; this.fy += (ty - this.fy) * k;
    const cx = this.cx = Math.round(this.fx + (Math.random() - .5) * sh), cy = this.cy = Math.round(this.fy + (Math.random() - .5) * sh); g.setTransform(1, 0, 0, 1, 0, 0); g.fillStyle = '#1d3f4d'; g.fillRect(0, 0, this.w, this.h); g.translate(-cx, -cy);
    for (let j = Math.floor(cy / 256); j <= (cy + this.h) / 256; j++) for (let i = Math.floor(cx / 256); i <= (cx + this.w) / 256; i++) g.drawImage(chunk(i, j), i * 256, j * 256);
    for (let y = Math.floor(cy / TS); y <= (cy + this.h) / TS; y++) for (let x = Math.floor(cx / TS); x <= (cx + this.w) / TS; x++) { const t = tileAt(x * TS + 1, y * TS + 1); if ((t === T.DEEP || t === T.SHALLOW) && hash(x, y) < .3) { const p = Math.sin(clock / 700 + hash(y, x) * 9); if (p > 0) { g.fillStyle = t === T.DEEP ? '#2f6273' : '#8ab5b4'; g.fillRect(x * TS + 3, y * TS + 6 + Math.round(p * 2), 4 + Math.round(p * 5), 1); } } }
    this.oval(g, PIT.x, PIT.y, PIT.r, '#8f3b3b', 1);
    // High Water repaints the ground under everything
    for (const z of zones) if (z[1] === 'high') this.high(g, z, clock);
    for (const z of zones) this.zone(g, z, clock);
    for (const e of ents.values()) if (e.tg) this.telegraph(g, e, clock);
    // y-sorted world
    const list = []; for (let j = (cy >> 7) - 1; j <= (cy + this.h + 90) >> 7; j++) for (let i = (cx >> 7) - 1; i <= (cx + this.w + 90) >> 7; i++) for (const o of buckets.get(i + ',' + j) || []) list.push([o.y, 0, o]);
    for (const u of MAP.uses) if (Math.abs(u.x - me.rx) < 340 && Math.abs(u.y - me.ry) < 260 && st.useOn(u)) list.push([u.y + 6, 1, u]); for (const e of ents.values()) list.push([e.ry + (e.s === 'dead' ? -8 : 0), 2, e]); list.sort((a, b) => a[0] - b[0]);
    const lights = [];
    for (const [, k, o] of list) {
      if (k === 0) { const c = obj(o.k, o.k === 'pillar' || o.k === 'lamp' ? 0 : o.v); if (o.k === 'house') { g.globalAlpha = me.ry < o.y - 8 && me.ry > o.y - 84 && me.rx > o.x - 6 && me.rx < o.x + 100 ? .55 : 1; g.drawImage(c, o.x - 2, o.y - 82); g.globalAlpha = 1; lights.push([o.x + (o.v % 2 ? 60 : 30), o.y - 18, 30, .35]); } else { g.fillStyle = 'rgba(10,16,22,.28)'; g.beginPath(); g.ellipse(Math.round(o.x), Math.round(o.y), c.width * .3, 3.4, 0, 0, 7); g.fill(); g.drawImage(c, Math.round(o.x - c.width / 2), Math.round(o.y - c.height + 3)); if (o.k === 'lamp') lights.push([o.x, o.y - 34, 74 + Math.sin(clock / 90 + o.x) * 1.5, 1]); } }
      else if (k === 1) { const c = obj(o.t === 'lamp' && st.lampLit(o) ? 'lamp' : 'u_' + o.t); g.drawImage(c, Math.round(o.x - c.width / 2), Math.round(o.y - c.height + 9)); if (!o.t.startsWith('n_')) { const b = Math.round(Math.sin(clock / 250) * 2); g.fillStyle = '#ffd47a'; g.fillRect(o.x - 1, o.y - c.height + b, 2, 2); lights.push([o.x, o.y, 26, .5]); } }
      else this.ent(g, o, clock, lights, st);
    }
    for (const p of projs.values()) this.proj(g, p, clock, lights);
    for (const r of this.rings) { r.t -= dt; const q = 1 - r.t / r.T; g.globalAlpha = Math.max(0, 1 - q); if (r.line) { g.strokeStyle = r.c; g.lineWidth = 3 * (1 - q) + 1; g.beginPath(); g.moveTo(r.x, r.y); g.lineTo(r.x2, r.y2); g.stroke(); } else { const R = r.r * (1 - (1 - q) ** 3); this.oval(g, r.x, r.y, R, r.c, r.wave ? 4 : 2); if (r.wave) for (let i = 0; i < 14; i++) { const a = i / 14 * 6.28 + q; g.fillStyle = i & 1 ? '#fff' : '#7fd0cc'; g.fillRect(Math.round(r.x + Math.cos(a) * R), Math.round(r.y + Math.sin(a) * R * .8 - 8 * Math.sin(q * 3.1)), 3, 3); } } g.globalAlpha = 1; } this.rings = this.rings.filter(r => r.t > 0);
    for (const p of this.parts) { p.t -= dt; p.x += p.vx * dt; p.y += p.vy * dt; p.vy += p.g * dt || 0; p.vx *= .97; g.fillStyle = p.c; g.fillRect(p.x | 0, p.y | 0, p.s, p.s); } this.parts = this.parts.filter(p => p.t > 0);
    // weather and light
    const day = (time / 600) % 1, night = day < .5 ? 0 : day < .6 ? (day - .5) * 10 : day < .92 ? 1 : (1 - day) * 12.5, reg = regionAt(me.rx, me.ry); let dk = Math.max(night * .62, reg?.dark || 0) + (weather === 'rain' ? .08 : 0); this.dark += (dk - this.dark) * Math.min(1, dt * 2); const blind = me.st?.includes('blind'); this.light(lights, me, blind ? .97 : this.dark, blind, night);
    g.setTransform(1, 0, 0, 1, 0, 0); g.drawImage(this.li, 0, 0);
    if (weather === 'rain' && reg?.id !== 'cistern') { g.fillStyle = 'rgba(180,210,220,.45)'; for (let i = 0; i < 90; i++) { const x = (hash(i, 1) * 900 + clock * .09 - cx) % this.w, y = (hash(i, 2) * 900 + clock * .42 - cy) % this.h; g.fillRect((x + this.w) % this.w | 0, (y + this.h) % this.h | 0, 1, 5); } }
    if (weather === 'fog') for (let i = 0; i < 6; i++) { g.fillStyle = 'rgba(196,208,206,.09)'; const x = ((hash(i, 5) * 800 + clock * .012 - cx * .8) % (this.w + 300) + this.w + 300) % (this.w + 300) - 150; g.beginPath(); g.ellipse(x, hash(i, 6) * this.h, 170, 34, 0, 0, 7); g.fill(); }
    if (this.flash > 0) { this.flash -= dt; g.fillStyle = `rgba(232,255,246,${Math.max(0, this.flash * (st.reduced ? 1 : 3.4))})`; g.fillRect(0, 0, this.w, this.h); }
    const G2 = this.g; G2.imageSmoothingEnabled = false; G2.setTransform(1, 0, 0, 1, 0, 0); G2.drawImage(this.lo, 0, 0, this.w * S, this.h * S); this.overlay(G2, st, dt);
  }
  oval(g, x, y, r, c, w) { g.strokeStyle = c; g.lineWidth = w; g.beginPath(); g.ellipse(x, y, r, r, 0, 0, 7); g.stroke(); }
  telegraph(g, e, clock) {
    const [k, r, u, arc] = e.tg; g.fillStyle = 'rgba(216,92,70,.22)'; g.strokeStyle = 'rgba(240,130,96,.85)'; g.lineWidth = 1; const cir = (x, y, r) => { g.beginPath(); g.arc(x, y, r, 0, 7); g.stroke(); g.beginPath(); g.arc(x, y, r * u, 0, 7); g.fill(); };
    if (k === 'ring') cir(e.rx, e.ry, r); else if (k === 'slam') for (const [x, y] of e.pt || []) cir(x, y, r); else if (k === 'arc') { g.beginPath(); g.moveTo(e.rx, e.ry); g.arc(e.rx, e.ry, (r + 8) * u, e.a - arc / 2, e.a + arc / 2); g.fill(); } else if (k === 'dash' || k === 'shot') { g.save(); g.translate(e.rx, e.ry); g.rotate(e.a); g.fillRect(8, k === 'dash' ? -7 : -2, (k === 'dash' ? r : r * .7) * u, k === 'dash' ? 14 : 4); g.restore(); } else if (k === 'high') cir(e.rx, e.ry, 60);
  }
  high(g, z, clock) {
    const [, , x, y, r, , cal, clash] = z, [a, b] = HIGHBG[cal], t = clock / 1000; g.save(); g.beginPath(); g.arc(x, y, r + Math.sin(t * 5) * (clash ? 6 : 1.5), 0, 7); g.clip(); g.fillStyle = a; g.fillRect(x - r - 9, y - r - 9, r * 2 + 18, r * 2 + 18); g.fillStyle = b;
    if (cal === 'anchor') { for (let i = -5; i <= 5; i++) for (let j = 0; j < 40; j++) if (j % 3) g.fillRect(x + i * 34 + (j % 3 === 1 ? 0 : 1), y - r + ((j * 9 + t * 40) % (r * 2)), j % 3 === 1 ? 4 : 2, 7); for (let i = 1; i < 5; i++) this.oval(g, x, y, (r * i / 4 - t * 22 % (r / 4) + r) % r, '#2f6373', 2); }
    if (cal === 'glass') { for (let i = -6; i <= 6; i++) { g.fillRect(x + i * 30, y - r, 2, r * 2); g.fillRect(x - r, y + i * 30, r * 2, 2); } g.fillStyle = '#d8f8f8'; for (let i = 0; i < 40; i++) { const u = hash(i, 3), v = (hash(i, 4) + t * .8) % 1; g.fillRect(x - r + u * r * 2, y - r + v * r * 2, 1, 7); } }
    if (cal === 'chart') { for (let i = 0; i < 9; i++) this.oval(g, x + Math.sin(i * 9) * 60, y + Math.cos(i * 7) * 60, 20 + i * 11, '#a88850', 1); g.strokeStyle = '#8f3b3b'; g.lineWidth = 1; for (let i = 0; i < 7; i++) { const q = i * 2.4 + t * .3; g.beginPath(); g.moveTo(x + Math.cos(q) * r, y + Math.sin(q) * r); g.lineTo(x - Math.cos(q * 1.7) * r, y - Math.sin(q * 1.3) * r); g.stroke(); } }
    if (cal === 'bell') { for (let i = -4; i <= 4; i++) for (let j = -3; j <= 3; j++) { const X = x + i * 44, Y = y + j * 50; g.fillRect(X - 14, Y - 14, 28, 34); g.beginPath(); g.arc(X, Y - 14, 14, 0, 7); g.fill(); } g.fillStyle = '#b08a40'; for (let i = -2; i <= 2; i++) { const s = Math.sin(t * 3 + i) * 7; g.beginPath(); g.arc(x + i * 62 + s, y - 60 + Math.abs(i) * 30, 9, Math.PI, 0); g.fill(); g.fillRect(x + i * 62 - 11 + s, y - 60 + Math.abs(i) * 30, 22, 5); } this.oval(g, x, y, (t * 80) % r, '#d8b45e', 2); }
    if (cal === 'lantern') for (let i = 0; i < 60; i++) { const q = i * 2.4 + t * (.3 + hash(i, 1)), R = hash(i, 2) * r, w = Math.sin(t * 14 + i) > 0 ? 3 : 1; g.fillStyle = i % 3 ? '#f0a94a' : '#6f5aa0'; const X = x + Math.cos(q) * R, Y = y + Math.sin(q) * R; g.fillRect(X - w, Y, w * 2 + 1, 2); }
    if (cal === 'rust') { for (let i = 0; i < 70; i++) g.fillRect(x - r + hash(i, 1) * r * 2, y - r + hash(i, 2) * r * 2, 6 + hash(i, 3) * 14, 3 + hash(i, 4) * 8); g.fillStyle = '#d8854a'; for (let i = 0; i < 40; i++) g.fillRect(x - r + (hash(i, 6) + t * .05) % 1 * r * 2, y + r - (hash(i, 7) + t * .2) % 1 * r * 2, 2, 1); }
    g.restore(); g.strokeStyle = CALLINGS[cal].color; g.lineWidth = 3; g.beginPath(); for (let i = 0; i <= 60; i++) { const q = i / 60 * 6.283, R = r + Math.sin(q * 9 + t * 6) * 3; g[i ? 'lineTo' : 'moveTo'](x + Math.cos(q) * R, y + Math.sin(q) * R); } g.stroke();
  }
  zone(g, z, clock) {
    const [, k, x, y, r, a] = z, t = clock / 1000; if (k === 'pin') { g.fillStyle = '#8f3b3b'; g.fillRect(x - 2, y - 11, 5, 5); g.fillStyle = '#d9cfb4'; g.fillRect(x, y - 6, 1, 6); this.oval(g, x, y, 5 + Math.sin(t * 4), '#d8b878', 1); }
    if (k === 'pane') { g.save(); g.translate(x, y); const c = Math.cos(a + 1.57) * 14, s = Math.sin(a + 1.57) * 14; g.fillStyle = 'rgba(160,226,230,.45)'; g.beginPath(); g.moveTo(-c, -s); g.lineTo(c, s); g.lineTo(c, s - 24); g.lineTo(-c, -s - 24); g.fill(); g.strokeStyle = '#d8f8f8'; g.lineWidth = 1; g.stroke(); g.restore(); }
    if (k === 'toll') { this.oval(g, x, y, r, 'rgba(216,180,94,.6)', 1); g.fillStyle = '#b08a40'; const s = Math.sin(t * 9) * 3; g.fillRect(x - 5 + s, y - 34, 10, 9); g.fillRect(x - 7 + s, y - 26, 14, 3); }
    if (k === 'cloud') { for (let i = 0; i < 34; i++) { const q = i * 2.4 + t * (.6 + hash(i, 3)), R = Math.sqrt(hash(i, 1)) * r; g.fillStyle = i % 3 ? 'rgba(192,106,53,.55)' : '#d8854a'; g.fillRect(x + Math.cos(q) * R, y + Math.sin(q) * R, 3, 2); } }
  }
  proj(g, p, clock, lights) {
    const { k, rx, ry, a } = p, c = Math.cos(a), s = Math.sin(a), L = (n, w, col, o = 0) => { g.strokeStyle = col; g.lineWidth = w; g.beginPath(); g.moveTo(rx + c * o, ry + s * o); g.lineTo(rx - c * n, ry - s * n); g.stroke(); };
    if (k === 'shard') { L(8, 3, '#5fa8b0'); L(8, 1, '#e8ffff', 2); } else if (k === 'moth') { const w = clock / 60 & 1 ? 4 : 2; g.fillStyle = '#f0a94a'; g.fillRect(rx - w, ry - 1, w * 2, 3); g.fillStyle = '#fff4cc'; g.fillRect(rx - 1, ry - 1, 2, 3); lights.push([rx, ry, 24, .8]); } else if (k === 'hook') { L(70, 1, '#8d989e'); g.fillStyle = '#c4ced2'; g.fillRect(rx - 3, ry - 3, 6, 6); } else if (k === 'harpoon') { L(16, 1, '#8a6a42'); L(2, 3, '#eaf2f0', 3); } else if (k === 'note') { g.fillStyle = '#c4d4e4'; g.fillRect(rx - 2, ry - 2, 4, 4); this.oval(g, rx, ry, 5 + Math.sin(clock / 50) * 2, '#7f9fc4', 1); } else { g.fillStyle = '#8aa83a'; g.beginPath(); g.arc(rx, ry, 4, 0, 7); g.fill(); g.fillStyle = '#d0e08a'; g.fillRect(rx - 2, ry - 2, 2, 2); }
  }
  ent(g, e, clock, lights, st) {
    const N = e.n || {}, x = Math.round(e.rx), y = Math.round(e.ry), big = { matriarch: 34, ninth: 22, verger: 20, brute: 15 }[N.art] || 8; g.fillStyle = 'rgba(10,16,22,.32)'; g.beginPath(); g.ellipse(x, y, big, big * .38, 0, 0, 7); g.fill();
    let c, ox, oy; const hurt = e.s === 'hurt', jit = hurt && !st.reduced ? (clock / 40 & 1) * 2 - 1 : 0;
    if (!N.art || N.art === 'man') { const dir = ((Math.round((e.s === 'walk' || e.s === 'run' ? (e.md ?? e.a) : e.a) / (Math.PI / 4)) % 8) + 8) % 8; c = man({ look: N.look, lost: N.lost, pros: N.pros, path: N.path, evo: N.evo, weapon: N.w }, dir, e.s || 'idle', e.u || 0, clock + e.i * 77); ox = FX; oy = FY; }
    else { const calm = e.s === 'walk' || e.s === 'idle' || e.s === 'hurt' || e.s === 'dodge' || e.s === 'block'; c = beast(N.art, Math.cos(e.a) >= 0, e.s, calm ? 0 : Math.max(.05, e.u), clock + e.i * 77, e.i); ox = c.width / 2; oy = c.height - (N.art === 'jelly' || N.art === 'shade' ? 0 : 4); }
    const st2 = e.st || []; if (e.r || st2.includes('crest')) { const col = st2.includes('crest') ? '#e8fff6' : '#4fb8b8'; for (let i = 0; i < 5; i++) { const q = (clock / 500 + i / 5) % 1; g.globalAlpha = 1 - q; g.fillStyle = col; g.fillRect(x + Math.sin(i * 5 + clock / 300) * 9 | 0, y - q * 32 | 0, 2, 3); } g.globalAlpha = 1; }
    if (st2.includes('cocoon') || st2.includes('mirror') || st2.includes('moor')) { g.strokeStyle = STATUS[st2.find(s => ['cocoon', 'mirror', 'moor'].includes(s))].color; g.lineWidth = 1; g.beginPath(); g.ellipse(x, y - 14, 13, 19, 0, 0, 7); g.stroke(); }
    if (e.s === 'still') this.oval(g, x, y, 18 + Math.sin(clock / 200), '#a9e0ea', 1); if (e.s === 'dodge' && e.lx !== undefined) { g.globalAlpha = .3; g.drawImage(c, Math.round(e.lx - ox), Math.round(e.ly - oy)); g.globalAlpha = 1; }
    g.drawImage(c, x - ox + jit, y - oy); if (e.flash > 0) { this.lo2 ||= mk(190, 160); const q = this.lo2.getContext('2d'); q.clearRect(0, 0, 190, 160); q.globalCompositeOperation = 'source-over'; q.drawImage(c, 0, 0); q.globalCompositeOperation = 'source-in'; q.fillStyle = '#fff4e4'; q.fillRect(0, 0, 190, 160); g.globalAlpha = .75; g.drawImage(this.lo2, x - ox + jit, y - oy); g.globalAlpha = 1; }
    if (['slash', 'back', 'spin', 'overhead', 'haymaker', 'hook', 'kick'].includes(e.s) && e.u >= .38 && e.u <= .66 && (!N.art || N.art === 'man')) { const R = { spear: 44, blade: 30, hammer: 30 }[N.w] || 19, w = e.s === 'spin' ? 3 : 1.1, k = (e.u - .38) / .28, d = e.s === 'back' ? -1 : 1; g.strokeStyle = `rgba(240,248,240,${.8 - k * .5})`; g.lineWidth = N.w === 'hammer' ? 5 : 3; g.beginPath(); g.arc(x, y - 12, R, e.a - w * d, e.a + (-w + w * 2 * Math.min(1, k * 1.6)) * d, d < 0); g.stroke(); }
    if (st2.includes('burn')) { this.spark(x + (Math.random() - .5) * 8, y - 12, Math.random() < .3 ? 1 : 0, '#f0a94a', 20, .4, -60); lights.push([x, y - 10, 34, .7]); } if (st2.includes('bleed') && Math.random() < .06) this.parts.push({ x, y: y - 12, vx: 0, vy: 20, g: 120, t: .3, c: '#a03a34', s: 1 }); if (st2.includes('venom') && Math.random() < .08) this.spark(x, y - 14, 1, '#8aa83a', 15, .6, -30);
    if (e === st.me || N.k === 'p') lights.push([x, y - 12, e === st.me ? 68 : 48, .8]); if (N.art === 'lure') lights.push([x, y - 14, 60, 1]); if (N.art === 'ninth' || N.art === 'jelly') lights.push([x, y - 30, 46, .5]);
    e.top = N.art && N.art !== 'man' ? oy : 34;
  }
  light(lights, me, dk, blind, night) {
    const g = this.lg; g.setTransform(1, 0, 0, 1, 0, 0); g.globalCompositeOperation = 'source-over'; g.clearRect(0, 0, this.w, this.h); if (dk < .02) return; g.fillStyle = `rgba(${blind ? '230,236,232' : '12,20,34'},${dk})`; g.fillRect(0, 0, this.w, this.h); g.globalCompositeOperation = 'destination-out'; g.translate(-this.cx, -this.cy);
    this.glow ||= (() => { const c = mk(128, 128), q = c.getContext('2d'), d = q.createImageData(128, 128), B = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5]; for (let y = 0; y < 128; y++) for (let x = 0; x < 128; x++) { const v = Math.max(0, 1 - Math.hypot(x - 63.5, y - 63.5) / 64), e = Math.min(1, v * 1.5); d.data[(y * 128 + x) * 4 + 3] = Math.floor(e * 9 + B[(y & 3) * 4 + (x & 3)] / 16) / 9 * 255; } q.putImageData(d, 0, 0); return c; })();
    g.imageSmoothingEnabled = false; for (const [x, y, r, a] of blind ? [[me.rx, me.ry - 10, 44, 1]] : lights) { g.globalAlpha = a; const R = r * 1.25; g.drawImage(this.glow, Math.round(x - R), Math.round(y - R), Math.round(R * 2), Math.round(R * 2)); } g.globalAlpha = 1;
  }
  overlay(g, st, dt) {
    const S = this.s, X = x => (x - this.cx) * S, Y = y => (y - this.cy) * S, f = (n) => `${Math.round(n * this.d)}px "Jersey 10", monospace`, txt = (t, x, y, c, sz) => { g.font = f(sz); g.lineWidth = 3 * this.d; g.strokeStyle = 'rgba(16,18,24,.85)'; g.lineJoin = 'round'; g.strokeText(t, x, y); g.fillStyle = c; g.fillText(t, x, y); }; g.textAlign = 'center';
    for (const e of st.ents.values()) {
      const N = e.n; if (!N || e.s === 'dead') continue; const x = X(e.rx), y = Y(e.ry - (e.top || 34)) - 4 * this.d;
      if (N.k === 'n') { txt(N.n, x, y, '#ffe2a4', 17); const m = st.marker(N.npc); if (m) txt(m, x, y - 18 * this.d, m === '?' ? '#ffd47a' : '#e8fff6', 30); }
      else if (e !== st.me && !N.boss) { if (N.k === 'p') txt(`${N.n}  ${N.lv}`, x, y - 7 * this.d, e.f ? '#ff9f8a' : '#cfe8e0', 17); if (e.h < 1 && N.type !== 'dummy') { const w = 34 * this.d, h = 5 * this.d; g.fillStyle = '#14151b'; g.fillRect(x - w / 2 - this.d, y - this.d, w + 2 * this.d, h + 2 * this.d); g.fillStyle = e.f ? '#c2413b' : '#6fae7a'; g.fillRect(x - w / 2, y, w * Math.max(0, e.h), h); if (N.k === 'e') txt(N.lv, x - w / 2 - 9 * this.d, y + 7 * this.d, '#d9cfb4', 14); } }
      const say = this.says.get(e.i); if (say) { say.t -= dt; if (say.t <= 0) this.says.delete(e.i); else txt(say.m, x, y - 26 * this.d, '#f6ead0', 19); }
    }
    for (const t of this.texts) { t.l -= dt; t.y -= dt * 22; g.globalAlpha = Math.min(1, t.l * 3); txt(t.t, X(t.x), Y(t.y), t.c, t.big ? 28 : 20); } g.globalAlpha = 1; this.texts = this.texts.filter(t => t.l > 0);
  }
}
let mini; export function minimap() { if (mini) return mini; mini = mk(W, H); const g = mini.getContext('2d'); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const t = MAP.t[y * W + x]; g.fillStyle = t === T.HOUSE ? '#7a4a38' : t === T.KELP ? '#3a5836' : t === T.ROCK || t === T.CORAL ? '#5a5e5a' : G[t][0]; g.fillRect(x, y, 1, 1); } return mini; }
