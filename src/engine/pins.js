// Marks people put on their own map. Nobody else sees them.
import { clamp } from './util.js'; import { TS } from './world.js';
export const PINS = 16, NAME = 22;
/** Colours no quest, doctor, nest or work board uses. Any other can be picked by hand. */
export const PIN_COLORS = ['#ff4d4d', '#ff8a1f', '#7ee04a', '#1fd6b0', '#3f8cff', '#ff5ad0', '#ffffff', '#a07850'];
const hue = c => /^#[0-9a-f]{6}$/i.test(c) ? c.toLowerCase() : null;
export const pins = {
  pinCmd(p, m) {
    const c = p.hostCh || p.ch, L = Array.isArray(c.pins) ? c.pins : c.pins = [], z = this.zones.world, q = L.find(q => q.i === m.i); const named = s => String(s || '').replace(/[<>\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e]/g, '').trim().slice(0, NAME);
    if (m.a === 'add') { if (L.length >= PINS) return this.toast(p, `You can keep ${PINS} pins. Take one off first.`, 'bad'); if (!Number.isFinite(m.x) || !Number.isFinite(m.y)) return; L.push({ i: 1 + L.reduce((a, q) => Math.max(a, q.i), 0), x: Math.round(clamp(m.x, 0, z.w * TS)), y: Math.round(clamp(m.y, 0, z.h * TS)), c: hue(m.k) || PIN_COLORS[0], n: named(m.n), g: 1 }); }
    else if (!q) return; else if (m.a === 'del') c.pins = L.filter(o => o !== q); else if (m.a === 'set') { if (m.k !== undefined) q.c = hue(m.k) || q.c; if (m.n !== undefined) q.n = named(m.n); if (m.g !== undefined) q.g = m.g ? 1 : 0; if (Number.isFinite(m.x) && Number.isFinite(m.y)) { q.x = Math.round(clamp(m.x, 0, z.w * TS)); q.y = Math.round(clamp(m.y, 0, z.h * TS)); } } else return;
    p.mustSave = 1; this.sheetDirty(p);
  },
};
