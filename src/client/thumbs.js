// Playing with two thumbs. Every button's place is worked out here from the size of the screen, so nothing overlaps on any phone and
// the middle of the picture, where the fight is, stays empty. The same buttons, bars and cards are used as on a computer; they only stand elsewhere.
import { h, $ } from './ui.js'; import { sfx } from './audio.js';
const I = s => `<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="square" stroke-linejoin="round">${s}</svg>`;
const ICO = {
  L: I('<path d="M4 9V6.500h2.500V5H9v1h2.500v1H14v1.500h2V13l-2.500 3.500h-6L4 13zM6.500 9V6.500M9 9V6M11.500 9.500V7M4 11h7"/>'), H: I('<path d="M10 2l1.700 4.600L16 4l-1.700 4.700L19 10l-4.700 1.500L16 16l-4.500-2.600L10 18l-1.500-4.600L4 16l1.700-4.500L1 10l4.700-1.300L4 4l4.300 2.600z"/>'), dodge: I('<path d="M8 4l6 6-6 6M3 6l4 4-4 4"/>'), guard: I('<path d="M10 2.500l6.500 2V10c0 4-3 6.500-6.500 7.500C6.500 16.500 3.500 14 3.500 10V4.500z"/>'), page: I('<path d="M4 7h11l-3-3M16 13H5l3 3"/>'),
  grab: I('<path d="M6 11V5.500a1.500 1.500 0 013 0V9M9 9V4a1.500 1.500 0 013 0v5M12 9V5.500a1.500 1.500 0 013 0V12c0 3-2 5.500-5.500 5.500-3 0-4-2-5.500-5l-1-2c1-1 2-1 3 .500"/>'), step: I('<path d="M12 2L5 11h5l-2 7 7-9h-5z"/>'), barrage: I('<path d="M3 5h8M3 10h12M3 15h8M12 2l3 3-3 3M15 7l3 3-3 3M12 12l3 3-3 3"/>'), counter: I('<path d="M16 6a7 7 0 10 1 6M16 2v4h-4M10 7v3l2 2"/>'), throw: I('<path d="M3 17L15 5M10 4h6v6M3 12l2 2M6 9l2 2"/>'), pose: I('<circle cx="10" cy="4" r="2"/><path d="M10 6v6M10 8L4 5M10 8l6-3M10 12l-4 6M10 12l5 5"/>'),
  reinf: I('<path d="M10 2c1 4 5 5 5 10a5 5 0 01-10 0c0-2 1-3 2-4 0 2 1 3 2 3 1-3-1-5 1-9z"/>'), rct: I('<path d="M8 3h4v5h5v4h-5v5H8v-5H3V8h5z"/>'), simple: I('<circle cx="10" cy="12" r="6"/><path d="M10 3v5M7 12h6"/>'), amp: I('<path d="M3 10c2-5 4-5 5 0s3 5 5 0 3-4 4-2M10 2v2M10 16v2"/>'), curtain: I('<path d="M3 17V10a7 7 0 0114 0v7M3 17h14M7 17v-6M10 17V9M13 17v-6"/>'), lock: I('<circle cx="10" cy="10" r="5.500"/><path d="M10 2v4M10 14v4M2 10h4M14 10h4"/>'),
  menu: I('<path d="M3 5h14M3 10h14M3 15h14"/>'), chat: I('<path d="M3 4h14v9H9l-4 4v-4H3z"/>'),
};
export const LOCKI = ICO.lock;
export const RING = 6, EXTRA = ['domain', 'reinf', 'rct', 'q0', 'q1', 'q2'], clampK = k => Math.max(.8, Math.min(1.3, +k || 1));
/** Where everything goes, in CSS pixels. `i` is what the phone's own corners and bars take away, `o.k` the player's own size, `o.lefty` turns the controls over. */
export function plan(W, H, i = {}, o = {}) {
  const L = i.l || 0, R = i.r || 0, T = i.t || 0, B = i.b || 0, up = H >= W, w = W - L - R, ht = H - T - B, M = 8, mini = ht < 340 ? 64 : ht < 420 ? 78 : 88, big = Math.min(w, ht) > 640 ? 1.2 : 1;
  const u = Math.max(.7, Math.min(clampK(o.k) * big, (up ? w - 122 : w * .5) / 242, (ht - mini - M * 3) / (up ? 300 : 234))), at = {}, put = (k, cx, cy, s, sh = s) => { at[k] = { x: Math.round(cx - s / 2), y: Math.round(cy - sh / 2), w: Math.round(s), h: Math.round(sh) }; };
  const [l, r] = o.lefty ? [R, L] : [L, R], cx = W - r - M - 46 * u, cy = H - B - M - 46 * u, arc = (k, d, a, s) => put(k, cx + Math.cos(a) * d * u, cy - Math.sin(a) * d * u, s * u), D = Math.PI / 180;
  put('L', cx, cy, 92 * u); ['H', 'dodge', 'guard', 'page'].forEach((k, n) => arc(k, 102, (180 - n * 30) * D, 50)); for (let n = 0; n < RING; n++) arc('r' + n, 164, (180 - n * 18) * D, 48);
  /* what is used now and then: one row, above the ring when the phone is upright, beside it when it lies on its side */
  const ex = (o.extra || EXTRA), s = 46 * u, g = 6 * u, left = cx - 188 * u, st = 46 * Math.min(1, u), sx = l + M + 14 + st, sy = H - B - M - (up ? 40 : 14) - st; put('stick', sx, sy, st * 2);
  const x1 = up ? W - r - M : left - M, room = up ? x1 - l - M : x1 - (sx + st + 14), per = Math.max(1, Math.min(ex.length || 1, Math.floor((room + g) / (s + g)))), rows = Math.ceil(ex.length / per), y1 = up ? cy - 188 * u - M : H - B - M;
  ex.forEach((k, n) => put(k, x1 - s / 2 - (n % per) * (s + g), y1 - s / 2 - Math.floor(n / per) * (s + g), s)); const top = y1 - rows * (s + g), uh = Math.max(44, 46 * u), uw = Math.min(210, up ? w - M * 2 : Math.max(150, room)); at.use = { x: Math.round(x1 - uw), y: Math.round(top - uh - 2), w: Math.round(uw), h: Math.round(uh) };
  if (o.lefty) for (const k in at) at[k].x = W - at[k].x - at[k].w;
  /* the corners at the top: how you are on one side, where you are on the other */
  const b = 44, bx = W - R - M - mini - 4 - b; at.mini = { x: W - R - M - mini, y: T + M, w: mini, h: mini }; at.burger = { x: bx, y: T + M, w: b, h: Math.max(32, Math.min(42, mini / 2 - 2)) }; at.cbtn = { ...at.burger, y: at.burger.y + at.burger.h + 4 };
  const sw = Math.min(up ? 250 : 228, bx - L - M * 2); at.bars = { x: L + M, y: T + M, w: sw, h: 58 }; at.col = { x: L + M, y: T + M + 64, w: sw, h: Math.max(60, Math.min(...Object.values(at).filter(q => q.y > T + 90 && q.x < L + M + sw).map(q => q.y)) - T - M - 70) };
  if (!up) { const a = at.bars.x + sw + M, z = bx - M, q = Math.min(272, z - a); at.target = { x: Math.round((a + z - q) / 2), y: T + M, w: q, h: 60 }; }
  /* how many blows in a row: in the empty strip over the stick */ at.hits = [o.lefty ? W - r - M - 100 : L + M + 14, Math.round(at.stick.y - 64)]; at.note = up ? { x: L + M, y: 0, w: w - M * 2, b: H - at.use.y + 8 } : { x: Math.round(W / 2 - Math.min(300, w * .5) / 2), y: 0, w: Math.min(300, Math.round(w * .5)), b: H - at.use.y + 8 }; return { at, u, up };
}
/** The moves on the second page and after, in the order somebody learns them. `un` is what the character can do. */
const MOVES = [['grab', 'Grab', 'mv:grab'], ['step', 'Step', 'mv:step'], ['barrage', 'Rush', 'mv:barrage'], ['counter', 'Counter', 'mv:counter'], ['throw', 'Throw'], ['pose', 'Pose'], ['simple', '', 'simple'], ['amp', '', 'amp'], ['curtain', '', 'curtain']];
const FIRST = s => s.split(' ')[0], NAME = { L: 'Hit', H: 'Heavy', dodge: 'Dodge', guard: 'Guard', reinf: 'Boost', rct: 'Mend' }, short = s => s.length > 9 ? s.split(/[ :]/).pop() : s;
export class Thumbs {
  constructor(app, ui) {
    this.a = app; this.ui = ui; this.o = { k: 1, lefty: 0, vib: 1, full: 1 }; this.page = 0; this.B = {}; const T = $('#touch'), btn = (k, n, c = '') => { const b = h('button', { class: 'tb t-' + k + ' ' + c, 'data-k': k, 'aria-label': n }, h('i', { html: ICO[k] || '' }), h('span', {}, n)); T.append(b); return this.B[k] = b; };
    btn('L', 'Hit', 'big'); for (const k of ['H', 'dodge', 'guard']) btn(k, NAME[k]); btn('page', 'Moves'); for (const [k, n] of MOVES) btn(k, n || (k === 'amp' ? 'Amplify' : k === 'simple' ? FIRST(ui.T[k]) : short(ui.T[k] || k))); for (const k of ['reinf', 'rct']) btn(k, NAME[k]); btn('use', 'Use', 'pill'); this.uk = 'use';
    for (const k in this.B) if (k !== 'page' && k !== 'use') app.in.bindButton(this.B[k], k); const P = this.B.page, turn = e => { e.preventDefault(); app.in.enableTouch(); this.buzz(8); sfx('ui'); this.page = (this.page + 1) % this.pages.length; this.show(); }; P.addEventListener('touchstart', turn, { passive: false }); P.addEventListener('mousedown', turn);
    /* the one button that changes: whatever is in front of you, it does */ { const U = this.B.use, on = e => { e.preventDefault(); app.in.enableTouch(); this.ud = this.uk; app.in.down.add(this.ud); U.classList.add('on'); app.key(this.ud, 1, 'touch'); }, off = e => { e.preventDefault(); if (!this.ud) return; app.in.down.delete(this.ud); U.classList.remove('on'); app.key(this.ud, 0, 'touch'); this.ud = 0; }; for (const [n, f] of [['touchstart', on], ['touchend', off], ['touchcancel', off]]) U.addEventListener(n, f, { passive: false }); U.addEventListener('mousedown', on); U.addEventListener('mouseup', off); }
    T.append(this.stick = h('div', { id: 'stick' }, h('i'), h('span', {}, 'Move'))); this.probe = h('div', { style: 'position:fixed;visibility:hidden;pointer-events:none;padding:env(safe-area-inset-top,0px) env(safe-area-inset-right,0px) env(safe-area-inset-bottom,0px) env(safe-area-inset-left,0px)' }); document.body.append(this.probe); this.col = h('div', { id: 'tcol' }); this.pages = [[]]; app.in.thumbs = this; app.in.onTouch = () => this.begin(); addEventListener('resize', () => this.lay()); document.addEventListener('visibilitychange', () => this.awake());
  }
  get on() { return document.body.classList.contains('touch'); }
  /** From the first touch on: the cards of the HUD move into one column under the bars. */
  begin() { if (this.begun) return this.lay(); this.begun = 1; $('#hud').append(this.col); for (const k of ['#stat', '#tracker', '#bodyhud', '#party', '#chat']) this.col.append($(k)); for (const [k, n] of [['burger', 'menu'], ['cbtn', 'chat']]) { const b = $('#' + k); b.innerHTML = ICO[n]; b.setAttribute('aria-label', n === 'menu' ? 'Menu' : 'Chat'); $('#hud').append(b); } this.lay(); }
  set(o) { Object.assign(this.o, o); this.o.k = clampK(this.o.k); document.body.classList.toggle('lefty', !!this.o.lefty); this.a.in.lefty = !!this.o.lefty; this.lay(); }
  buzz(ms) { if (this.on && this.o.vib) try { navigator.vibrate?.(ms); } catch {} }
  /** A phone that goes dark in the middle of a fight loses it. */
  async awake() { if (!this.on || document.hidden || this.a.mode !== 'play' || this.wl && !this.wl.released) return; try { this.wl = await navigator.wakeLock?.request('screen'); } catch {} }
  /** The address bar takes a quarter of a phone that lies on its side. Only ever from a press, as browsers ask for one. */
  full(on = true) { const d = document.documentElement; try { const p = on ? !document.fullscreenElement && d.requestFullscreen?.({ navigationUI: 'hide' }) : document.fullscreenElement && document.exitFullscreen(); p?.catch?.(() => {}); } catch {} }
  start() { if (this.on && this.o.full && Math.min(innerWidth, innerHeight) < 600) this.full(); }
  has(k) { return !!this.a.sheet?.d.un.includes(k); }
  /** What the character has decides which buttons exist at all. */
  sheet(s) {
    const c = s.c, skills = c.bar.map((id, i) => id && 's' + i).filter(Boolean), M = MOVES.filter(m => (!m[2] || this.has(m[2]))).map(m => m[0]), P = []; if (skills.length) P.push(['s0', 's1', 's2', 's3', 's4', 's5']); for (let i = 0; i < M.length; i += RING) P.push(M.slice(i, i + RING)); this.pages = P; if (this.page >= P.length) this.page = 0;
    this.extra = EXTRA.filter(k => k === 'domain' ? this.has(k) && !!c.tech : k === 'rct' ? this.has(k) : k === 'reinf' ? s.d.ce > 0 : c.inv[c.quick[+k[1]]] > 0); const key = JSON.stringify([P, this.extra, c.bar, c.tech]); if (key !== this.shk) { this.shk = key; this.lay(); }
  }
  el(k) { return this.B[k] || document.querySelector(`#dock .slot[data-k=${k}]`); }
  lay() {
    if (!this.on || !this.begun) return; const p = getComputedStyle(this.probe), n = k => parseFloat(p[k]) || 0, G = this.G = plan(innerWidth, innerHeight, { l: n('paddingLeft'), r: n('paddingRight'), t: n('paddingTop'), b: n('paddingBottom') }, { ...this.o, extra: this.extra || [] }), S = (e, q) => e && Object.assign(e.style, { left: q.x + 'px', top: q.y + 'px', width: q.w + 'px', height: q.h + 'px', right: 'auto', bottom: 'auto' }); document.body.classList.toggle('up', G.up); document.documentElement.style.setProperty('--u', G.u.toFixed(3));
    for (const k of ['L', 'H', 'dodge', 'guard', 'page', 'use']) S(this.B[k], G.at[k]); for (const k of ['mini', 'burger', 'cbtn']) S($('#' + k), G.at[k]); S(this.stick, G.at.stick); S($('#dock .bars'), G.at.bars); { const c = G.at.col; Object.assign(this.col.style, { left: c.x + 'px', top: c.y + 'px', width: c.w + 'px', maxHeight: c.h + 'px' }); } const t = $('#target'); if (G.up) { this.col.prepend(t); t.removeAttribute('style'); } else { if (t.parentNode !== $('#hud')) $('#hud').append(t); S(t, G.at.target); t.style.height = 'auto'; } { const q = G.at.note, N = $('#toasts').style; N.left = q.x + 'px'; N.width = q.w + 'px'; N.bottom = q.b + 'px'; } this.a.view.hits = G.at.hits; this.S = S; this.show();
  }
  show() {
    if (!this.G) return; const cur = this.pages[this.page] || [], all = [...MOVES.map(m => m[0]), 's0', 's1', 's2', 's3', 's4', 's5'], X = this.extra || []; for (const k of all) { const e = this.el(k), i = cur.indexOf(k), c = this.a.sheet?.c, off = i < 0 || k[0] === 's' && k.length === 2 && !c?.bar[+k[1]]; e.style.display = off ? 'none' : ''; if (!off) this.S(e, this.G.at['r' + i]); } for (const k of EXTRA) { const e = this.el(k), q = this.G.at[k]; e.style.display = X.includes(k) && q ? '' : 'none'; if (q) this.S(e, q); }
    const P = this.B.page, nx = this.pages[(this.page + 1) % this.pages.length]; P.style.display = this.pages.length > 1 ? '' : 'none'; P.lastChild.textContent = nx?.[0] === 's0' ? 'Skills' : 'Moves';
  }
  /** A technique under the thumb. With a stronger form ready, a tap is the plain one and holding it is the other. */
  press(b, k) { const a = this.a; a.in.enableTouch(); this.buzz(6); if (/^s\d$/.test(k) && b.classList.contains('hasr') && !a.in.down.has('reinf')) { b.classList.add('arm'); this.held = { b, k, t: setTimeout(() => { this.held = null; b.classList.remove('arm'); this.buzz(22); a.strong = 1; a.key(k, 1, 'touch'); a.strong = 0; }, 300) }; return; } b.classList.add('on'); a.in.down.add(k); a.key(k, 1, 'touch'); }
  lift(b, k) { const a = this.a, q = this.held; b.classList.remove('on', 'arm'); if (q?.k === k) { clearTimeout(q.t); this.held = null; a.key(k, 1, 'touch'); } a.in.down.delete(k); a.key(k, 0, 'touch'); }
  /** Two fingers apart or together. The picture only comes in whole steps, so it is redrawn when a step is reached and not before. */
  zoom(k, first) { const V = this.a.view; if (first) { this.z0 = V.zoom || 1; return; } if (!k) return void this.a.pref(); const z = Math.max(.7, Math.min(1.6, this.z0 * k)), s = V.S; if (V.scaleAt(z) === s) return void (V.zoom = z); V.zoom = z; V.resize(); this.a.st.snapCam = 1; }
  joy(J) { const s = this.stick, i = s.firstChild; if (!J) { s.classList.remove('on', 'run'); if (this.S && this.G) this.S(s, this.G.at.stick); i.style.transform = ''; return; } if (!s.classList.contains('on')) { s.classList.add('on'); this.used = 1; s.lastChild.hidden = true; } const q = this.G?.at.stick; if (!q) return; s.style.left = J.x0 - q.w / 2 + 'px'; s.style.top = J.y0 - q.h / 2 + 'px'; i.style.transform = `translate(${J.x * q.w * .42}px,${J.y * q.h * .42}px)`; s.classList.toggle('run', J.l > 1.25); }
  /** Words on the buttons follow what they would do this very moment. */
  tick(st, me) {
    if (!this.on) return; const H = st.hld, C = st.chs, p = st.prompt, dl = !$('#dlg').hidden, use = H === 1 ? ['grab', 'Throw'] : C ? ['grab', 'Catch'] : this.a.pull ? ['use', 'Pull'] : p && !st.lock ? ['use', p.s] : me?.drv ? ['use', 'Get out'] : null, N = H === 1 ? { L: 'Beat', H: 'Smash', dodge: 'Knee', guard: 'Choke' } : C ? { L: 'Relay', H: 'Spike' } : st.ko ? { dodge: 'Wake up' } : st.thr ? { dodge: 'Land' } : {}, key = use + JSON.stringify(N) + dl + !!st.target + !!me?.dn; if (key === this.tk) return; this.tk = key; const U = this.B.use; U.style.display = use && !dl ? '' : 'none'; if (use) { this.uk = use[0]; U.lastChild.textContent = use[1]; U.classList.toggle('fin', !!p?.fin); }
    for (const k of ['L', 'H', 'dodge', 'guard']) { this.B[k].lastChild.textContent = N[k] || NAME[k]; this.B[k].classList.toggle('hot', !!N[k]); } document.body.classList.toggle('aiming', !!st.target); document.body.classList.toggle('dying', !!me?.dn);
  }
}
