// The body has given out, and something in it gets up. For as long as that takes, nothing else near it moves: whoever stands there sees it happen, and
// nobody is hit while they watch. Then it is over, and they are standing in front of somebody else.
import { dist } from './util.js'; import { TICK } from './rules.js'; import { shareOf, spread } from './vessel.js';
/** far: who sees it. Ticks: when somebody still standing has hit the ground, when a hand moves, when the body is hauled up, when it hangs there, when the eyes open, and the end. again: seconds before it is shown at length once more; in between it is over in a moment. */
export const ARISE = { far: 480, down: 26, stir: 54, haul: 92, hang: 120, open: 142, end: 176, again: 120, ask: 10 };
export const arise = {
  /** go: what actually happens, at the moment the eyes open. */
  arise(p, S, go) {
    if (p.scene) return true; if (S.sceneT > this.time || p.hush > this.tick || p.drive || p.box) { go(); return true; } S.sceneT = this.time + ARISE.again; const from = p.down || p.st.ko || p.blackout ? ARISE.down : 0, n = ARISE.end - from;
    this.unhand(p); p.act = p.dash = p.dodge = p.thrown = p.fold = p.channel = null; p.guard = false; p.vx = p.vy = 0; p.finBy = 0; p.immortal = 1; p.down = null; p.askT = 0; S.riseAsk = 0; p.z = 0; p.scene = { t: from, go, v: -1 };
    this.inRoom(this.roomOf(p), () => this.near(p.zone, p.x, p.y, ARISE.far, q => { if (q.kind === 'o' || q.kind === 'b' || q.dead || q.drive || q.box) return; q.hush = this.tick + n + 2; if (q !== p && q.kind !== 'p' && !q.act && dist(q, p) < 200) { q.face = Math.atan2(p.y - q.y, p.x - q.x); this.setDir(q, q.face); } if (q.kind === 'p') { q.in = { mx: 0, my: 0 }; q.send({ t: 'scene', id: p.id, n, at: from, c: S.vmC }); } })); p.hush = this.tick + n + 2; return true;
  },
  tickArise(p) {
    const A = p.scene, S = this.soulOf(p), t = ++A.t; if (!S) return this.endArise(p); p.z = t < ARISE.haul || t >= ARISE.hang + 6 ? 0 : t < ARISE.hang ? 11 * Math.sin((t - ARISE.haul) / (ARISE.hang - ARISE.haul) * 1.571) : 11 * (1 - ((t - ARISE.hang) / 6) ** 2); if (t < ARISE.open) { const v = t < ARISE.stir ? -1 : Math.min(4, Math.max(spread(shareOf(S)), (t - ARISE.stir) / 14 | 0)); if (v !== A.v) { A.v = v; p.app = this.lookOf(p); this.redescribe(p); } return; }
    if (A.go) { const go = A.go; A.go = null; A.v = -1; this.inRoom(this.roomOf(p), go); } if (t >= ARISE.end) this.endArise(p);
  },
  endArise(p) {
    const A = p.scene, S = this.soulOf(p); p.scene = null; p.z = 0; p.immortal = p.adm?.god ? 1 : 0; p.hush = 0; A.go?.(); this.inRoom(this.roomOf(p), () => this.near(p.zone, p.x, p.y, ARISE.far, q => { q.hush = 0; if (S && p.hostCh && q !== p && dist(q, p) < 120 && this.canHurt(p, q)) this.knock(q, Math.atan2(q.y - p.y, q.x - p.x), 90 + 200 * shareOf(S)); })); this.redescribe(p);
  },
  /** What the body is doing at this point of it. */
  arisePose(p) { const t = p.scene.t, A = ARISE, f = (a, b) => Math.min(.99, (t - a) / (b - a)); return t < A.down ? ['giveout', f(0, A.down), 1] : t < A.stir ? ['prone', 0, 1] : t < A.haul ? ['stir', f(A.stir, A.haul), 1] : t < A.hang ? ['haul', f(A.haul, A.hang), 1] : ['openeyes', f(A.hang, A.end), 1]; },
  /** They are given a moment to decide, and nobody takes it from them. */
  askRise(p, S) { S.riseAsk = 1; p.askT = this.tick + ARISE.ask * TICK; p.immortal = 1; this.later(ARISE.ask * TICK, () => this.askOver(p, S)); },
  askOver(p, S) { if (!p.askT || p.scene) return; p.askT = 0; S.riseAsk = 0; p.immortal = p.adm?.god ? 1 : 0; },
};
