// Animation library. Poses are 3D joint targets [forward, side(+left), up] so every direction is derived from one pose.
import { arm, armClean } from './arms.js';
const REST = { z: 0, f: 0, lean: 0, ls: 0, tw: 0, hd: [0, 0, 0], R: [.5, -1.2, -8], L: [.5, 1.2, -8], rf: [0, 0, 0], lf: [0, 0, 0], w: [.5, 0, -1] };
const P = o => ({ ...REST, ...o });
const wk = (s, l, z, run) => P({ z, lean: run ? 2.2 : .5, R: [-s * l * .9 + .5, -1, run ? -5.5 : -7.6], L: [s * l * .9 + .5, 1, run ? -5.5 : -7.6], rf: [s * l, 0, s > 0 ? 0 : (run ? 2.5 : 1) * (s ? 1 : 0)], lf: [-s * l, 0, s < 0 ? 0 : (run ? 2.5 : 1) * (s ? 1 : 0)], tw: s * (run ? 1 : .5), w: [run ? -.8 : .3, -.2, run ? -.3 : -1] });
const pass = (z, run, k) => P({ z, lean: run ? 2.2 : .5, rf: [0, 0, k ? 2.2 : 0], lf: [0, 0, k ? 0 : 2.2], R: [.5, -1.2, run ? -5 : -8], L: [.5, 1.2, run ? -5 : -8], w: [run ? -.8 : .3, -.2, run ? -.3 : -1] });
const ST = { R: [3, -1.2, -3.2], L: [4.8, 1.2, -1.8], rf: [-1.8, -.6, 0], lf: [2, .6, 0], z: -1, w: [.6, 0, .9] };
export const ANIMS = {
  idle: { fps: 2.2, f: [P({}), P({}), P({ z: 0, hd: [0, 0, -.5], R: [.5, -1.3, -7.6], L: [.5, 1.3, -7.6] }), P({ hd: [0, 0, -.5], R: [.5, -1.3, -7.6], L: [.5, 1.3, -7.6] })] },
  stance: { fps: 3.5, f: [P(ST), P({ ...ST, z: -1.6, R: [3, -1.2, -3.8], L: [4.8, 1.2, -2.4] })] },
  walk: { fps: 8, f: [wk(1, 3, -.6), pass(0, 0, 0), wk(-1, 3, -.6), pass(0, 0, 1)] },
  run: { fps: 12, f: [wk(1, 4.8, -.6, 1), pass(.8, 1, 0), wk(.35, 3, .4, 1), wk(-1, 4.8, -.6, 1), pass(.8, 1, 1), wk(-.35, 3, .4, 1)] },
  p1: { f: [P({ ...ST, R: [-1, -2, -2], tw: -1 }), P({ ...ST, R: [9, .5, -.5], L: [2, 1, -4], lean: 1.5, tw: 2, w: [1, 0, .1] }), P({ ...ST, R: [6, 0, -1.5], lean: 1, tw: 1, w: [1, 0, .4] })] },
  p2: { f: [P({ ...ST, L: [-1, 2, -2], tw: 1 }), P({ ...ST, L: [9.2, -.5, -.5], R: [2, -1, -4], lean: 2, tw: -2, rf: [-3, 0, 0], w: [.2, -.6, .6] }), P({ ...ST, L: [6, 0, -1.5], lean: 1, tw: -1 })] },
  p3: { f: [P({ ...ST, tw: -2, rf: [-2, 0, 2] }), P({ ...ST, z: 0, lean: -1.5, rf: [9.5, 0, 7.5], lf: [0, 0, 0], R: [-2, -3, -5], L: [2, 3, -3], tw: 1.5, w: [.8, -.8, .2] }), P({ ...ST, lean: 0, rf: [6, 0, 4], lf: [0, 0, 0] })] },
  p4: { f: [P({ ...ST, z: -3, lean: 2, R: [0, -2, -7], tw: -2 }), P({ ...ST, z: 1.5, lean: 1, R: [6, 0, 6.5], L: [-1, 2, -6], tw: 2.5, hd: [-.5, 0, .5], rf: [-3, 0, 0], w: [.4, 0, 1] }), P({ ...ST, z: 0, R: [4, 0, 5], L: [0, 2, -6] })] },
  heavy: { f: [P({ ...ST, z: -1.5, lean: -1.5, R: [-5, -2.5, -1], L: [4, 1, -2], tw: -3, w: [-.8, 0, .7] }), P({ ...ST, z: -1.5, lean: -1.5, R: [-6, -2.5, 0], L: [4, 1, -2], tw: -3, w: [-.8, 0, .7] }), P({ ...ST, z: -2, lean: 4, R: [9.5, 0, -1], L: [-3, 2, -4], tw: 3, rf: [-5, 0, 0], lf: [4, 0, 0], w: [1, 0, -.1] }), P({ ...ST, z: -1.5, lean: 3, R: [8, 0, -2], L: [-2, 2, -4], tw: 2, rf: [-4, 0, 0], lf: [3, 0, 0], w: [1, 0, -.3] })] },
  sweep: { f: [P({ ...ST, z: -3, tw: -3 }), P({ ...ST, z: -4.5, lean: -1, rf: [9, 1, 0], lf: [0, 1, 0], R: [-4, -4, -5], L: [2, 3, -4], tw: 2 }), P({ ...ST, z: -3.5, rf: [5, 3, 0] })] },
  axe: { f: [P({ ...ST, z: 1, R: [-2, -1, 7], L: [-1, 1, 7], lean: -1.5, w: [-.6, 0, .9] }), P({ ...ST, z: -3, lean: 4, R: [8, -.8, -4], L: [8, .8, -4], hd: [1, 0, -1], w: [.9, 0, -.6] }), P({ ...ST, z: -3, lean: 3.5, R: [7, -.8, -5], L: [7, .8, -5], w: [.8, 0, -.8] })] },
  slash1: { f: [P({ ...ST, R: [-2, -4, 3], tw: -2.5, w: [-.6, -.5, .7] }), P({ ...ST, R: [8, 1, 0], L: [-1, 2.5, -5], tw: 2, lean: 2, w: [.9, .5, 0] }), P({ ...ST, R: [4, 5, -5], tw: 2.5, lean: 1.5, w: [.2, .9, -.5] })] },
  slash2: { f: [P({ ...ST, R: [3, 5, -4], tw: 2.5, w: [0, .9, -.4] }), P({ ...ST, R: [8.5, -1, 0], L: [-2, 2.5, -5], tw: -1, lean: 2, w: [1, -.4, .2] }), P({ ...ST, R: [1, -6, 2], tw: -2.5, lean: 1, w: [0, -.9, .6] })] },
  thrust: { f: [P({ ...ST, R: [-5, -2, -2], L: [2, 1, -2], tw: -2, w: [1, 0, .05] }), P({ ...ST, lean: 3.5, R: [9.5, 0, -1], L: [-3, 2, -4], tw: 2, rf: [-4, 0, 0], w: [1, 0, 0] }), P({ ...ST, lean: 2.5, R: [8, 0, -1.5], tw: 1.5, w: [1, 0, 0] })] },
  barrage: { fps: 22, f: [P({ ...ST, R: [9.5, .6, 0], L: [0, 1.5, -2], lean: 2.4, tw: 2 }), P({ ...ST, L: [9.8, -.6, -1.5], R: [0, -1.5, -1], lean: 2.4, tw: -2 }), P({ ...ST, R: [9.4, 1.4, -2.4], L: [1, 1.5, -2], lean: 2.6, tw: 2 }), P({ ...ST, L: [9.6, 0, .8], R: [1, -1.5, -3], lean: 2.6, tw: -2 })] },
  grab: { f: [P({ ...ST, R: [2, -2, -2], L: [2, 2, -2], z: -1.5 }), P({ ...ST, R: [9, -1, -.5], L: [9, 1, -.5], lean: 3 }), P({ ...ST, R: [6, -.5, -1], L: [6, .5, -1], lean: 1.5 })] }, hold: { fps: 4, f: [P({ ...ST, R: [8.6, -.6, .6], L: [8.4, .8, -.4], lean: 1.4 }), P({ ...ST, z: -1.4, R: [8.6, -.6, .2], L: [8.4, .8, -.8], lean: 1.4 })] },
  ready: { fps: 5, f: [P({ ...ST, z: -2, lean: -.6, R: [5.4, 1.6, -.4], L: [6.6, -1, .8], hd: [.4, 0, -.6], w: [.3, .9, .5] }), P({ ...ST, z: -2.3, lean: -.6, R: [5.6, 1.4, -.8], L: [6.8, -1.2, .4], hd: [.4, 0, -.6], w: [.3, .9, .5] })] },
  dragger: { fps: 11, f: [P({ z: -3.4, lean: 5, R: [8.4, -.8, -7.6], L: [-3, 3, -3], rf: [5, 0, 0], lf: [-4, 0, 2.4], hd: [.6, 0, -.6] }), P({ z: -2.8, lean: 5, R: [8.4, -.8, -7.8], L: [-2, 3, -4], rf: [-3.6, 0, 2.6], lf: [5, 0, 0], hd: [.6, 0, -.6] })] },
  dragged: { fps: 9, lie: 1, f: [P({ R: [3, -4, 3], L: [1, 4, 5], rf: [1.4, 0, 1], lf: [-1, 0, 0] }), P({ R: [1, -4, 5], L: [3, 4, 3], rf: [-1, 0, 0], lf: [1.4, 0, 1] })] },
  bow: { fps: 9, f: [P({ z: -5.6, lean: 5, R: [6, -1.6, -7.4], L: [6, 1.6, -7.4], rf: [-5, 0, 0], lf: [3, 0, 0], hd: [2.4, 0, -3] }), P({ z: -5.6, ls: .4, lean: 5, R: [6, -1.6, -7.4], L: [6, 1.6, -7.4], rf: [-5, 0, 0], lf: [3, 0, 0], hd: [2.4, .4, -3] })] },
  tremble: { fps: 16, f: [P({ ...ST, z: -2.6, lean: -1.6, R: [3.4, .6, -2.6], L: [3.4, -.6, -2.6], hd: [-.6, 0, -.8] }), P({ ...ST, z: -2.6, ls: .5, lean: -1.6, R: [3.4, .8, -2.4], L: [3.4, -.4, -2.8], hd: [-.6, .5, -.8] })] },
  tumble: { fps: 14, f: [P({ z: 0, lean: -5, R: [5, -4, 1], L: [5, 4, 1], hd: [-2, 0, -1], rf: [5, 0, 4], lf: [3, 0, 2] }), P({ z: 1, lean: -6, R: [6, -4, 3], L: [4, 4, 0], hd: [-2, 0, -1], rf: [6, 0, 6], lf: [4, 0, 1] })] },
  // folded around a fist: hips thrown back, chest driven down, feet leaving the ground, then hanging there
  fold: { f: [P({ z: -1, lean: 3, f: -2, tw: 2.5, hd: [2, 0, -1], R: [5, -2.5, -4], L: [6, 2.5, -4], rf: [2, 0, 0], lf: [1, 0, 1] }), P({ z: 1.4, lean: 7.5, f: -4.5, tw: 3.5, hd: [3.4, 0, -3.4], R: [8, -2.6, -7], L: [8.6, 2.6, -6], rf: [1.6, 0, 3.4], lf: [.2, 0, 4.4] }), P({ z: 1.8, lean: 8, f: -4.8, tw: 3, hd: [3.6, 0, -4], R: [7, -2.2, -8.4], L: [7.4, 2.2, -8.2], rf: [2.6, 0, 3], lf: [1.2, 0, 4] })] },
  gut: { f: [P({ ...ST, z: -3.4, lean: 3.6, R: [9.6, .4, -4.6], L: [-4, 2.4, -2.4], tw: 3, rf: [-5.4, 0, 0], lf: [4.4, 0, 0], hd: [.6, 0, -.6] }), P({ ...ST, z: -3, lean: 4, R: [10, .4, -3.8], L: [-4.4, 2.4, -2], tw: 3.4, rf: [-5.6, 0, 0], lf: [4.6, 0, 0], hd: [.6, 0, -.4] }), P({ ...ST, z: -1.6, lean: 3, R: [9.6, 0, 0], L: [-3, 2, -3], tw: 3.4, rf: [-4, 0, 0], lf: [4, 0, 0] })] },
  guard: { fps: 1, f: [P({ ...ST, z: -1.5, R: [4, 1, .5], L: [4.6, -1, -1.2], hd: [0, 0, -1], w: [.2, .9, .4] })] },
  dodge: { f: [P({ z: -2, lean: 3, R: [-3, -3, -3], L: [-3, 3, -3], rf: [-4, 0, 1], lf: [3, 0, 0] }), P({ z: -4, lean: 5, R: [-5, -2, -2], L: [-5, 2, -2], rf: [-6, 0, 2], lf: [4, 0, 0], hd: [1, 0, -1] }), P({ z: -3, lean: 2, rf: [-3, 0, 0], lf: [3, 0, 0] })] },
  cast: { f: [P({ ...ST, R: [1, -1, -3], L: [1, 1, -3], z: -1 }), P({ ...ST, R: [8, -.8, 0], L: [2, 2, -4], lean: 1, tw: 1, w: [.8, -.4, .3] }), P({ ...ST, R: [8.4, -.8, .4], L: [2, 2, -4], lean: 1.4, tw: 1, w: [.8, -.4, .3] })] },
  cast2: { f: [P({ ...ST, R: [0, -2, -4], L: [0, 2, -4], z: -2 }), P({ ...ST, z: -1.5, lean: 2, R: [8, -1, -1], L: [8, 1, -1], rf: [-3, 0, 0] }), P({ ...ST, z: -1.5, lean: 2.4, R: [8.4, -1, -.6], L: [8.4, 1, -.6], rf: [-3, 0, 0] })] },
  sign: { fps: 4, f: [P({ R: [4.5, 2, -2.2], L: [4.5, -2, -2.8], lf: [0, .6, 0], rf: [0, -.6, 0] }), P({ R: [4.5, 2, -1.8], L: [4.5, -2, -2.4], lf: [0, .6, 0], rf: [0, -.6, 0] })] },
  raise: { f: [P({ z: -1, R: [1, -2, -5], L: [1, 2, -5] }), P({ R: [1, -2, 8], L: [1, 3, -6], hd: [0, 0, .5], w: [0, 0, 1] }), P({ R: [1, -2, 8.4], L: [1, 3, -6], w: [0, 0, 1] })] },
  slam: { f: [P({ z: 1, R: [1, -1.5, 7], L: [1, 1.5, 7] }), P({ z: -5, lean: 4, R: [5, -2, -7], L: [5, 2, -7], rf: [-3, 0, 0], lf: [2, 0, 0] }), P({ z: -5, lean: 4, R: [5, -2, -7], L: [5, 2, -7], rf: [-3, 0, 0], lf: [2, 0, 0] })] },
  clap: { f: [P({ R: [4, -5, -2], L: [4, 5, -2] }), P({ R: [6, 1, -1.5], L: [6, -1, -1.5], lean: .5 }), P({ R: [5, 0, -1.5], L: [5, 0, -1.5] })] },
  speak: { f: [P({ R: [4, 3, 1.5], L: [0, 1.5, -8], hd: [.5, 0, 0] }), P({ R: [2, -2, -3], L: [0, 1.5, -8], hd: [1.4, 0, 0], lean: 1.4 }), P({ R: [2, -2, -4], hd: [1, 0, 0], lean: 1 })] },
  hurt: { f: [P({ z: -1.5, lean: -3, R: [2, -4, -4], L: [2, 4, -4], hd: [-1.5, 0, 0], rf: [2, 0, 0], lf: [-2, 0, 0] }), P({ z: -1.5, lean: -2, R: [2, -3, -5], L: [2, 3, -5], hd: [-.5, 0, -.5] })] },
  meditate: { fps: 1.6, f: [P({ z: -6.5, R: [2.5, -1, -6], L: [2.5, 1, -6], rf: [3, 2, 1], lf: [3, -2, 1] }), P({ z: -6.5, hd: [0, 0, -.5], R: [2.5, -1, -6], L: [2.5, 1, -6], rf: [3, 2, 1], lf: [3, -2, 1] })] },
  sit: { fps: 1, f: [P({ z: -4.5, f: -1, rf: [4, -.5, 0], lf: [4, .5, 0], R: [3, -1, -6], L: [3, 1, -6] })] },
  // both hands snapped down hard, three times, then a look at them
  shake: { f: [P({ R: [5.4, -1.6, -3], L: [5.4, 1.6, -3], hd: [.8, 0, -1], w: [.8, 0, .3] }), P({ z: -.8, lean: 1.4, R: [5.8, -3.4, -7.6], L: [5.8, 3.4, -7.6], hd: [1, 0, -1.4], w: [.6, -.4, -.8] }), P({ R: [4.6, -1, -2], L: [4.6, 1, -2], hd: [.6, 0, -.8], w: [.8, 0, .3] }), P({ z: -.8, lean: 1.4, R: [6, -3.8, -7.4], L: [6, 3.8, -7.4], hd: [1, 0, -1.4], w: [.6, -.4, -.8] }), P({ R: [4.8, -1.2, -2.4], L: [4.8, 1.2, -2.4], hd: [.6, 0, -.8], w: [.8, 0, .3] }), P({ z: -.6, lean: 1, R: [5.4, -3.6, -7.8], L: [5.4, 3.6, -7.8], hd: [.8, 0, -1], w: [.6, -.4, -.8] })] },
  eat: { fps: 7, f: [P({ z: -5.4, lean: 5, R: [7, -1.4, -8], L: [7, 1.4, -8], rf: [-2.4, 0, 0], lf: [2, 0, 0], hd: [2.4, 0, -3] }), P({ z: -5, lean: 3.4, R: [5, -1, -1.4], L: [5, 1, -1.4], rf: [-2.4, 0, 0], lf: [2, 0, 0], hd: [1.8, 0, -1.4] }), P({ z: -5.2, lean: 3.8, R: [5, -1.4, -1], L: [5, 1.4, -1], rf: [-2.4, 0, 0], lf: [2, 0, 0], hd: [2.4, .4, -2] })] },
  crouch: { fps: 2, f: [P({ z: -5, lean: 3, R: [4, -1, -7], L: [4, 1, -7], rf: [-2, 0, 0], lf: [2, 0, 0], hd: [1, 0, 0] })] },
  push: { fps: 5, f: [P({ z: -5.5, lean: 4, R: [4, -2, -6], L: [4, 2, -6], rf: [-8, 0, 0], lf: [-7, 0, 0] }), P({ z: -3.5, lean: 4, R: [4, -2, -8], L: [4, 2, -8], rf: [-8, 0, 0], lf: [-7, 0, 0] })] },
  cheer: { fps: 5, f: [P({ R: [1, -3, 6], L: [1, 3, 6] }), P({ z: 1.2, R: [1, -3, 8], L: [1, 3, 8], hd: [0, 0, .5] })] },
  cross: { fps: 1.5, f: [P({ R: [3.6, 3, -3.4], L: [4, -3, -3.6], rf: [0, -.6, 0], lf: [0, .6, 0] })] },
  phone: { fps: 1, f: [P({ R: [4, .5, -2.5], hd: [.8, 0, -.5] })] },
  down: { fps: 1, lie: 1, f: [P({ R: [1, -4, -4], L: [1, 4, -5], rf: [0, -1, 0], lf: [0, 1, 0] })] },
};
arm(ANIMS, P); armClean(ANIMS, P);
/** The version of a move for whatever is in their hands. */
export const held = (name, cat, id) => id && ANIMS[id + ':' + name] ? id + ':' + name : cat && ANIMS[cat + ':' + name] ? cat + ':' + name : name === 'clean' ? 'shake' : name;
// In-between poses. Loops ease between keys; one-shot actions hold each key, then snap into the next one, so blows keep
// their timing and only gain follow-through.
const lerpPose = (a, b, k) => { const o = {}; for (const q in a) o[q] = Array.isArray(a[q]) ? a[q].map((v, i) => v + (b[q][i] - v) * k) : typeof a[q] === 'number' ? a[q] + (b[q] - a[q]) * k : a[q]; return o; };
const REC = /^(p\d|slash\d|thrust|heavy|axe|sweep|cast2?|slam|clap)$/, home = P({ ...ST });
for (const name in ANIMS) { const a = ANIMS[name], n = a.f.length; a.n = n; a.keys = a.f; if (a.fps) { const m = n < 2 || a.fps > 14 ? 1 : a.fps > 6 ? 2 : 4; if (m < 2) continue; const out = []; for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) { const u = j / m; out.push(lerpPose(a.f[i], a.f[(i + 1) % n], u * u * (3 - 2 * u))); } a.f = out; a.fps *= m; a.m = m; } else { const out = [], rec = REC.test(name.split(':').pop()); for (let i = 0; i < n; i++) { const q = a.f[i + 1] || (rec ? home : a.f[i]); for (const u of i === n - 1 && rec ? [0, .12, .4, .72] : i === n - 1 ? [0] : [0, .1, .34, .68]) { out.push(lerpPose(a.f[i], q, u)); (a.at ||= []).push((i + (u ? [.1, .34, .68, .12, .4, .72].indexOf(u) % 3 * .22 + .34 : 0)) / n); } } a.f = out; } }
/** The pose a frame number stands for, and one halfway between two of them. */
export const poseOf = (name, frame) => { const a = ANIMS[name] || ANIMS.idle; return a.f[Math.min(frame, a.f.length - 1)]; };
export const between = (n0, f0, n1, f1, k) => lerpPose(poseOf(n0, f0), poseOf(n1, f1), k);
/** First frame of a key pose, for portraits and previews. */
export const keyFrame = (name, i) => { const a = ANIMS[name] || ANIMS.idle; return a.at ? a.at.findIndex(v => v >= i / a.n - 1e-6) : i * (a.m || 1); };
export function animFrame(name, t, prog) {
  const a = ANIMS[name] || ANIMS.idle, n = a.f.length;
  if (a.fps) return Math.floor(t * a.fps) % n;
  const p = prog ?? 0, at = a.at; let i = n - 1; while (i > 0 && at[i] > p + 1e-6) i--; return i;
}
