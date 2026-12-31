// Hands on somebody: reaching for them, dragging them in, keeping hold while they fight it, and every way it ends.
// The one doing it and the one it is done to are posed for each other: they stand face to face, a forearm's length apart.
const WIDE = { rf: [-3.4, -.8, 0], lf: [3, .8, 0], z: -1.8 };
/** One fist in the collar, the other round the arm. */
const GRIP = { R: [7.6, -.9, 1.4], L: [7.2, 1.2, -1.8], lean: 1.4, w: [.2, -.5, .8] };
const CHOKE = { R: [8.4, -.8, 1.6], L: [8.2, .8, 1.4], lean: 1.7, hd: [.6, 0, .3] };
const legs = (P, b, s, l, run) => P({ ...b, z: (b.z || 0) + (s ? -.6 : run ? .6 : .1), rf: [s * l, -.4, s > 0 ? 0 : s ? run ? 2.6 : 1 : 0], lf: [-s * l, .4, s < 0 ? 0 : s ? run ? 2.6 : 1 : 2], tw: s * .5 });
const gait = (P, b, l, run) => [1, 0, -1, 0].map((s, i) => { const q = legs(P, b, s, l, run); if (i === 3) [q.rf, q.lf] = [[0, -.4, 2], [0, .4, 0]]; return q; });
/** Weapon out of the way in one hand: low, and pointing behind, never through whoever is being held. */
const AWAY = { R: [-1.6, -3, -5.4], w: [-.8, -.35, -.35] };
export function holds(A, P) {
  const S = o => P({ ...WIDE, ...GRIP, ...o }), T = o => P({ rf: [-1.6, -.5, 0], lf: [1.4, .5, 0], ...o });
  Object.assign(A, {
    grab: { f: [P({ ...WIDE, z: -3, lean: -1.4, R: [-2.4, -4.2, -1.8], L: [-1.2, 4.2, -1.4], tw: -1.4, hd: [.6, 0, -.3] }), P({ z: -2, lean: 4.2, R: [8.2, -4, .8], L: [8.2, 4, 1], rf: [-5.6, -.4, .6], lf: [5.4, .4, 0], hd: [1, 0, 0] }), P({ z: -2.4, lean: 4.8, R: [9.4, -.5, .8], L: [9.2, .7, -.6], rf: [-5.4, -.4, 0], lf: [5.2, .4, 0], hd: [1.1, 0, 0] }), P({ ...WIDE, z: -2.2, lean: 3.4, R: [5.4, .5, -2.4], L: [5.2, -.4, -3], hd: [1, 0, -.8] })] },
    seize: { f: [S({ lean: 4.6, R: [9.4, -.6, 1], L: [9.2, .9, -1], rf: [-5, -.6, 0], lf: [4.8, .6, 0], hd: [1, 0, 0] }), S({ z: -3.4, lean: -2.8, R: [4.2, -1.4, 1.6], L: [3.8, 1.8, -1], rf: [-4.6, -1, 0], lf: [4, .8, 0], tw: -1.8, hd: [-.6, 0, .3] }), S({ lean: 2.2, z: -2.2 })] },
    hold: { fps: 4, f: [S({}), S({ z: -2.4, lean: 2.2, R: [7.2, -.8, 1.8], L: [7.6, 1.2, -2], tw: .5 }), S({ lean: .6, R: [6.8, -1, 1.6], L: [6.6, 1.3, -1.4], hd: [-.2, 0, 0] }), S({ z: -2.2, lean: 1.8, L: [6.8, 1.4, -1.6], tw: -.5 })] },
    holdw: { fps: 7, f: gait(P, { ...GRIP, lean: 2.2, z: -.8 }, 3.2) },
    holdrun: { fps: 13, f: gait(P, { R: [8.8, -1.4, .6], L: [8.8, 1.4, .4], lean: 4.6, z: -1.4, hd: [1, 0, 0] }, 5.4, 1) },
    choke: { fps: 5, f: [P({ ...WIDE, ...CHOKE }), P({ ...WIDE, ...CHOKE, z: -2.3, R: [8.6, -.6, 2], L: [8.4, .9, 1.8], lean: 2.1, tw: .4 })] },
    chokew: { fps: 6, f: gait(P, { ...CHOKE, lean: 2.2, z: -.8 }, 2.6) },
    hpunch: { f: [S({ R: [-3.4, -3, .8], L: [7.2, 1.1, 1], lean: -.6, tw: -2.6, w: [-.5, -.4, .75] }), S({ R: [9.4, .3, 2.2], L: [5.8, 1.6, .8], lean: 3.4, tw: 2.6, w: [.3, .9, .3] }), S({ R: [5.6, 1.4, 1], L: [6.6, 1.3, 1], lean: 1.8, tw: 1.4, w: [.2, .8, .5] })] },
    hknee: { f: [P({ z: -2.4, lean: .6, R: [7.8, -1.7, 1.4], L: [7.8, 1.7, 1.4], rf: [-4.4, -.4, 1.4], lf: [1.2, .5, 0] }), P({ z: .8, lean: .6, R: [5.2, -1.9, -1], L: [5.2, 1.9, -1], rf: [6.8, -.2, 10.6], lf: [-.8, .4, 0], hd: [1, 0, -.8] }), P({ z: -1, lean: 1.2, R: [6.6, -1.4, .4], L: [6.6, 1.5, 0], rf: [2, -.4, 2.6], lf: [-.8, .4, 0] })] },
    toss: { f: [P({ ...WIDE, z: -3.6, lean: -1.4, R: [1.4, -6.4, -1.4], L: [3.4, -4.4, -2], tw: -4.4, hd: [-.4, 0, 0], w: [-.6, -.7, .1] }), P({ z: -2.4, lean: 1.6, R: [6.8, -4.4, 1.4], L: [7.4, -2, .8], tw: -1.6, rf: [-4, -.6, 0], lf: [4.4, .6, 0] }), P({ z: -1.2, lean: 5, R: [9.4, .4, 3], L: [8.8, 2, 2.4], tw: 3.4, rf: [-5.8, -.4, 1.4], lf: [5.2, .6, 0], hd: [1, 0, .2], w: [.8, .5, .3] }), P({ z: -2.2, lean: 4, R: [6.4, 3.4, -2.4], L: [3.4, 4.2, -3], tw: 3, rf: [-3.4, -.6, 0], lf: [4.4, .6, 0], hd: [.8, 0, -.2], w: [.4, .8, -.3] })] },
    /* the other half of it */
    seized: { f: [T({ lean: 3.4, z: -.6, R: [-3, -3.4, -3], L: [-2.6, 3.4, -2.4], rf: [-3.6, -.4, 1.6], lf: [-2, .4, 1], hd: [-2, 0, .8] }), T({ lean: 4.6, z: .8, R: [1.4, -4.6, 1.4], L: [2, 4.6, .8], rf: [-5, -.4, 2.4], lf: [-3.4, .4, 1], hd: [2, 0, -.8] }), T({ lean: -1.8, R: [5, -1, .6], L: [4.8, 1.3, 1], hd: [-1, 0, .6] })] },
    held: { fps: 6, f: [T({ lean: -1.8, z: .4, R: [5.6, -.7, 1.4], L: [5.4, .9, 1], hd: [-1, 0, .7] }), T({ lean: -2.6, z: .8, tw: 1.8, R: [5, -1.6, 1.8], L: [5.8, .3, .4], rf: [2.4, -.5, 2.4], lf: [-1, .5, 0], hd: [-1.4, .5, .4] }), T({ lean: -1.4, z: .2, R: [5.8, -.6, 1], L: [5.2, 1, 1.4], hd: [-.8, 0, .5] }), T({ lean: -2.8, z: .8, tw: -1.8, R: [5.8, -.3, .6], L: [4.8, 1.8, 1.8], rf: [-1.4, -.5, 0], lf: [2.2, .5, 2.6], hd: [-1.4, -.5, .4] })] },
  });
  /* with something in the right hand, the left does the holding */
  const free = ['grab', 'seize', 'hold', 'holdw', 'holdrun', 'choke', 'chokew', 'hknee']; for (const cat of ['blade', 'short', 'polearm', 'great', 'blunt', 'chain', 'ranged', 'gun']) for (const k of free) A[cat + ':' + k] = { ...A[k], f: A[k].f.map(q => ({ ...q, ...AWAY, L: [q.L[0], q.L[1] * .4, Math.max(q.L[2], k[0] === 'c' ? 1.4 : .8)] })) };
}
