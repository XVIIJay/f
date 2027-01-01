// What everybody nearby is made to look at: two dark bars, no colour left but one, and a body that should not be getting up.
import { $ } from './ui.js'; import { sfx } from './audio.js'; import { ARISE } from '../engine/arise.js';
const CUES = [[ARISE.down, 'pulse'], [ARISE.down + 20, 'pulse'], [ARISE.stir + 2, 'gurgle'], [ARISE.stir + 22, 'pulse'], [ARISE.haul, 'twist'], [ARISE.haul + 6, 'reachup'], [ARISE.hang + 4, 'pulse'], [ARISE.hang + 14, 'pulse']];
export class Scene {
  constructor(app, m) {
    this.a = app; this.id = m.id; this.c = m.c === '#17161d' ? '#c8102e' : m.c; this.from = m.at; this.t = m.at; this.end = m.at + m.n; this.cue = CUES.filter(q => q[0] >= m.at); this.box = document.createElement('div'); this.box.id = 'scene'; this.box.style.setProperty('--c', this.c); this.box.append(document.createElement('i'), document.createElement('i')); document.body.append(this.box); document.body.classList.add('scene'); $('#dlg').hidden = true; app.ui.close(); document.querySelectorAll('.riseask').forEach(e => e.remove()); app.in.down.clear(); app.view.fx.gray = { t: 0, d: Math.max(.1, (ARISE.open - m.at) / 30) }; requestAnimationFrame(() => this.box.classList.add('on'));
  }
  /** Everything here is counted in the same thirtieths as on the server. False once it is over. */
  tick(dt) {
    const e = this.a.st.ents.get(this.id), X = this.a.view.fx; this.t += dt * 30; while (this.cue.length && this.cue[0][0] <= this.t) sfx(this.cue.shift()[1]); if (this.t > this.end - 12) this.box.classList.remove('on'); if (!e || this.t >= this.end || this.a.mode !== 'play') { this.close(); return false; }
    this.a.st.look = { x: e.rx, y: e.ry - 8 }; const k = Math.min(1, (this.t - this.from) / 24) * (this.t > this.end - 14 ? Math.max(0, (this.end - this.t) / 14) : 1); X.focus = { x: e.rx, y: e.ry - 12, k: 2.2 * k * k * (3 - 2 * k), t: 1, d: 3 };
    /* what ran out of it runs back */ if (this.t > ARISE.stir && this.t < ARISE.open - 4) for (let i = 0; i < 2; i++) { const a = Math.random() * 6.283, r = 26 + Math.random() * 50, d = .55 + Math.random() * .3, x = e.rx + Math.cos(a) * r, y = e.ry + Math.sin(a) * r * .55; X.p.push({ x, y, vx: (e.rx - x) / d, vy: (e.ry - 3 - y) / d, g: 0, t: 0, d, c: Math.random() < .55 ? this.c : Math.random() < .5 ? '#4a0812' : '#17060c', z: Math.random() < .3 ? 2 : 1, drag: 1 }); } if (this.t > ARISE.haul && this.t < ARISE.hang && Math.random() < .5) X.p.push({ x: e.rx + (Math.random() - .5) * 16, y: e.ry - Math.random() * 20, vx: (Math.random() - .5) * 8, vy: -34 - Math.random() * 30, g: 0, t: 0, d: .5, c: this.c, z: 1, drag: 1 }); return true;
  }
  close() { this.box.remove(); document.body.classList.remove('scene'); this.a.st.look = null; if (this.a.scene === this) this.a.scene = null; }
}
