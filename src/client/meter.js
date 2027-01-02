// How smoothly the game runs here, and how far away the server is. Off until somebody turns it on in the settings.
const grade = (v, good, fair) => v <= good ? 'ok' : v <= fair ? 'mid' : 'bad';
export class Meter {
  constructor() { this.on = false; this.clear(); }
  clear() { this.n = 0; this.t0 = 0; this.fps = 0; this.out = null; this.seq = 0; this.next = 0; this.L = []; this.ms = null; this.net = null; }
  set(on) { this.on = !!on; this.clear(); }
  /** One more picture was shown. Counted over half a second, so the number can be read; a tab that was away starts again. True when there is something new to write down. */
  tick(now, net) {
    if (!this.on) return false; if (net !== this.net) { this.clear(); this.net = net; } if (!this.t0 || now - this.last > 1000) { this.t0 = this.last = now; this.n = 0; return false; } this.last = now; this.n++; const d = now - this.t0; if (d < 500) return false; this.fps = Math.round(this.n * 1000 / d); this.n = 0; this.t0 = now; return true;
  }
  /** One question at a time, asked once the picture is drawn: drawing would hold up the answer, and that is not the connection's doing. When the answer is late, the wait so far is what is shown. */
  ask(now = performance.now()) { if (!this.on || !this.net?.ping) return; if (this.out) { const w = performance.now() - this.out.t; if (w > Math.max(1000, this.ms || 0)) this.ms = Math.round(w); if (w < 10000) return; this.out = null; } if (now < this.next) return; this.next = now + 1000; this.out = { n: ++this.seq, t: performance.now() }; if (!this.net.ping(this.seq)) this.out = null; }
  /** The answer. The middle one of the last three, so that one slow answer is not shouted about. */
  pong(n, at = performance.now()) { if (!this.out || n !== this.out.n) return; this.L.push(at - this.out.t); this.out = null; if (this.L.length > 3) this.L.shift(); this.ms = Math.max(1, Math.round([...this.L].sort((a, b) => a - b)[this.L.length >> 1])); }
  /** What to write: a name, a number, how good it is. Nobody is far away in a world of one's own. */
  rows() { return [['FPS', this.fps, grade(-this.fps, -50, -30)], ...(this.net?.ping ? [['Ping', this.ms === null ? '...' : this.ms + ' ms', this.ms === null ? '' : grade(this.ms, 90, 180)]] : [])]; }
}
