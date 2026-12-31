// Character frames, drawn ahead of time on a second thread. The game asks for a frame, shows the last one for a moment, and gets the new one back a few milliseconds later.
// Where a second thread is not to be had, `on` stays false and character.js draws everything itself, a little per screen frame.
const OUT = 8, WAIT = 220;
export const studio = {
  on: false, out: new Map(), want: new Map(), done: [], props: [], bad: new Set(),
  open() {
    if (this.w || typeof Worker === 'undefined') return; try { const w = this.w = new Worker(new URL('./artist.js', import.meta.url), { type: 'module' }); w.onerror = e => { e.preventDefault?.(); this.shut(); }; w.onmessageerror = () => this.shut();
      w.onmessage = ({ data: m }) => { if (m.on) { this.on = true; return; } this.out.delete(m.k); if (m.f) (m.k.startsWith('prop:') ? this.props : this.done).push(m); else this.bad.add(m.k); this.next(); }; } catch { this.shut(); }
  },
  shut() { this.on = false; try { this.w?.terminate(); } catch {} this.w = null; this.out.clear(); this.want.clear(); this.shutDown = 1; },
  /** Ask for a frame. `soon` = somebody is waiting for it; otherwise it is only likely to be needed. False: this one has to be drawn here. */
  ask(k, a, anim, frame, dir, opt, soon) {
    if (!this.on || this.bad.has(k)) return false; const now = performance.now(), q = this.out.get(k); if (q) { /* no answer for two seconds: do without */ if (now - q > 2000) { this.shut(); return false; } return true; }
    const was = this.want.get(k); if (was) { was.t = now; was.soon ||= soon; return true; } if (!soon && this.want.size > 60) return true;
    const { cloth, sway, weapon, limp, wob, lost, lostK, drag, shout, shut, expr, from } = opt; this.want.set(k, { t: now, soon, m: { k, a, anim, frame, dir, opt: { cloth, sway, weapon, limp, wob, lost, lostK, drag, shout, shut, expr, from } } }); this.next(); return true;
  },
  /** The same for something that stands still: true while it is on its way. */
  prop(k, o) { if (!this.on || this.bad.has(k)) return false; if (this.out.has(k) || this.want.has(k) || this.props.some(m => m.k === k)) return true; this.want.set(k, { t: performance.now(), soon: 0, m: { k, o } }); this.next(); return true; },
  next() {
    if (!this.on) return; const now = performance.now(); while (this.out.size < OUT && this.want.size) { let k = null; for (const [i, q] of this.want) { if (now - q.t > (q.soon ? WAIT : 4000)) { this.want.delete(i); continue; } if (q.soon) { k = i; break; } k ??= i; } if (k === null) return; const q = this.want.get(k); /* what somebody is waiting for never queues behind what might be wanted later */ if (!q.soon && this.out.size > 1) return; this.want.delete(k); try { this.w.postMessage(q.m); this.out.set(k, now); } catch { this.bad.add(k); } }
  },
};
