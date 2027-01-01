// A first look at something that is not here yet: dark shapes, one light behind them, and as little as possible said about it. What is in it comes from the pack.
import { h, doll } from './ui.js'; import { sfx } from './audio.js';
const HOLD = 5200;
/** The button on the title screen, if the pack has anything to hint at. */
export const teaseCard = pack => !pack.teaser ? '' : h('button', { class: 'tz', onclick: () => { sfx('ui'); tease(pack); } }, h('span', { class: 'tzf' }, (pack.teaser.beats[0]?.who || []).map(w => shape(pack, w))), h('span', {}, h('small', {}, pack.teaser.kicker), h('b', {}, pack.teaser.button || pack.teaser.name)));
const shape = (pack, [app, anim, w], dir = 3) => { const c = doll(app, { dir, anim: anim || 'idle', weapon: w && pack.items[w] }); c.classList.add('shade'); return c; };
/** A street with nobody in it, drawn from nothing but blocks. */
function ruins() { const c = document.createElement('canvas'); c.width = 240; c.height = 90; c.className = 'px ruin'; const g = c.getContext('2d'); let x = 0, k = 7; const r = () => (k = k * 16807 % 2147483647) / 2147483647; while (x < 240) { const w = 12 + r() * 22 | 0, H = 22 + r() * 56 | 0; g.fillStyle = '#05040a'; g.beginPath(); g.moveTo(x, 90); g.lineTo(x, 90 - H + r() * 14); g.lineTo(x + w * .4, 90 - H - r() * 8); g.lineTo(x + w * .6, 90 - H + 5 + r() * 9); g.lineTo(x + w, 90 - H + r() * 10); g.lineTo(x + w, 90); g.fill(); for (let y = 90 - H + 16; y < 84; y += 6) for (let i = x + 3; i < x + w - 3; i += 5) if (r() < .05) { g.fillStyle = 'rgba(255,190,110,.5)'; g.fillRect(i, y, 2, 2); } x += w + (r() * 5 | 0); } return c; }
export function tease(pack) {
  const T = pack.teaser; if (!T || document.getElementById('tease')) return; let i = -1, timer = 0; const stage = h('div', { class: 'st' }), dots = h('div', { class: 'dt' }, [...T.beats, 0].map(() => h('i'))), W = h('div', { id: 'tease', role: 'dialog', 'aria-label': T.kicker, onclick: () => step(1) }, stage, dots, h('button', { class: 'x', 'aria-label': 'Close', onclick: e => { e.stopPropagation(); close(); } }, '×'));
  const key = e => { if (e.key === 'Escape') close(); else if (e.key === 'ArrowLeft') step(-1); else if (/^(ArrowRight|Enter| )$/.test(e.key)) step(1); else return; e.preventDefault(); e.stopPropagation(); }, close = () => { clearTimeout(timer); removeEventListener('keydown', key, true); W.remove(); };
  const step = d => {
    clearTimeout(timer); i = Math.max(0, i + d); if (i > T.beats.length) return close(); [...dots.children].forEach((e, n) => e.classList.toggle('on', n <= i)); const B = T.beats[i]; sfx(i === T.beats.length ? 'knell' : 'pulse'); W.style.setProperty('--c', B?.c || '#e8333f');
    if (!B) { stage.replaceChildren(h('div', { class: 'fin' }, h('small', {}, T.kicker), h('h2', {}, T.name), h('p', {}, T.end))); return; }
    const L = B.who.flatMap((w, n) => Array.from({ length: n ? 1 : B.ghost || 1 }, (_, g) => { const c = shape(pack, w, n ? 2 : 3); if (B.ghost) { c.style.setProperty('--g', g); c.classList.add('gh'); } return c; }));
    stage.replaceChildren(h('div', { class: 'pic n' + B.who.length }, B.city ? ruins() : '', L), h('div', { class: 'tx' }, h('h3', {}, B.t), h('p', {}, B.s))); timer = setTimeout(() => step(1), HOLD);
  };
  document.body.append(W); addEventListener('keydown', key, true); step(1);
}
