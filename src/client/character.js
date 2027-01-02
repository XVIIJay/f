// Composes a character sprite from an appearance + pose. No sprite sheets: every outfit, hairstyle,
// weapon, injury and body type therefore works in every animation automatically.
import { tailor, press, cut, tone } from './detail.js'; import { drawFauna } from './fauna.js'; import { ragLimb, slash, hemBite, growAt, growW } from './tatter.js'; import { Layer } from './layer.js';
import { Buf, ramp, col, toneOf, picture } from './pixel.js';
import { ANIMS, animFrame, between, flipPose, leads } from './anim.js';
import { hairOf, paintHair, flowing, overNape } from './hair.js';
import { MARKSETS, TOPS, JACKETS, PANTS, SHOES, GLOVES, BELTS, FORMS, EYES } from '../engine/appearance.js';
import { rnd2 } from '../engine/util.js'; import { headSpec, paintHead } from './heads.js'; import { studio } from './studio.js';
export const FW = 72, FH = 72, CX = 36, GY = 60;
const D = Math.PI / 180;

const LY = new Layer(); LY.ease = 1;
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];

export function drawCharacter(a, animName, frame, dir, opt = {}) {
  if (a.fauna) return drawFauna(a, animName, frame, (ANIMS[animName] || ANIMS.idle).f.length, dir); if (ANIMS[animName]?.crawl && !opt.part) return flat(a, animName, frame, dir, opt);
  const buf = new Buf(FW, FH), an = ANIMS[animName] || ANIMS.idle; let p = opt.from ? between(opt.from[0], opt.from[1], animName, frame, opt.from[2] ?? .5) : an.f[Math.min(frame, an.f.length - 1)]; if (opt.sprawl) { /* from in front and behind, arms and knees go out to the sides, or they would be lost under the body */ const w = (v, k) => [v[0], v[1] * k, v[2]]; p = { ...p, R: w(p.R, 1.35), L: w(p.L, 1.35), rf: w(p.rf, 1.9), lf: w(p.lf, 1.9) }; } const sway = opt.sway || 0, ph = frame / (an.m || 1);
  /* the arm that would have done it is no use: the other one does it instead, with everything the other way round. A weapon goes with it */
  const noR = opt.lost?.armR === 1 || !!opt.limp?.includes('armR'), noL = opt.lost?.armL === 1 || !!opt.limp?.includes('armL'), lefty = noR && !noL, armed = opt.weapon && opt.weapon.cat !== 'fist'; if (noR !== noL && !FORMS[a.form | 0]?.beast && !an.lie && (armed ? noR : leads(animName) === (noR ? 1 : -1))) p = flipPose(p);
  const F = a.curse ? FORMS[a.form] : FORMS[0], side = dir === 2, up = dir === 1, lost = opt.lost || {};
  { /* a broken leg is felt with every step: down on the bad side, a hitch, and the good leg hurrying to catch up */
    const B = (opt.limp || []).filter(k => /leg/.test(k)); if (B.length && !an.lie) { const s = B.length > 1 ? 0 : B[0] === 'legL' ? 1 : -1, go = /^(walk|run|patrol)$/.test(animName), u = frame / an.f.length * 6.283, dip = go ? Math.max(0, Math.sin(u)) * 2.6 + (B.length > 1 ? 1.4 : .5) : B.length > 1 ? 2.2 : .8; p = { ...p, z: p.z - dip, ls: (p.ls || 0) + (go ? s * Math.max(0, Math.sin(u)) * 2.4 - s * .6 : -s * 1.5), lean: p.lean + (go ? 1.1 + Math.max(0, Math.sin(u)) * 1.2 : .5), hd: add(p.hd, [go ? .3 : 0, go ? -s * Math.max(0, Math.sin(u)) * .8 : s * .5, 0]) }; } }
  const jk = JACKETS[a.jk], top = TOPS[a.top], pt = PANTS[a.pt], sh = SHOES[a.sh], gl = GLOVES[a.gl], bl = BELTS[a.bl];
  const bulk = a.b + (F.hulk ? 3 : 0) - (F.thin ? 1 : 0), tall = a.h + (F.tall || 0) + (F.hulk ? 2 : 0), at = (L, v) => L[Math.max(0, Math.min(L.length - 1, Math.round(v)))];
  /* proportions. Height goes mostly into the legs, weight into shoulders, limbs and middle; the head stays the size it is */
  const legL = F.noLegs ? 8 : at([5, 6, 7, 8, 9, 11, 12, 13, 14, 15], tall + 3), T = at([7, 7, 8, 9, 10, 10, 11, 12, 12, 13], tall + 3) + (F.hulk ? 1 : 0), armLen = T * .5 + legL * .2 + 1.4 + (F.hulk ? 2.4 : 0) + (F.thin ? 1.5 : 0), AK = armLen / 8.6; if (p.z < 0 && legL !== 8 && !an.lie) p = { ...p, z: p.z * legL / 8 };
  const fl = F.noLegs === 'wisp' ? 3 : 0, sk = a.skin;
  const pr = side ? v => [CX + v[0] * .94 + v[1] * .46, GY - v[2] - v[1] * .24 + v[0] * .1] : up ? v => [CX - v[1], GY - v[2] - v[0] * .5] : v => [CX + v[1], GY - v[2] + v[0] * .5];
  const depth = side ? v => -v[1] + v[0] * .16 : up ? v => -v[0] : v => v[0];
  let pel = [p.f, 0, legL + p.z + fl], ch = [p.f + p.lean, p.ls, legL + p.z + fl + T];
  if (F.beast) { pel = [p.f - 4, 0, legL + p.z * .5 + 1]; ch = [p.f + 6 + p.lean * .5, 0, legL + p.z * .5 + 4]; }
  const sw = 4 + bulk * (bulk > 0 ? .8 : .5) - (bulk > 3 ? (bulk - 3) * .3 : 0), tw = p.tw || 0;
  const shD = bulk < -1 ? 1.7 : bulk < 2 ? 2.2 : bulk < 4 ? 2.6 : 3, shX = sw - (bulk < 0 ? .2 : .5), shF = side ? .8 : 0, shR = add(ch, [shF + tw * .7, -shX, -shD]), shL = add(ch, [-tw * .7, shX, -shD]); /* shoulders sit a little below the collar and inside the chest, and slope */
  const headC = add(ch, add(p.hd, [side ? .6 : 0, 0, 4.6 + (F.hulk ? -1.5 : 0)])); if (F.beast) headC[0] += 4;
  const parts = [], part = (z, fn) => parts.push([z, fn, parts.length]);
  const EV = a.curse ? a.ev || 0 : 0; const pat = (x, y, m) => a.curse && m === sk ? EV > 2 && Math.abs(Math.sin(x * .7 + Math.sin(y * .5) * 2.2) + Math.sin(y * .9 + x * .2)) < .05 + EV * .025 ? a.evC : a.pat ? patternAt(a, x, y, m) : m : m;

  // what fights have done to the cloth: 0 whole .. 4 in shreds, for torso, arms and legs
  const RP = a.rip || '', rip = i => +RP[i] || 0;
  // --- arms
  const VM = a.vm ? MARKSETS[a.vm] : null, /* how far they have got: everywhere, unless the body is still its owner's */ VS = a.vs ?? 5, VMA = VM && VS > 1 ? armBands(a.vm).filter(q => VS > 2 || q[0] < .5) : [];
  const outer = a.jk ? jk : top.sleeve !== undefined ? top : null, sleeveC = a.jk ? a.jkC : a.topC, sl0 = a.jk ? jk.sleeve : (top.sleeve || 0), innerSl0 = a.jk && sl0 < .5 && top.sleeve > sl0 ? top.sleeve : 0;
  /* arms and legs that grew back after the cloth on them was lost, and those that are still growing */ const BARE = a.br || '', GR = a.gr || '', growing = k => { const i = GR.indexOf(k); return i < 0 ? -1 : +GR[i + 4]; };
  const armW = bulk < -1 ? 2 : bulk < 2 ? 3 : bulk < 4 ? 4 : 5, foreW = bulk < 0 ? 2 : Math.max(2, armW - 1), sW = armW + (jk.wide ? 1 : 0);
  const LP = opt.limp || []; const arm = (s, rest, isL, lostK, extra) => { const dead = !extra && LP.includes(lostK), gs = lost[lostK] === 1 && !extra ? growing(lostK) : -1, bare = !extra && (gs >= 0 || BARE.includes(lostK)), sl = bare ? 0 : sl0, innerSl = bare ? 0 : innerSl0; 
    if ((lost[lostK] || bare) && !extra) { const P = [pr(s), pr(add(s, [0, 0, bare ? -1.5 : -3]))], cl = a.jk ? a.jkC : sl0 > 0 ? sleeveC : bare ? null : '#e8e2d4'; if (cl) part(depth(s) + (bare ? (side ? isL ? -5.9 : 6.6 : up ? 3.05 : 3.05) : .4), () => { LY.limb(P, armW, () => cl); /* what is left of the sleeve */ if (bare || lost[lostK] === 1) { const o = side ? 1 : (up ? -1 : 1) * (isL ? 1 : -1); LY.put(P[1][0] + o, P[1][1] + 2, cl, 1); LY.put(P[1][0] + o, P[1][1] + 3, cl, 1); LY.put(P[1][0] - o, P[1][1] + 2, cl, 1); } LY.flush(buf); }); if (lost[lostK] !== 2 && gs < 0 && !bare) return; }
    let h = F.beast && !extra ? [s[0] + (isL ? p.lf[0] : p.rf[0]) + 1, s[1] * .9, Math.max(0, isL ? p.lf[2] : p.rf[2])] : add(s, rest.map(v => v * AK)); if (!extra && isL && p.tg && opt.weapon && !dead && hR) { /* the other hand is on the shaft */ const m = Math.hypot(...p.w) || 1, u = Math.min(1, Math.abs(p.tg) / 2.5), q = p.w.map((v, i) => hR[i] + v / m * p.tg); h = h.map((v, i) => v + (q[i] - v) * u); } { /* arms do not stretch */ const v = [h[0] - s[0], h[1] - s[1], h[2] - s[2]], m = Math.hypot(...v), top = armLen * 1.08; if (m > top && !(F.beast && !extra)) h = s.map((q, i) => q + v[i] * top / m); }
    const dd = Math.hypot(h[0] - s[0], h[1] - s[1], h[2] - s[2]), b = Math.sqrt(Math.max(0, (armLen / 2 + .15) ** 2 - (dd / 2) ** 2));
    const el = [(s[0] + h[0]) / 2 - b * .5, (s[1] + h[1]) / 2 + b * .42 * (isL ? 1 : -1), (s[2] + h[2]) / 2 - b * .6];
    if (side && isL && !extra && Math.abs(h[0] - s[0]) < 2.2 && h[2] < s[2]) { h[0] -= 1.3; el[0] -= .8; } /* the far arm hangs behind the body, not out of its front */
    /* nothing holds a broken arm up. It hangs, bends where it should not, and swings a moment behind everything else */
    let bend = [el]; if (dead) { const o = isL ? 1 : -1, w = [0, 1, .3, -1, -.5, .6][(opt.wob || 0) % 6], fl_ = p.lean * .45; bend = [add(s, [-.2 - fl_ * .5 + w * .5, o * .9 + w * .3, -armLen * .4]), add(s, [-1 - fl_ - w * 1.1, o * 1.9 - w * .9, -armLen * .66])]; h = add(s, [.3 - fl_ + w * 2, o * .7 + w * 1.7, -armLen * (1.02 - Math.abs(w) * .05)]); }
    const prosthetic = lost[lostK] === 2, handD = Math.max(depth(h), depth(el));
    part((handD > depth(ch) + 1.2 ? 6 : depth(s) < -1 && side ? -6 : up && handD < -.5 ? -5 : 2.6) + handD * .05, () => {
      const g = a.gl && (!gl.left || isL) && !extra && !bare;
      const pts = [pr(s), ...bend.map(pr), pr(h)], wide = t => gs >= 0 ? growW(gs, t, t > .5 ? foreW : armW) : t < sl ? (t > sl * .6 ? sW : jk.puff && t < sl * .42 ? armW + 1 : t > .58 && !jk.wide ? foreW : armW) : t > .86 ? Math.min(foreW, 2) + (bulk > 3 ? 1 : 0) : t > .5 ? foreW : armW, mat = t => { if (gs >= 0) return growAt(gs, t, sk, a.curse);
        if (dead && t > .36 && t < .5 && t >= sl) return (t * 40 | 0) & 1 ? '#6a2a4a' : '#a8405a'; if (dead && t > .4 && t < .47) return shadeName(sleeveC || '#5a5464'); if (prosthetic && t > .3) return Math.floor(t * 9) % 3 ? '#8a90a4' : '#c7a040';
        if (a.bh && !extra && t > [1, .82, .64, .46][a.bh] && rnd2(t * 22 | 0, isL ? 1 : 0, 91) < (t > .84 ? .92 : .58)) { const dk = rnd2(t * 22 | 0, isL ? 3 : 2, 17) < .45; return a.bhv ? dk ? '#4a1f6a' : '#8a4ac0' : dk ? '#7a1220' : '#c0203a'; }
        if (t < sl && !extra && a.jk && jk.sleeve2) return t > sl - .1 ? a.jkC : a.jkC2; if (t < sl && !extra && !a.jk && top.layered && t > .42) return a.topC2; if (t < sl && !extra && !a.jk && top.wides && ((t * 5 | 0) & 1)) return a.topC2; if (t < sl && !extra && a.jk && jk.trim && t > sl - .13) return a.jkC2; if (t < sl && !extra && jk.quilt && ((t * 11 | 0) % 3 === 0)) return shadeName(sleeveC); if (t < sl && !extra) return (jk.stripeSleeve && t > .1 && t < .9 && !((t * 12 | 0) % 6)) ? a.jkC2 : t > sl - .08 && (jk.hem || top.hem) ? (a.jk ? a.jkC2 : a.topC2) : sleeveC;
        if (g && t > gl.l && !(gl.open && t > .93)) return gl.wrap && Math.floor(t * 20) % 3 === 0 ? '#d8cbb0' : gl.wrap ? '#f1f1ee' : a.glC;
        if (innerSl && t < innerSl) return a.topC;
        if (VM && VMA.some(([p, q]) => t >= p && t < q)) return a.vmC;
        if (a.bmark) { const k = a.bmark; if ((k === 1 && (t > .6 && t < .7 || t > .8 && t < .86)) || (k === 2 && ((t * 17 | 0) % 2)) || (k === 4 && ((t * 11 | 0) % 3 === 0)) || (k === 7 && ((t * 8 | 0) % 2))) return a.markC; if (k === 5) return (t * 16 | 0) % 4 ? '#f1f1ee' : '#d8cbb0'; if (k === 6 && (t * 13 | 0) % 5 === 0) return shadeName(sk); }
        return a.pat === 8 ? a.patC : a.curse && a.pat && rnd2(t * 10 | 0, isL ? 1 : 0, a.pat) > .6 ? a.patC : sk;
      };
      const root = { soft: extra ? [0, 0, 0] : [...pr(s), armW * .5 + 1.3] }, rg = !extra && !bare && !dead ? rip(isL ? 1 : 2) : 0, wear = P => rg && ragLimb(LY, P, sl, rg, isL ? 2 : 1, t => innerSl && t < innerSl && rg < 3 ? a.topC : a.pat === 8 ? a.patC : sk);
      if (!dead && dd < armLen * .8) { /* bent: the forearm lies over the upper arm, with a crease between them */ LY.limb(pts, wide, t => t <= .54 ? mat(t) : null); wear(pts); LY.flush(buf, true, true, 0, root); LY.limb(pts, wide, t => t > .5 ? mat(t) : null); wear(pts); LY.flush(buf, true, true, 0, { soft: [...pts[1], foreW * .5 + .3] }); } else { LY.limb(pts, wide, mat); wear(pts); LY.flush(buf, true, true, 0, root); }
      if (VM?.s && VS > 0 && !extra && !bare && !dead && sl < .1 && innerSl < .1) { const c = ramp(a.vmC)[2], X = Math.round(pts[0][0]), Y = Math.round(pts[0][1]), o = side ? 0 : (up ? -1 : 1) * (isL ? 1 : -1), P = VM.s === 1 ? [[0, 1], [o, 1], [-o, 0], [-o, 2], [0, 3]] : VM.s === 2 ? [[0, 1], [o, 1], [0, 2]] : [[0, 0], [-o, 1], [0, 2]]; for (const [x, y] of P) if (buf.get(X + x, Y + y)) buf.set(X + x, Y + y, c); }
      if (F.bug || a.ch === 5) { const q = pr(h); LY.put(q[0], q[1] + 1, a.patC, 1); LY.flush(buf, false, false); }
    });
    return h;
  };
  let hR = null; hR = arm(shR, p.R, false, 'armR'); const hL = arm(shL, p.L, true, 'armL');
  if (a.curse) for (let i = 0; i < a.limbs; i++) { arm(add(shR, [-.8, .4, -2.5 - i * 2]), [p.R[0] * .7 + 1.5 + i, p.R[1] - 3 - i, p.R[2] * .6 + 2 - i * 2], false, 'x', 1); arm(add(shL, [-.8, -.4, -2.5 - i * 2]), [p.L[0] * .7 + 1.5 + i, p.L[1] + 3 + i, p.L[2] * .6 + 2 - i * 2], true, 'x', 1); }

  // --- weapon
  const hW = lefty ? hL : hR, hO = lefty ? hR : hL; if (opt.weapon && hW && !(noR && noL)) { const w = p.w; part((up && w[0] > .3 ? -6 : w[2] < -.5 && !side && opt.weapon.shape !== 'fist' ? -4.5 : 6.5), () => { LY.ease = 0; drawWeapon(opt.weapon, pr(hW), pr(add(hW, w)), hO && pr(hO), buf); LY.ease = 1; }); }

  // --- legs
  const legW = bulk < -1 ? 2 : bulk < 2 ? 3 : bulk < 4 ? 4 : 5, pw = legW + (pt.wide ? 1 : 0);
  const leg = (sgn, off, k) => {
    const bad = LP.includes(k), gs = lost[k] === 1 ? growing(k) : -1, bare = gs >= 0 || BARE.includes(k), SHO = bare ? 0 : a.sh, hip = add(pel, [0, sgn * (1.9 + bulk * .3), 0]); if (bad) off = [off[0] * .45 - 1.5, off[1] + sgn * 1.5, 0]; off = [off[0] * (.3 + legL * .0875), off[1], off[2]]; let ft = [pel[0] - p.f + p.f * 0 + off[0], sgn * (2 + bulk * .32) + off[1], Math.max(0, off[2])]; if (F.beast) ft[0] = pel[0] + off[0]; else if (p.z < -4) ft[0] += 0;
    if (lost[k] && gs < 0) { ft = add(hip, [0, 0, -legL * .45]); if (lost[k] === 2) ft = [ft[0], ft[1], 0]; }
    const dd = Math.hypot(ft[0] - hip[0], ft[1] - hip[1], ft[2] - hip[2]), b = Math.sqrt(Math.max(0, (legL / 2 + .3) ** 2 - (dd / 2) ** 2)), kn = [(hip[0] + ft[0]) / 2 + b * (F.bug ? -.8 : .9), (hip[1] + ft[1]) / 2 + sgn * b * .25, (hip[2] + ft[2]) / 2 + b * .3];
    part((off[2] > 6.5 && !up || off[2] > 12 && p.z < -4.5 ? 3.2 /* a leg up this high is in front of the body it belongs to */ : -2) + depth(add(hip, [off[0] * .1, 0, 0])) * .1, () => {
      const A = pr(hip), B = pr(kn), C = pr(ft); C[1] -= .5; const L0 = bare ? Math.min(.2, pt.len || 0) : pt.len || 0, rl = bare || bad ? 0 : rip(sgn > 0 ? 3 : 4);
      LY.limb([A, B, C], t => gs >= 0 && t > .2 ? growW(gs, (t - .2) / .8, legW) : t < L0 && a.pt !== undefined ? (pt.wide === 2 && t > .25 ? pw + 1 : pw) : legW - (t > .5 && legW > 2 ? 1 : 0), t => { if (gs >= 0 && t > .2) return growAt(gs, (t - .2) / .8, sk, a.curse);
        if (lost[k] === 2 && t > .5) return '#8a90a4'; if (bad && t > .44 && t < .56) return (t * 40 | 0) & 1 ? '#6a2a4a' : '#a8405a';
        if (SHO && 1 - t < (sh.h || 0)) return sh.wrap ? ((t * 20 | 0) % 3 ? '#f1f1ee' : '#d8cbb0') : a.shC;
                if (t >= L0 && pt.hose !== undefined && t > pt.hose && !bare && !(rl > 1 && t > .4 && (t * 13 + sgn | 0) % 4 < rl - 1)) return '#1d1c26';
        if (t < L0 && pt.stripe && t > .08 && (t * 40 | 0) % 1 === 0 && t < L0 && sgn && t > .1 && (t * 22 | 0) % 2 === 0 && pt.stripe > 1) return a.topC2; if (t < L0 && pt.patch && (t > .5 && t < .62 && sgn > 0 || t > .26 && t < .34 && sgn < 0)) return shadeName(shadeName(a.ptC)); if (t < L0 && pt.strap && (t > .2 && t < .27 || t > .62 && t < .69)) return '#1b1620'; if (t < L0 && !(pt.torn && t > .55 && rnd2(t * 9 | 0, sgn, 3) > .5)) return pt.line && Math.abs(t - .5) < .4 && (t * 14 | 0) % 7 === 0 ? a.topC2 : pt.cuff && t > L0 - .12 ? (pt.wide === 2 ? '#d8cbb0' : a.ptC) : pt.over && t > .4 ? '#1c1e2b' : a.ptC;
        if (sh.sock && !bare && 1 - t < sh.sock) return '#f1f1ee'; if (VM?.l && VS > 2 && t >= L0 && (t > .84 && t < .92 || VM.l > 1 && t > .68 && t < .76)) return a.vmC;
        return a.pat === 8 ? a.patC : a.curse && a.pat && rnd2(t * 8 | 0, sgn, a.pat + 9) > .6 ? a.patC : sk;
      });
      if (rl && L0 > .3 && a.pt !== undefined) ragLimb(LY, [A, B, C], L0, rl, sgn + 3, () => a.pat === 8 ? a.patC : sk, 1, SHO ? 1 - (sh.h || 0) : 1); if (bare && L0) ragLimb(LY, [A, B, C], L0, 2, sgn + 2, t => gs >= 0 ? growAt(gs, Math.max(0, t - .2) / .8, sk, a.curse) || null : sk, 1);
      LY.flush(buf, true, true, 0, { soft: [A[0], A[1], 2.4] }); if (a.pt !== undefined && !pt.skirt && !bad && !bare) { press(buf, a.ptC, A, B, C, L0, side, pt.wide); if (pt.stripe) for (let t = .06; t < L0; t += .06) { const q = t < .5 ? [A[0] + (B[0] - A[0]) * t * 2, A[1] + (B[1] - A[1]) * t * 2] : [B[0] + (C[0] - B[0]) * (t - .5) * 2, B[1] + (C[1] - B[1]) * (t - .5) * 2], x = Math.round(q[0] + (side ? 0 : (up ? -sgn : sgn) * (pw / 2 - .4))), y = Math.round(q[1]); if (tone(buf, x, y, a.ptC, 0)) buf.set(x, y, ramp(a.topC2)[2]); } } if (!lost[k] || gs > 2) { const fx = side ? 1 : 0, m = gs === 3 ? '#a8303c' : SHO && !sh.open ? a.shC : a.pat === 8 ? a.patC : sk; const y = C[1]; for (let i = -1; i <= 1 + fx; i++) LY.put(C[0] + i, y, m); if (up || !side) { LY.put(C[0], y + (up ? 0 : 1), m); LY.put(C[0] + 1, y + (up ? 0 : 1), m); LY.put(C[0] - 1, y + (up ? 0 : 1), m); } if (sh.sole && SHO) for (let i = -1; i <= 1 + fx; i++) LY.put(C[0] + i, y + 1, sh.sole === 2 ? '#6b4a35' : sh.sole === 3 ? '#1b1620' : '#f1f1ee'); if (sh.plat && SHO) for (let i = -1; i <= 1 + fx; i++) LY.put(C[0] + i, y, '#f1f1ee'); if (sh.lace && SHO && !up) LY.put(C[0] + (side ? 1 : 0), y - 1, '#d8cbb0', 3); if (sh.open && SHO) LY.put(C[0], y, a.shC); }
      LY.flush(buf);
    });
  };
  if (!F.noLegs && !F.blob) { leg(-1, p.rf, 'legR'); leg(1, p.lf, 'legL'); }
  else if (F.noLegs) part(-2, () => { const sway = Math.sin(ph * 1.7) * 1.5; for (let i = 0; i <= 14; i++) { const t = i / 14, q = F.noLegs === 'snake' ? pr([pel[0] - t * 7 + Math.sin(t * 5 + ph) * 1, Math.sin(t * 6 + ph) * 3 * t, Math.max(0, pel[2] * (1 - t * 1.6))]) : pr([pel[0] - t * 3 * (1 + p.lean * .3), Math.sin(t * 4 + ph) * 1.5 * t + sway * t * .3, pel[2] * (1 - t) + 1]); LY.brush(q[0], q[1], Math.max(1, Math.round((6 + bulk) * (1 - t * .85))), F.noLegs === 'snake' && i % 4 === 0 ? a.patC : a.pt && F.noLegs === 'wisp' ? a.ptC : sk); } LY.flush(buf); });

  // --- tail & spikes & back items
  const away = side ? -1 : up ? 1 : -1; // is the back visible?
  if (a.curse && a.tl) part(up ? 4 : -5, () => { for (const s of a.tl === 4 ? [-1, 1] : [0]) for (let i = 0; i <= 12; i++) { const t = i / 12, q = pr(add(pel, [-1 - t * (10 + EV * 1.2), s * t * 6 + Math.sin(t * 5 + ph) * 2 * t, -1 - Math.sin(t * 2.6) * 4 + t * t * 9])); LY.brush(q[0], q[1], a.tl === 3 && t > .8 ? 4 : Math.max(1, 3 - t * 2.4 | 0), a.tl === 5 ? '#5c7a3a' : a.tl === 2 && i % 3 === 0 ? a.patC : sk); if (a.tl === 2 && i % 3 === 0) LY.put(q[0], q[1] - 2, a.patC, 3); } LY.flush(buf); });
  if (a.curse && a.sp) part(up ? 5 : -4.6, () => { const c = a.sp === 4 ? '#6f8f4a' : a.sp === 5 ? '#64c4f0' : a.patC; const n = a.sp === 3 ? 9 : 5; for (let i = 0; i < n; i++) { const k = i / (n - 1), base = a.sp === 2 ? add(ch, [-.5, (k - .5) * sw * 2.6, 0]) : add(pel, [(ch[0] - pel[0]) * k - 1.5, (i % 2 - .5) * (a.sp === 1 ? 1 : 5), T * k]); const tip = (a.sp === 2 ? add(base, [-1, (k - .5) * 5, 5]) : add(base, [-5 - (a.sp === 3 ? 2 : 0), (i % 2 - .5) * 4, 3])).map((v, q) => base[q] + (v - base[q]) * (1 + EV * .16)); const A = pr(base), B = pr(tip); LY.tri([A[0] - 1.4, A[1]], [A[0] + 1.4, A[1]], B, (x, y) => LY.put(x, y, c)); if (a.sp === 4) LY.brush(B[0], B[1], 2, i % 2 ? '#e79ab4' : '#7da84a'); } LY.flush(buf); });
  if (a.bk && !(opt.cloth && (a.bk === 1 || a.bk === 2 || a.bk === 8))) part(up ? 5.5 : -5.5, () => drawBack(a, pr, ch, pel, T, sw, ph, p, side, up, buf));

  // --- torso
  part(0, () => {
    const c0 = pr(ch), c1 = pr(pel), rows = Math.max(3, Math.round(Math.hypot(c1[1] - c0[1], F.beast ? c1[0] - c0[0] : 0))), hwT = side ? 3.6 + bulk * .55 : sw - .1, hwB = side ? 2.9 + bulk * .5 : 3 + bulk * .55 - (F.thin ? .6 : 0);
    if (F.blob) { const cy = GY - 9 - p.z * .3; for (let y = -12; y <= 9; y++) { const w = Math.sqrt(Math.max(0, 1 - (y / (y < 0 ? 12 : 9)) ** 2)) * (10 + bulk); LY.row(c0[0] - w, c0[0] + w, cy + y, (x, yy) => pat(x, yy, sk)); } LY.flush(buf); }
    else if (F.beast) { for (let i = 0; i <= 16; i++) { const t = i / 16, q = [c0[0] + (c1[0] - c0[0]) * t, c0[1] + (c1[1] - c0[1]) * t]; const r = Math.round(6 + bulk - t * 1.5); for (let j = -r / 2; j <= r / 2 + 1; j++) for (let k = -r / 2; k <= r / 2; k++) if (j * j + k * k <= r * r / 4 + .5) LY.put(q[0] + k, q[1] + j, pat(q[0] + k, q[1] + j, sk)); } LY.flush(buf); }
    else {
      const UNDER = '#343648', gash = (u, v, back) => slash(u, v, rows, hwT, rip(0), back);
      const SF = side ? 1 : 0; const layerOf = (u, v, back, y) => { // u px from centre, v row 0..rows. Turned a little, the middle of the chest sits forward of centre
        if (SF) u = (u - 1.5) * 1.18;
        const r = v / rows, half = hwT + (hwB - hwT) * r;
        if (a.jk) {
          const j = jk, op = j.open || 0, cape = j.cape;
          { const g = gash(u, v, back); if (g > 0) return a.top ? g > 1 && rip(0) > 3 ? sk : inner(u, v, back, 1) : g > 1 ? sk : UNDER; }
          const front = !back, uf = Math.abs(u);
          if (j.collar === 2 && v <= 0) return a.jkC; if (j.fur && v <= 2 && (uf > .8 + v * .5 || back)) return '#d8cbb0'; if (j.trim && front && !SF && u >= -1 && u < 0 && v > 0) return a.jkC2; if (j.emblem && back && uf < 2 && v > 2 && v < 6) return (Math.round(u) + v) & 1 ? a.jkC2 : a.jkC; if (j.emblem && front && !SF && u > 1 && u < 2.6 && v === 3) return a.jkC2; if (j.pouches && front && (v === 3 || v === 4 || v === 6 || v === 7) && uf > 1 && uf < 3.6) return v === 3 || v === 6 ? shadeName(a.jkC) : a.jkC2; if (j.letter && front && !SF && u > 1 && u < 3 && (v === 2 || v === 3 || v === 4 && u < 2)) return a.jkC2;
          if (!cape && op && (front ? uf <= (op === 1 ? 1.2 : Math.max(0, 1.6 - v * .28)) : false)) return inner(u, v, back);
          if (j.cross && front) { if (Math.abs(u - (v * .55 - 1.8)) < .8 && v < rows * .7) return a.jkC2; if (v < 3 && u < v * .55 - 1.8 && u > -2 + v * .3) return a.top ? a.topC : sk; }
          if (j.sash && (front || back) && Math.abs(u + v * .6 - 2.5) < 1.6) return a.jkC2;
          if (j.lapel && front && uf > 1 && uf < 2.6 - v * .25) return shadeName(a.jkC);
          if (j.waist && v === rows - 2) return a.jkC2; if (j.dbl && front && v > 0 && v % 3 === 1 && (uf >= 1.4 && uf < 2.4)) return a.jkC2; if (j.asym && front && Math.abs(u - (1.8 - v * .12)) < .6 && v > 0) return v % 3 === 1 ? a.jkC2 : shadeName(a.jkC); if (j.mantle && (v === j.mantle || v === j.mantle + 1 && uf > 2)) return shadeName(a.jkC);
          if (j.button && front && u >= 0 && u < 1 && v % 3 === 1) return a.jkC2;
          if (j.zip && front && uf < .6) return a.jkC2;
          if (j.hem && v >= rows - 1 && j.len <= 0) return a.jkC2;
          if (j.pocket && front && v > rows - 4 && v < rows - 1 && uf < 3 && (v === rows - 3 || uf > 2)) return shadeName(a.jkC);
          if (j.hood && v <= 1) return shadeName(a.jkC);
          if (j.len < 0 && v > rows + j.len) return inner(u, v, back);
          return a.jkC;
        }
        return inner(u, v, back);
      };
      const inner = (u, v, back, seen) => {
        if (!a.top) { if (a.bmark === 3 && !back && Math.abs(u) + Math.abs(v - 4) < 3 && (Math.abs(u) + v) % 2 === 0) return a.markC; return pat(u + 30, v, sk); }
        const t = top, uf = Math.abs(u); if (!a.jk && !seen && !t.wrap) { const g = gash(u, v, back); if (g > 0) return g > 1 ? sk : UNDER; }
        if (t.neck2 && v < 1) return a.topC2; if (t.tie && !back && uf < .6 && v < rows - 1) return a.topC2; if (t.collar && !back && v < 1 && uf > 0) return t.tie ? '#f1f1ee' : a.topC2;
        if (t.cross && !back) { if (Math.abs(u - (v * .5 - 1.8)) < .7 && v < rows * .65) return a.topC2; if (v < 3 && uf < 2 - v * .6) return sk; }
        if (t.wrap) return v > rows - 3 ? sk : v % 2 ? '#d8cbb0' : '#f1f1ee'; if (t.stripe && v % 3 === 1) return a.topC2; if (t.wides && (v >> 1) & 1) return a.topC2; if (t.graphic && !back && v > 1 && v < 6 && uf < 2 && (v * 3 + Math.round(u + 9) * 5) % 4) return a.topC2; if (t.sailor && (back ? v < 3 : v < 3 && uf > v * .7)) return a.topC2; if (t.hem && v >= rows - 1) return a.topC2;
        if (!t.sleeve && !t.wrap && !back && v < 1 && uf < 1.5) return sk;
        return a.topC;
      };
      for (let v = 0; v <= rows; v++) {
        const t = v / rows, cx = c0[0] + (c1[0] - c0[0]) * t, y = c0[1] + (c1[1] - c0[1]) * t; let h = hwT + (hwB - hwT) * Math.min(1, t * 1.25); if (v === 0) h -= 1; if (jk.wide || jk.cape) h += jk.cape ? t * 2.5 : .5;
        for (let x = Math.round(cx - h); x <= Math.round(cx + h); x++) { const u = x - cx; const m = v >= rows - 1 && !(a.jk && jk.len > 0) ? (a.pt !== undefined ? a.ptC : sk) : layerOf(u, v, up, y); const inside = Math.abs(u) < h - 1.2; const lip = rip(0) && (a.jk || a.top) && v < rows - 1 ? gash(SF ? (u - 1.5) * 1.18 : u, v, up) : 0; LY.put(x, y, m, lip === -1 ? 1 : lip === -2 ? 3 : inside && !up && !side && a.top === 0 && !a.jk && v === 4 && Math.abs(u) < 2.6 && Math.abs(u) > .4 ? 1 : -1); }
      }
      // belt
      if (a.bl) { const w = bl.w || 1, y = Math.round(c1[1] - 2); for (let j = 0; j < w; j++) for (let x = Math.round(c1[0] - hwB - .3); x <= Math.round(c1[0] + hwB + .3); x++) LY.put(x, y - j, bl.rope && (x + j) % 2 ? '#d8cbb0' : a.blC, 2); if (bl.buckle && !up) LY.put(c1[0] + (side ? 2 : 0), y, '#e8d44a', 3); if (bl.pouch) LY.brush(c1[0] - 3, y, 2, a.blC); if (bl.tail && !up) for (let j = 0; j < 4; j++) LY.put(c1[0] + 1.5 + (j > 2 ? .6 : 0), y + j, a.blC, 2); }
      LY.flush(buf); tailor(buf, a, jk, top, c0, c1, rows, hwT, side, up); if (VM && (!up || VS > 0)) bodyMarks(VM, c0, side, up, rows, a, buf, sk); if (a.op) { /* what is left of the shirt hangs from the belt */ const y = Math.round(c1[1]) - 1, w = Math.round(hwB); for (let x = -w; x <= w; x++) { const X = Math.round(c1[0]) + x; LY.put(X, y, a.op, x & 1 ? 2 : 1); if ((x + 9) % 3) LY.put(X, y - 1, a.op, 3); if ((x + 9) % 4 === 1) { LY.put(X, y + 1, a.op, 1); LY.put(X, y + 2, a.op, 2); } } LY.flush(buf); }
      if (F.hulk || (a.top === 0 && !a.jk && bulk > 0 && !up)) { /* pecs */ const y = c0[1] + 3; for (let x = -2; x <= 2; x++) if (x) buf.set(c0[0] + x, y, ramp(sk)[1]); }
    }
    if (a.curse && a.cmo === 6 && !up) { const q = pr([(ch[0] + pel[0]) / 2, 0, (ch[2] + pel[2]) / 2]); for (let x = -3; x <= 3; x++) { buf.set(q[0] + x + (side ? 1 : 0), q[1], col('#5c1f2c')); if (x % 2) buf.set(q[0] + x + (side ? 1 : 0), q[1] - 1, col('#f1f1ee')); } }
  });
  if (a.bk >= 3 && a.bk <= 7 && a.bk !== 6 && !up && !F.beast && !F.blob) part(.5, () => { const q = pr(ch), m = pr(pel), n = m[1] - q[1], cc = a.bk === 3 ? shadeName(a.bkC) : '#6b4a35'; for (let i = 0; i < n - 1; i++) { if (a.bk === 3) { for (const s of side ? [-.4] : [-1, 1]) { LY.put(q[0] + s * 2.4, q[1] + i + 1, cc, i ? 2 : 3); if (!side) LY.put(q[0] + s * 1.6, q[1] + i + 1, cc, 1); } } else { const x = side ? q[0] - 1.4 + i * .5 : q[0] + 3 - i * 6.4 / n; LY.put(x, q[1] + i + 1, cc, 2); LY.put(x - 1, q[1] + i + 1, cc, 1); } } LY.flush(buf, true, false); });
  /* a cape is held at the collar, and shows there from the front */ if ((a.bk === 1 || a.bk === 2 || a.bk === 8) && !up && !F.beast && !F.blob) part(3.1, () => { const q = pr(ch); for (let v = 0; v < 2; v++) if (side) LY.row(q[0] - 3.6 - v * .6, q[0] + 1.4 - v, q[1] + v, a.bkC, v ? 1 : 3); else { LY.row(q[0] - sw - .4 - v * .5, q[0] - 1.6 - v * 1.3, q[1] + v, a.bkC, v ? 1 : 3); LY.row(q[0] + 1.6 + v * 1.3, q[0] + sw + .4 + v * .5, q[1] + v, a.bkC, v ? 1 : 2); } LY.put(q[0] + (side ? 1.6 : 0), q[1] + 1, '#e8d44a', 3); if (!side) { LY.put(q[0] - 1, q[1] + 1, '#c7a040', 2); LY.put(q[0] + 1, q[1] + 1, '#c7a040', 2); } LY.flush(buf); });
  // rank shows: bone or bark at the shoulders, then down the arms, then a broken crown that floats
  if (EV > 1 && !F.blob && !F.beast) part(up ? 3.2 : 4.2, () => { for (const [s, sg] of [[shR, -1], [shL, 1]]) { const A = pr(add(s, [0, 0, 1])), n = EV > 3 ? 3 : EV > 2 ? 2 : 1; for (let i = 0; i < n; i++) { const B = pr(add(s, [-1 - i, sg * (2 + EV * .7 - i * .8), 3.2 + EV * .7 - i * 1.6])); LY.tri([A[0] - 1.8, A[1] + i * 1.6 + .6], [A[0] + 1.8, A[1] + i * 1.6], B, (x, y) => LY.put(x, y, a.evP)); } } LY.flush(buf); });
  if (EV > 4) part(6.8, () => { const q = pr(headC); for (let i = 0; i < 7; i++) { const t = i / 7 * 6.283 + ph * .4, x = q[0] + Math.cos(t) * 8.5, y = q[1] - 13 + Math.sin(t) * 2.4; LY.brush(x, y, 2, i & 1 ? a.evP : a.evC); LY.put(x, y - 2, a.evC, 3); } LY.flush(buf); });
  // skirts and coat tails hang over the legs
  const tail = Math.max(jk.len || 0, 0), skirt = pt.skirt || 0;
  if ((tail > 1 || skirt) && !F.noLegs && !F.beast && !F.blob) part(1, () => {
    const c = pr(pel), blow = (side ? -Math.abs(p.rf[0] - p.lf[0]) * .12 : (p.rf[0] - p.lf[0]) * .1) + sway * .55, spread = Math.min(3, (Math.abs(p.rf[0]) + Math.abs(p.lf[0])) * (side ? .3 : .12));
    const rg = Math.max(rip(3), rip(4)); if (skirt) { for (let v = -1; v < skirt; v++) { const h = (side ? 2.6 : 3.3) + bulk * .55 + (v + 1) * (pt.flare ? .55 : .35) + spread * v / skirt; LY.row(c[0] - h + blow * v * .22, c[0] + h + blow * v * .22, c[1] + v, (x) => rg && v >= skirt - 1 - hemBite(x - Math.round(c[0]), rg, 3) ? null : pt.pleat && (x & 1) && v > 0 ? shadeName(a.ptC) : a.ptC); } LY.flush(buf); }
    if (tail > 1) { const n = Math.min(tail, legL + p.z - 1); for (let v = -1; v < n; v++) { const h = (side ? 2.9 : 3.6) + bulk * .55 + (jk.wide ? .6 : 0) + v * .22 + spread * v / n; for (let x = Math.round(c[0] - h); x <= Math.round(c[0] + h); x++) { const u = x - c[0]; if (!up && !side && !jk.closed && Math.abs(u) < (jk.open ? 1.5 : jk.cross ? 0 : .4 + v * .16)) continue; if (side && u > h - .8 - v * .3 && jk.open) continue; if (jk.torn && v > n - 3 && rnd2(x, v, 3) > .5) continue; if (rg && v >= n - hemBite(x - Math.round(c[0]), rg, 1) * 1.5) continue; LY.put(x + blow * v * .3 + (sway && v > n - 4 ? Math.sin(x * .9 + ph) * .5 : 0), c[1] + v - (Math.abs(sway) > 1 && v > n - 3 && (x + (ph | 0)) % 3 === 0 ? 1 : 0), v === n - 1 && jk.hem ? a.jkC2 : a.jkC); } } LY.flush(buf); }
  });

  // --- head
  const H0 = parts.length; /* hair that falls past the chin hangs behind the body, not down the front of it */ if (!up) part(-4.8, () => { const q = headSpec(a), c = pr(headC), cx = Math.round(c[0]), y0 = Math.round(c[1]) - 5; if (q) paintHead(side ? q.s : q.f, '<', LY, buf, a, cx, y0); if (!q?.whole) drawHead(a, c, side, up, buf, { ...opt, only: 'behind' }, ph); });
  part(side ? 3 : up ? 3 : 3.5, () => drawHead(a, pr(headC), side, up, buf, opt, ph)); const H1 = parts.length;
  // --- neckwear
  const hairOver = !headSpec(a)?.whole && a.hat !== 6 && overNape(hairOf(a, headSpec(a)?.hair || headSpec(a)?.base || a.hd));
  if (a.nk) part(up ? hairOver ? 2.8 : 3.3 : 3.8, () => { // sits on the collar, over the chin's shadow, the same height from every side
    const q = pr(ch), c = a.nkC, w = side ? 3 : up ? 3.6 : 4, x = q[0] + (side ? .5 : 0), y = Math.round(q[1]);
    if (a.nk <= 2) { LY.row(x - w, x + w, y, c); LY.row(x - w - .4, x + w + .4, y + 1, c); LY.row(x - w + 1, x + w - 1, y + 2, shadeName(c)); if (!opt.cloth) { const n = a.nk === 2 ? 12 : 6; for (let i = 0; i < n; i++) LY.brush(side ? x - 3 - i * .55 : x + (up ? 1 : -2), y + 2 + (side ? i * .85 : i), 2, i > n - 2 ? shadeName(c) : c); } }
    else if (a.nk === 3) { LY.row(x - w + 1, x + w - 1, y + 1, c); if (!up) LY.put(x + (side ? 2 : 0), y + 2, '#e8d44a', 3); }
    else if (a.nk === 4) for (let i = -5; i <= 5; i++) LY.put(x + i * (side ? .55 : .85), y + (up ? 1 : 5 - Math.abs(i) * .75), i & 1 ? c : '#f1f1ee');
    else if (a.nk === 5) { for (let i = -4; i <= 4; i++) LY.put(x + i * (side ? .7 : .9), y + (up ? 1 : 4 - Math.abs(i) * .7), i & 1 ? '#e8d44a' : '#a9aeba', 3); if (!up) LY.put(x + (side ? 2 : 0), y + 5, '#e8d44a', 3); }
    else if (a.nk === 6) { LY.row(x - w + 1, x + w - 1, y + 1, shadeName(c)); if (!up) for (let i = 0; i < 8; i++) { const X = x + (side ? 2.4 : .3 + Math.sin(ph + i * .5) * .3 + sway * i * .08); LY.put(X, y + 2 + i, c); if (i > 1 && i < 7 && !side) LY.put(X + 1, y + 2 + i, c); } }
    else { LY.row(x - w + 1, x + w - 1, y, '#f1f1ee'); LY.row(x - w + .6, x + w - .6, y + 1, '#d8cbb0'); LY.row(x - w + 1.4, x + w - 1.4, y + 2, '#f1f1ee'); } LY.flush(buf); });

  { const n = pr(add(ch, [side ? -2 : 0, 0, 0])), hd = pr(headC); buf.j = [n[0], n[1], hd[0], hd[1] - 1.5]; const q = hR && pr(hR), l = hL && pr(hL), reachR = q ? hR[0] + Math.max(0, hR[2] - ch[2]) * .8 : 0, reachL = l ? hL[0] + Math.max(0, hL[2] - ch[2]) * .8 : 0, far = q && l ? Math.abs(reachR - reachL) < 2.5 ? [(q[0] + l[0]) / 2, (q[1] + l[1]) / 2] : reachR > reachL ? q : l : q || l || pr(ch), wq = lefty ? l : q, wd = opt.weapon && wq && !(noR && noL) ? pr(add(hW, p.w)) : null, wl = wd ? Math.hypot(wd[0] - wq[0], wd[1] - wq[1]) || 1 : 1, gl_ = opt.weapon ? Math.max(.35, Math.min(1, wl)) * (/smg/.test(opt.weapon.shape) ? 9 : /shotgun|rifle/.test(opt.weapon.shape) ? 13 : 8) : 0; buf.at = { mouth: [Math.round(hd[0]) + (side ? 4 : 0), Math.round(hd[1]) + (up ? 1 : 4)], eye: [Math.round(hd[0]) + (side ? 3 : 3), Math.round(hd[1]) + 1], crown: [hd[0], hd[1] - 10], hands: far, /* a hand that is not there is nowhere, and nothing may ask where */ ...(q ? { fr: q } : {}), ...(l ? { fl: l } : {}), muzzle: wd ? [wq[0] + (wd[0] - wq[0]) / wl * gl_, wq[1] + (wd[1] - wq[1]) / wl * gl_] : far }; }
  buf.neck = pr(ch); parts.sort((x, y) => x[0] - y[0] || x[2] - y[2]); for (const q of parts) if (!opt.part || (q[2] >= H0 && q[2] < H1) === (opt.part === 'head')) q[1]();
  if (a.hole && !F.blob && !F.beast) { // straight through: daylight in the middle, wet all round it, and a long run down the front
    const q = pr([(ch[0] + pel[0]) / 2, side ? 0 : -.4, pel[2] + (ch[2] - pel[2]) * .58]), hx = Math.round(q[0]), hy = Math.round(q[1]), rd = (a.curse ? ['#1c0830', '#50208a', '#8a3ecc', '#c49af4'] : ['#2a0408', '#7a0e1e', '#c81c32', '#ff6a78']).map(col), W = side ? 2.2 : 3.1;
    for (let y = -5; y <= 5; y++) for (let x = -5; x <= 5; x++) { const d = Math.hypot(x / W * 3.1, y), n = rnd2(x + 9, y + 9, 13); if (!buf.get(hx + x, hy + y)) continue; const o = (hy + y) * FW + hx + x; if (d < 1.9) buf.d[o] = 0x01000000; else if (d < 2.7) buf.d[o] = rd[0]; else if (d < 3.6) buf.d[o] = rd[n > .72 ? 3 : 2]; else if (d < 4.5 && n > .25) buf.d[o] = rd[1]; else if (d < 5.4 && n > .72) buf.d[o] = rd[2]; }
    for (const [x, len, k] of [[-2, 9, 1], [-1, 14, 2], [0, 6, 1], [1, 17, 1], [2, 10, 2], [3, 5, 1]]) for (let i = 3; i < len; i++) if ((!side || x < 2) && buf.get(hx + x, hy + i) && buf.d[(hy + i) * FW + hx + x] !== 0x01000000) buf.set(hx + x, hy + i, rd[i === len - 1 ? 3 : k]); }
  if (a.bu && !F.blob && !F.beast) { const hq = pr(headC), tq = pr(ch), pq = pr(pel); for (const w of a.bu.split(';')) { const [z, x, y] = w.split(' ').map(Number); if (z === 0 && up) continue; const X = Math.round(z === 0 ? hq[0] + x + (side ? 1.5 : 0) : z === 1 ? tq[0] + x * (side ? .5 : 1) : pq[0] + x * (side ? .5 : 1)), Y = Math.round(z === 0 ? hq[1] - 4 + y : z === 1 ? tq[1] + y : pq[1] + y); if (!buf.get(X, Y)) continue; const d = a.curse ? ['#1c0830', '#5a2a8a'] : ['#1a0408', '#a01a2e']; for (const [i, j] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (buf.get(X + i, Y + j)) buf.set(X + i, Y + j, col(d[1])); buf.set(X, Y, col(d[0])); for (let j = 2; j < 5; j++) if (buf.get(X, Y + j)) buf.set(X, Y + j, col(j < 4 ? d[1] : d[1])); } }
  if (a.sc && !F.blob) { const hq = pr(headC), tq = pr(ch), red = (a.curse ? ['#a46ad0', '#4a2070'] : ['#c8303f', '#7a1424']).map(col); for (const w of a.sc.split(';')) { const [x, y, d, f] = w.split(' ').map(Number), face = y < 0, X = Math.round(face ? hq[0] + x + (side ? 1.5 : 0) : tq[0] + x * (side ? .6 : 1)), Y = Math.round(face ? hq[1] - 5 - y + 1 : tq[1] + y), [dx, dy] = [[1, 1], [1, -1], [1, 0], [.5, 1]][d], l = face ? 2 : 3; if (face && up) continue; { const M = face ? X : Math.round(tq[0]), H = face ? 99 : side ? 3 : Math.max(2, Math.round(sw) - 1); cut(buf, sk, X, Y, dx, dy, l, f, red, M, H); if (a.curse && a.pat && a.patC) cut(buf, a.patC, X, Y, dx, dy, l, f, red, M, H); } } }
  if (opt.part) return buf; edge(buf);
  if (p.inv > .5) { let y0 = 0; while (y0 < GY && !buf.d.subarray(y0 * FW, y0 * FW + FW).some(v => v)) y0++; const d = buf.d.slice(), top = GY + 1 + y0; buf.d.fill(0); for (let y = y0; y <= GY + 2; y++) { const q = top - y; if (q >= 0 && q < FH) buf.d.set(d.subarray(y * FW, y * FW + FW), q * FW); } for (const k in buf.at) buf.at[k] = [buf.at[k][0], top - buf.at[k][1]]; if (buf.j) buf.j = [buf.j[0], top - buf.j[1], buf.j[2], top - buf.j[3]]; }
  if (an.lie) { const o = layDown(buf, side); o.at = {}; for (const k in buf.at) { const [x, y] = buf.at[k]; o.at[k] = [CX + (GY - 18 - y), GY - 5 + (x - CX)]; } return o; }
  return buf;
}
/** Selective outline: the silhouette's edge takes a very dark version of the colour beside it. */
function edge(buf) { const src = buf.d.slice(); for (let y = 1; y < FH - 1; y++) for (let x = 1; x < FW - 1; x++) { const i = y * FW + x; if (src[i]) continue; const n = src[i + FW] || src[i - 1] || src[i + 1] || src[i - FW]; if (n) { const u = toneOf(n); if (u && u[0].length === 7) { buf.d[i] = u[0][0]; continue; } const r = n & 255, g = n >> 8 & 255, b = n >> 16 & 255; buf.d[i] = (255 << 24 | (b * .2 + 14) << 16 | (g * .16 + 6) << 8 | (r * .2 + 8)) >>> 0; } } }
/**
 * Flat on the ground, face down, still going somewhere. The body is the standing one laid out: turned on its front from the side, seen along
 * its back and foreshortened towards or away from the camera. The head is drawn upright on top of it, because that is what somebody crawling
 * does: they look where they are going. A body without a head apart from it is only pressed lower.
 */
const LONG = 1.04;
function flat(a, name, frame, dir, opt) {
  const F = a.curse ? FORMS[a.form] : FORMS[0], side = dir === 2, away = dir === 1, o = new Buf(FW, FH), low = F.blob || F.beast, an = ANIMS[name], p = an.f[Math.min(frame, an.f.length - 1)];
  if (low) { const b = drawCharacter(a, 'walk', frame % ANIMS.walk.f.length, dir, { ...opt, weapon: null, from: null }), k = .74 + p.dip * .02; for (let y = 0; y < FH; y++) { const sy = Math.round(GY - (GY - y) / k); if (sy >= 0 && sy < FH) o.d.set(b.d.subarray(sy * FW, sy * FW + FW), y * FW); } o.at = {}; for (const q in b.at) o.at[q] = [b.at[q][0], GY - (GY - b.at[q][1]) * k]; return o; }
  /* from the front and from behind it is the back that shows */ const B = drawCharacter(a, name, frame, side ? 2 : 1, { ...opt, part: 'body', weapon: null, sprawl: !side }), H = drawCharacter(a, 'idle', 0, dir, { ...opt, part: 'head', weapon: null, from: null });
  const to = side ? (x, y) => [CX + (GY - 18 - y), GY - 6 + (x - CX)] : away ? (x, y) => [x, GY + 5 - (GY - y) * LONG] : (x, y) => [2 * CX - x, GY - 25 + (GY - y) * LONG], back = side ? (x, y) => [CX + (y - GY + 6), GY - 18 - (x - CX)] : away ? (x, y) => [x, GY - (GY + 5 - y) / LONG] : (x, y) => [2 * CX - x, GY - (y - GY + 25) / LONG];
  for (let y = 0; y < FH; y++) for (let x = 0; x < FW; x++) { const [u, v] = back(x, y), c = B.get(Math.round(u), Math.round(v)); if (c) o.set(x, y, c); } edge(o); edge(H);
  const n = to(...B.neck), dx = Math.round(n[0] + (side ? 3.4 : 0) - H.neck[0]), dy = Math.round(n[1] + (side ? .4 : away ? 3.6 : 5.4) + p.dip - H.neck[1]), floor = side ? GY + 1 : Math.round(n[1] + 11); /* hair lies on the ground, not in it */
  for (let y = 0; y < FH; y++) for (let x = 0; x < FW; x++) { const c = H.d[y * FW + x]; if (c && y + dy <= floor) o.set(x + dx, y + dy, c); }
  o.at = {}; for (const k in H.at || {}) o.at[k] = [H.at[k][0] + dx, H.at[k][1] + dy]; /* the head is one drawing, the hands belong to the other */ for (const k of ['hands', 'muzzle']) o.at[k] = to(...B.at[k]); return o;
}
function layDown(b, side) { const o = new Buf(FW, FH); for (let y = 0; y < FH; y++) for (let x = 0; x < FW; x++) { const c = b.d[y * FW + x]; if (c) o.set(CX + (GY - 18 - y), GY - 5 + (x - CX), c); } return o; }
const shades = new Map();
function shadeName(h) { let s = shades.get(h); if (!s) { const n = parseInt(h.slice(1), 16), f = v => Math.max(0, Math.min(255, v > 60 ? v * .72 : v + 26)) | 0; s = '#' + [n >> 16 & 255, n >> 8 & 255, n & 255].map(v => f(v).toString(16).padStart(2, '0')).join(''); shades.set(h, s); } return s; }
function patternAt(a, x, y, m) { x |= 0; y |= 0; switch (a.pat) { case 1: return (y + (x >> 2)) % 4 === 0 ? a.patC : m; case 2: return rnd2(x >> 2, y >> 2, 7) > .62 ? a.patC : m; case 3: return x % 7 === 3 || (y % 6 === 3 && x % 2) ? a.patC : m; case 4: return (x + (y & 1)) % 2 === 0 && y % 2 === 0 ? a.patC : m; case 5: return Math.abs(Math.sin(x * .9 + y * .7) + Math.sin(y * 1.3)) < .25 ? a.patC : m; case 6: return rnd2(x >> 1, y >> 1, 11) > .82 ? a.patC : m; case 7: return x > CX ? a.patC : m; case 9: return (x * 3 + y * 5) % 11 < 3 ? a.patC : m; } return m; }

const FW2 = [[4, 5, 5.5, 5.5, 5.5, 5.5, 5.5, 5.5, 5, 4, 2.6], [4, 5, 5.4, 5.4, 5.4, 5.4, 5.4, 5, 4.4, 3.4, 2.2], [4, 5, 5.6, 5.6, 5.6, 5.6, 5.6, 5.6, 5.4, 4.8, 3.6], [4, 5, 5.4, 5.4, 5.4, 5.4, 5.2, 4.8, 3.8, 2.6, 1.2], [4.4, 5.6, 6, 6, 6, 6, 6, 6, 5.4, 4.4, 3], [3.6, 4.6, 5, 5, 5, 5, 5, 4.8, 4.2, 3.4, 2]];
function drawHead(a, c, side, up, buf, opt, ph) { const frame = ph, sway = opt.sway || 0;
  const cx = Math.round(c[0]), cy = Math.round(c[1]), y0 = cy - 5, sk = a.skin, C = a.curse, ch = C ? a.ch : 0, rows = FW2[a.face], L = LY, ex = opt.expr ?? a.expr;
  const eyeRow = y0 + 5; // first eye row
  const hatHide = a.hat === 2 || a.hat === 6 || a.hat === 4 || a.hat === 5 || a.hat === 3 || a.hat === 12;
  const showHair = !(C && ch !== 0 && ch !== 5 && a.hb === 21);
  const HD = headSpec(a), whole = HD?.whole, wears = whole ? null : HD ? HD.hair || HD.base ? hairOf(a, HD.hair || HD.base) : null : a.hd || showHair ? hairOf(a) : null, veil = wears?.veil, nearL = opt.near === 'L', view = up ? 'b' : side ? 's' : 'f', lid = hatHide && a.hat !== 12;
  /* Where hair may go, from the crown down: never over the eyes, nose and mouth, and below the chin only behind the shoulder line or as a lock beside the neck. */
  const keep = up ? null : side ? (x, y, m) => m?.over ? !veil || nearL : y > 10 ? x < -1 - (y - 10) * .6 : y > 4 ? x < 0 || veil && nearL && m?.f && y < 8 : true : (x, y, m) => y > 4 && y < 10 ? Math.abs(x) > 4 || !!m?.over && (veil || y < 7) || veil && x > 0 && y < 8 : true;
  const hair = (layer, k = keep, only = null) => wears && paintHair(wears, view, layer, L, buf, cx, y0, { c: a.hairC, c2: a.hairC2, tie: a.hatC, hv: a.hv | 0, sway, drag: opt.drag | 0, keep: lid ? (x, y, m) => y > 0 && (!k || k(x, y, m)) : k, pick: [null, g => g > .7, (g, h) => g + h * .3 > .62, (g, h) => h < .27, (g, h, x) => up ? x < 0 : side ? nearL : x > 0, g => g < .22][a.hg | 0], only: a.hat === 6 ? m => m.f && !m.over && layer !== '<' : lid ? m => !m.up : only });
  if (opt.only === 'behind') { if (a.hat !== 6) { hair('<', null); if (side) hair('', (x, y, m) => y > 6 && x < 2 && !m.f); } return; }
  const ops = HD && (side ? HD.s : up ? HD.b : HD.f); if (HD && up) paintHead(ops, '<', L, buf, a, cx, y0); if (up) hair('<');
  // skull
  if (HD?.whole) { /* the drawn head replaces the skull */ } else if (ch === 0 || ch === 5 || ch === 6 || ch === 9) for (let i = 0; i < 11; i++) { const w = rows[i]; if (side) L.row(cx - Math.min(4.6, w), cx + Math.min(4.4, w - (i > 8 ? .2 : .6)), y0 + i, (x, y) => C ? patternAt(a, x, y, sk) : sk); else L.row(cx - w + (w % 1 ? .5 : 0), cx + w - (w % 1 ? .5 : 0), y0 + i, (x, y) => C ? patternAt(a, x, y, sk) : sk); }
  else drawCurseHead(a, ch, cx, cy, y0, side, up, frame);
  L.flush(buf);
  if ((ch === 0 || ch === 5) && !HD?.whole) { // ears
    if (!side) { for (const s of [-1, 1]) { const x = cx + s * Math.round(rows[5] + .4); L.put(x, y0 + 5, sk, s > 0 ? 1 : 2); L.put(x, y0 + 6, sk, 1); L.flush(buf, false, false); if (a.er) earring(a, buf, x, y0 + 7); } }
    else { for (const [x, y, k] of [[-2, 4, 2], [-1, 4, 3], [-2, 5, 2], [-1, 5, 1], [0, 5, 3], [-1, 6, 2], [-2, 6, 1], [-1, 7, 1]]) buf.set(cx + x, y0 + y, ramp(sk)[k]); if (a.er) earring(a, buf, cx - 1, y0 + 7); }
  }
  if (HD) { paintHead(ops, '', L, buf, a, cx, y0); if (HD.whole) paintHead(ops, '=', L, buf, a, cx, y0); }
  if (!up) { if (!HD?.whole) drawFace(a, cx, y0, side, buf, ex, ch, opt); if (a.vm) vesselFace(a, cx, y0, side, buf); if (a.bz || a.fs) beatenFace(a, cx, y0, side, buf, opt.near); if (a.fb) bloodyFace(a, cx, y0, side, buf); }
  hair(''); if (HD && !whole) paintHead(ops, '=', L, buf, a, cx, y0);
  if (a.hx === 5 || a.hx === 6 || a.hx === 8) { const c2 = a.hatC; if (a.hx === 5) { L.ease = 0; const T_ = (P, t) => L.tri(...P.map(([x, y]) => [cx + x, y0 + y]), (x, y) => L.put(x, y, c2, t)); if (up) { T_([[0, 2], [-5, -.6], [-4.6, 4]], 2); T_([[0, 2], [5, -.6], [4.6, 4]], 2); for (const s of [-1, 1]) for (let i = 0; i < 4; i++) L.put(cx + s * (1 + i * .5), y0 + 4 + i, c2, 1); L.brush(cx, y0 + 1.5, 2, c2, 3); } else if (side) { T_([[-5.6, 2], [-9, -.8], [-8.6, 3.4]], 2); for (let i = 0; i < 4; i++) L.put(cx - 6 - i * .4, y0 + 4 + i, c2, 1); L.brush(cx - 6, y0 + 1.5, 2, c2, 3); } else for (const s of [-1, 1]) for (let i = 0; i < 4; i++) L.row(cx + s * 7 - (s < 0 ? i < 1 || i > 2 ? 0 : 1 : 0), cx + s * 7 + (s > 0 ? i < 1 || i > 2 ? 0 : 1 : 0), y0 - .4 + i, c2); } else if (a.hx === 8) { if (!up && !(side && opt.near !== 'L')) { L.put(cx + 3, y0 + 2, '#e8d44a', 3); L.put(cx + 4, y0 + 3, '#e8d44a', 3); } } else if (!side || opt.near === 'L') for (const i of [0, 1, 2]) L.put(cx + (side ? -2 : up ? -5 : 5), y0 + 5 + i * 2, i % 2 ? '#f1f1ee' : c2, 2); L.flush(buf); L.ease = 1; }
  if (C) curseExtras(a, cx, cy, y0, side, up, buf, frame, opt.near);
  if ([8, 9, 10, 11, 13, 14, 15].includes(a.hat)) L.ease = 0; headgear(a, cx, y0, side, up, buf, opt); L.ease = 1;
  if (a.fw) { const long = overNape(wears) && a.hat !== 6; if (up) tiedBehind(a, cx, y0, buf, long); else { if (side) roundTheSide(a, cx, y0, buf, long); facewear(a, cx, y0, side, buf, opt.near); } }
}
function earring(a, buf, x, y) { const g = col('#e8d44a'); if (a.er === 1) buf.set(x, y - 1, g); else if (a.er === 2) { buf.set(x, y, g); buf.set(x, y + 1, g); } else if (a.er === 3) { buf.set(x, y, col(a.hatC)); buf.set(x, y + 1, col(a.hatC)); buf.set(x, y + 2, g); } else buf.set(x, y, col('#1c1e2b')); }
function drawFace(a, cx, y0, side, buf, ex, ch, opt) {
  const sk = ramp(a.skin), S = (x, y, c) => buf.set(x, y, c), ink = col('#1b1620'), W = col('#f4f4fb'), W2 = col('#c9cee0'), c1 = ramp(a.eyeC), c2 = a.eyeC2 ? ramp(a.eyeC2) : c1;
  const hollow = ch === 6; const ce = a.curse ? a.ce : 0;
  if (a.six && a.fw !== 4 && a.fw !== 9 && a.hat !== 6) { // Six Eyes: lit from inside, pale lashes, a hard white catchlight
    const ice = ['#1a6ad8', '#3fb4ff', '#8fe6ff', '#e6fbff'].map(col), L = side ? [[2, 0]] : [[-4, 0], [2, 0]]; for (const [ox] of L) { for (let j = 0; j < 3; j++) for (let i = 0; i < 3; i++) { if (j === 0 && i === (ox < 0 ? 0 : 2)) continue; S(cx + ox + i, y0 + 5 + j, j === 0 ? col('#c8dcf0') : i === 1 ? ice[j === 1 ? 3 : 2] : ice[j === 1 ? 1 : 0]); } S(cx + ox + 1, y0 + 8, ice[1]); }
    if (!side && a.mouth !== undefined) { S(cx, y0 + 8, sk[1]); S(cx - 1, y0 + 9, sk[0]); S(cx, y0 + 9, sk[0]); S(cx + 1, y0 + 9, a.mouth === 1 || a.mouth === 7 || a.mouth === 5 ? sk[0] : sk[1]); } if (a.mark || a.mark2) for (const m of new Set([a.mark, a.mark2])) if (m) mark(m, a, cx, y0, side, S, opt.near); return; }
  if (a.mark || a.mark2) for (const m of new Set([a.mark, a.mark2])) if (m) mark(m, a, cx, y0, side, S, opt.near);
  if (!hollow && ce !== 8 && !(ch === 1 || ch === 3 || ch === 7 || ch === 8)) {
    if (ce === 0 || ce === 3 || ce === 6) {
      let e = EYES[a.eye].p; if (opt.shut || ex === 1) e = EYES[8].p; else if (ex === 4) e = EYES[4].p; else if (ex === 7) e = EYES[3].p; else if (ex === 2) e = a.eye === 8 ? e : EYES[2].p;
      const put = (mx, my, k, r) => { const x = mx, y = y0 + 5 + my; if (k === 'l') S(x, y, ink); else if (k === 'w') S(x, y, my === 2 ? W2 : W); else if (k === 'i') S(x, y, my === 1 ? r[1] : r[2]); else if (k === 'd') S(x, y, r[0]); };
      for (let j = 0; j < 3; j++) for (let i = 0; i < 3; i++) { const k = e[j][i]; if (side) { if (i) put(cx + 1 + i, j, k, c1); } /* the pupil leads, the white follows */ else { put(cx - 3 + i - 1 + 0, j, k, c2); put(cx + 3 - i + 1, j, k, c1); } }
      if (ce === 6) for (const x of side ? [cx + 3] : [cx - 2, cx + 2]) { S(x, y0 + 6, c1[4]); S(x, y0 + 7, c1[3]); }
      if (ce === 3) for (const x of side ? [cx + 2] : [cx - 3, cx + 3]) { S(x, y0 + 9, c1[3]); S(x, y0 + 3, c1[3]); S(x, y0 + 4, ink); }
    } else { // supernatural eyes
      const eye = (x, y, r) => { for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) if (i * i + j * j <= r * r + .5) S(x + i, y + j, c1[4]); S(x, y, ink); if (r > 1) S(x, y - 1, ink); };
      const f = side ? 2 : 0; if (ce === 1) eye(cx + f, y0 + 6, 2); else if (ce === 2) { eye(cx + f, y0 + 3, 1); if (!side) eye(cx - 3, y0 + 7, 1); eye(cx + 3, y0 + 7, 1); } else if (ce === 4) for (const [x, y] of [[-3, 4], [1, 3], [4, 6], [-1, 7], [2, 9]]) S(cx + x, y0 + y, c1[4]), S(cx + x + 1, y0 + y, ink); else if (ce === 5) for (const x of side ? [3] : [-3, 3]) for (let j = 4; j < 9; j++) S(cx + x, y0 + j, j === 6 ? ink : c1[3]); else if (ce === 7) for (const x of side ? [2] : [-4, 4]) { for (let j = 0; j < 5; j++) S(cx + x, y0 - j, sk[1]); eye(cx + x, y0 - 6, 1); }
    }
    let b = a.brow; if (ex === 2) b = 3; if (ex === 3) b = 4; const hc = ramp(a.hairC); const bc = a.hairC === '#eef0f6' ? hc[1] : hc[0];
    if (b && ce === 0) { const bw = b === 5 ? 2 : 3; for (let i = 0; i < bw; i++) { const dy = b === 3 ? (i === 2 ? 1 : 0) : b === 4 ? (i === 0 ? 1 : 0) : b === 6 ? (i === 1 ? -1 : 0) : 0; if (b === 7 && i === 0) continue; const Y = y0 + 4 + dy - (ex === 4 ? 1 : 0); if (side) S(cx + 4 - (bw - 1 - i) + (0), Y, bc); else { S(cx - 4 + i, Y, bc); S(cx + 4 - i, Y, bc); } if (b === 2 && !side) { S(cx - 4 + i, Y - 1, bc); S(cx + 4 - i, Y - 1, bc); } } }
  }
  if (ch === 0 || ch === 5 || ch === 9 || ch === 6) {
    if (a.nose && ch !== 6) { if (side) { S(cx + 5, y0 + 7, sk[2]); if (a.nose > 2) S(cx + 5, y0 + 8, sk[1]); } else { S(cx, y0 + 8 - (a.nose === 2 ? 1 : 0), sk[a.nose === 4 ? 1 : 1]); if (a.nose === 3) S(cx + 1, y0 + 8, sk[1]); } }
    let m = a.mouth; if (ex === 1) m = 5; if (ex === 3) m = 2; if (ex === 4) m = 3; if (ex === 6) m = 7; if (opt.talk) m = 3; if (opt.shout) m = 3;
    const mc = col('#7a3a3a'), my = y0 + 9, f = side ? 3 : 0, dk = sk[0]; const cm = a.curse ? a.cmo : 0;
    if (cm === 1 || cm === 2) { const w = cm === 2 ? 4 : 2; for (let x = side ? 0 : -w; x <= w; x++) { S(cx + x + (side ? 1 : 0), my, ink); S(cx + x + (side ? 1 : 0), my + (cm === 2 && Math.abs(x) > 2 ? -1 : 0), x & 1 ? W : ink); } } else if (cm === 3) for (let j = 0; j < 4; j++) S(cx + f, my - 1 + j, j & 1 ? W : mc); else if (cm === 4) for (let x = -3; x <= 3; x++) { S(cx + x + (side ? 1 : 0), my, dk); if (x & 1) { S(cx + x + (side ? 1 : 0), my - 1, dk); S(cx + x + (side ? 1 : 0), my + 1, dk); } } else if (cm === 5) { for (const x of side ? [3] : [-2, 2]) { S(cx + x, my, W); S(cx + x, my - 1, W); } }
    else if (side) { S(cx + 3, my, m === 1 || m === 5 ? mc : dk); if (m !== 6) S(cx + 2, my + (m === 1 || m === 5 ? -0 : 0), m === 3 ? mc : dk); if (m === 3) S(cx + 3, my + 1, mc); }
    else switch (m) { case 0: S(cx, my, dk); S(cx - 1, my, dk); S(cx + 1, my, sk[1]); break; case 1: S(cx - 2, my - 1 + 1, sk[1]); S(cx - 1, my, mc); S(cx, my, mc); S(cx + 1, my, mc); S(cx + 2, my - 1, sk[1]); break; case 2: S(cx - 1, my + 0, dk); S(cx, my - 0, dk); S(cx + 1, my, dk); S(cx - 2, my + 1, sk[0]); S(cx + 2, my + 1, sk[0]); break; case 3: S(cx - 1, my, mc); S(cx, my, mc); S(cx + 1, my, mc); S(cx, my + 1, mc); break; case 4: S(cx - 1, my, dk); S(cx, my, dk); S(cx + 1, my, W); break; case 5: for (let x = -2; x <= 2; x++) S(cx + x, my, W); S(cx - 3, my - 1, dk); S(cx + 3, my - 1, dk); break; case 6: S(cx, my, dk); break; case 7: S(cx - 1, my, dk); S(cx, my, dk); S(cx + 1, my, dk); S(cx + 2, my - 1, dk); }
  }
}
/** Black eyes, split lips, swollen jaws, gaps where teeth were, and other people's blood. */
function beatenFace(a, cx, y0, side, buf, near) {
  const sk = ramp(a.skin), C = c => col(c), V = a.curse, p1 = C(V ? '#3a2a5a' : '#7a3a6a'), p2 = C(V ? '#241838' : '#4a2048'), p3 = C(V ? '#5a7a4a' : '#b08a4a'), rd = C(V ? '#6a3a9a' : '#b02a3a'), rl = C(V ? '#9a5ad0' : '#d84a5a'), ink = C('#1b1018'), S = (x, y, c) => { if (buf.get(cx + x, y0 + y)) buf.set(cx + x, y0 + y, c); }, z = [...(a.bz || '000000')].map(Number), [el, er, lp, ck, ns, th] = z;
  const eye = (x, n, far) => { if (!n) return; const w = far ? [0, 1] : [0, 1, 2]; for (const i of w) { S(x + i, 8, p1); S(x + i, 4, n > 1 ? p1 : sk[1]); } S(x - 1, 6, p1); S(x - 1, 7, p1); S(x + w.length, 6, p1); S(x + w.length, 7, p2); if (n === 1) { S(x + 1, 8, p2); return; } for (const i of w) { S(x + i, 5, p1); S(x + i, 6, p2); S(x + i, 7, i & 1 ? ink : p2); S(x + i, 9, n > 2 ? rd : p3); } if (n > 2) { S(x + 1, 6, rd); S(x + 1, 7, ink); S(x + 1, 8, rl); S(x + 1, 9, rd); S(x + 1, 10, rd); } };
  if (side) eye(2, near === 'L' ? el : er, 1); else { eye(-4, er); eye(2, el); } const f = side ? 3 : 0;
  if (ck && !(side && near !== 'L')) { for (const [x, y] of side ? [[1, 8], [2, 8], [1, 9], [0, 9]] : [[3, 8], [4, 8], [4, 9], [3, 9]]) S(x, y, y === 9 ? p3 : p1); if (ck > 1 && !side) { S(4, 7, p1); S(3, 10, p3); S(5, 8, sk[2]); S(5, 9, p1); S(5, 7, sk[2]); } } if (ns) { S(f, 7, rd); S(f, 8, ns > 1 ? p2 : rd); if (ns > 1) { S(f - 1, 7, p1); S(f + 1, 7, p1); S(f, 6, p1); } } if (lp) { S(f, 9, rd); S(f - 1, 9, rl); if (lp > 1) { S(f + 1, 9, rd); S(f, 10, rd); S(f - 1, 10, rl); } } if (th) { S(f, 9, ink); if (th > 1) S(f + 1, 9, ink); S(f - 1, 9, C('#f4f0e6')); }
  if (a.fs) { const c = a.fsv ? ['#4a1f6a', '#8a4ac0'] : ['#7a1220', '#c0203a'], L = [[-3, 3], [1, 2], [4, 6], [-1, 8], [-4, 8], [2, 4], [0, 1], [-2, 6], [3, 9], [-5, 5], [1, 10], [-3, 9], [2, 7], [4, 3]]; for (const [x, y] of L.slice(0, a.fs * 4 + 2)) { S(x + (side ? 1 : 0), y, C(c[(x + y) & 1])); if ((x * 3 + y) % 4 === 0) S(x + (side ? 1 : 0), y + 1, C(c[0])); } }
}
/** fb 1: nosebleed. 2: split brow and lip. 3: a mask of it. */
function bloodyFace(a, cx, y0, side, buf) { const c = a.curse ? ['#4a1f6a', '#8a4ac0'] : ['#8a0f20', '#d02a3a'], d = col(c[0]), l = col(c[1]), f = side ? 3 : 0, S = (x, y, k) => { if (buf.get(cx + x + f, y0 + y)) buf.set(cx + x + f, y0 + y, k); }; for (const [x, y] of [[0, 8], [0, 9], [1, 9], [0, 10]]) S(x, y, y === 9 ? l : d); if (a.fb > 1) for (const [x, y] of [[-3, 3], [-3, 4], [-4, 5], [-4, 6], [-4, 7], [-3, 8], [-3, 9], [2, 9], [2, 10], [-2, 3]]) S(x, y, (x + y) & 1 ? d : l); if (a.fb > 2) for (const [x, y] of [[3, 2], [3, 3], [4, 4], [4, 5], [3, 6], [4, 7], [3, 8], [3, 9], [1, 3], [1, 4], [0, 5], [0, 6], [-1, 7], [1, 7], [-2, 10], [1, 10], [-1, 10], [-5, 8], [2, 2], [-1, 9]]) S(x, y, (x * 3 + y) % 3 ? d : l); }
const bandCache = {}; function armBands(i) { return bandCache[i] ||= MARKSETS[i].a.split(' ').filter(Boolean).map(s => s.split('-').map(v => +('0.' + v))); }
const blend = (a, b, t) => { let v = 0xff000000; for (const s of [0, 8, 16]) v |= Math.round((a >> s & 255) * (1 - t) + (b >> s & 255) * t) << s; return v >>> 0; };
const y_ = s => parseInt(s[1], 16);
function vesselFace(a, cx, y0, side, buf) {
  const M = MARKSETS[a.vm], ink = ramp(a.vmC)[2], soft = blend(ramp(a.skin)[2], ink, .5); const all = (a.vs ?? 5) > 3; for (const s of M.f.split(' ')) { /* the second pair of eyes is there from the start, shut */ if (!s || !all && !(M.e && y_(s) === 8 && +s[0] > 1)) continue; const x = +s[0], y = y_(s), c = x < 2 && y > 4 && y < 9 ? soft /* across the nose: as dark as the eyes, it would become part of them */ : ink; if (side) buf.set(cx + Math.round(4 - x * .75), y0 + y, c); else { buf.set(cx + x, y0 + y, c); if (x) buf.set(cx - x, y0 + y, c); } }
  if (M.e && a.vfull) for (const x of side ? [2] : [-3, 3]) { buf.set(cx + x, y0 + 8, col('#f4f4fb')); buf.set(cx + x + (x > 0 ? -1 : 1), y0 + 8, ramp(a.eyeC)[2]); }
}
/** On the body, front or back, and only ever on skin. */
function bodyMarks(M, c0, side, up, rows, a, buf, sk) { const c = ramp(a.vmC)[2], on = ramp(a.pat === 8 ? a.patC : sk), k = rows / 8, S = (x, y) => { const X = Math.round(c0[0] + x), Y = Math.round(c0[1] + y * k); if (on.includes(buf.get(X, Y))) buf.set(X, Y, c); }; for (const s of (up ? M.k : M.t).split(' ')) { if (!s) continue; const x = +s[0], y = +s[1]; if (side) S(2.6 - x * .85, y); else { S(x, y); if (x) S(-x, y); } } }
function mark(m, a, cx, y0, side, S, near) {
  if (side && (near === 'L' ? [3, 9] : [1, 5, 8]).includes(m)) return; /* on the cheek we cannot see */
  const c = ramp(a.markC), sc = ramp(shadeName(a.skin)), f = side ? 2 : 0;
  const L = { 1: () => { for (let j = 3; j < 10; j++) S(cx + (side ? 3 : 3), y0 + j, sc[1]); }, 2: () => { for (let i = -2; i <= 2; i++) { S(cx + i + f, y0 + 6 + i, sc[1]); S(cx - i + f, y0 + 6 + i, sc[1]); } }, 3: () => { for (let i = 0; i < 3; i++) S(cx - 4 + i + f * 2, y0 + 8 + (i >> 1), sc[1]); }, 4: () => { for (let i = -2; i <= 2; i++) S(cx + i + f, y0 + 7, sc[1]); }, 5: () => { S(cx + 2, y0 + 8, sc[1]); S(cx + 2, y0 + 9, sc[1]); S(cx + 2, y0 + 10, sc[1]); }, 6: () => { for (let j = 1; j < 11; j++) { S(cx - 2 + f + (j >> 2), y0 + j, c[1]); if (j & 1) S(cx - 1 + f + (j >> 2), y0 + j, c[1]); } }, 7: () => { for (const x of [-4, -2, 2, 4]) S(cx + x, y0 + 8, ramp(a.skin)[1]); }, 8: () => S(cx + 3, y0 + 9, c[0]), 9: () => { for (const [x, y] of [[-4, 6], [-3, 6], [-4, 7], [-5, 6], [-4, 5]]) S(cx + x + f * 3, y0 + y, ramp(a.skin)[1]); }, 10: () => { for (const s of side ? [1] : [-1, 1]) { S(cx + s * 4, y0 + 8, c[2]); S(cx + s * 3, y0 + 9, c[2]); S(cx + s * 4, y0 + 9, c[1]); } }, 11: () => { for (const s of side ? [1] : [-1, 1]) for (let i = 2; i < 5; i++) S(cx + s * i, y0 + 8, c[1]); }, 12: () => { S(cx + f, y0 + 2, c[2]); S(cx + f, y0 + 3, c[2]); S(cx - 1 + f, y0 + 3, c[2]); S(cx + 1 + f, y0 + 3, c[2]); }, 13: () => { for (let i = -3; i <= 3; i += 2) S(cx + i + f, y0 + 10, c[1]); }, 14: () => { for (let i = -5; i <= 4; i++) { S(cx + i, y0 + 7, c[2]); if (i & 1) S(cx + i, y0 + 8, c[1]); } }, 15: () => { S(cx + f, y0 + 3, c[3]); S(cx - 1 + f, y0 + 3, c[0]); S(cx + 1 + f, y0 + 3, c[0]); S(cx + f, y0 + 2, c[0]); }, 16: () => { for (let j = 8; j < 11; j++) S(cx + (side ? 3 : -3), y0 + j, c[3]); }, 17: () => { for (const [x, y] of [[2, 2], [3, 3], [3, 4], [4, 5], [3, 8], [2, 9]]) S(cx + x, y0 + y, c[0]); }, 18: () => { for (let j = 2; j < 9; j++) for (let i = 2; i < 5; i++) if (rnd2(i, j, 4) > .35) S(cx + i, y0 + j, sc[2]); } };
  L[m]?.();
}
function drawCurseHead(a, k, cx, cy, y0, side, up, frame) { const ph = frame;
  const L = LY, s = a.skin, f = side ? 1 : 0;
  if (k === 1) { const b = '#d8cbb0'; for (let i = 0; i < 11; i++) L.row(cx - (i < 7 ? 5 : 3), cx + (i < 7 ? 5 : 3), y0 + i, b); if (!up) { for (const x of side ? [3] : [-2.5, 2.5]) for (let j = 4; j < 7; j++) for (let i = -1; i <= 1; i++) L.put(cx + x + i, y0 + j, j === 5 && i === 0 ? a.eyeC : '#17161d', j === 5 && i === 0 ? 3 : 1); for (let x = -2; x <= 2; x++) L.put(cx + x + f, y0 + 9, x & 1 ? '#17161d' : b, 1); } }
  else if (k === 2) for (let i = -4; i < 10; i++) { const w = Math.sqrt(Math.max(0, 1 - ((i - 2) / 8) ** 2)) * 7.5; L.row(cx - w, cx + w, y0 + i, s); }
  else if (k === 3) { for (let i = -1; i < 11; i++) L.row(cx - 6, cx + 6, y0 + i, s); if (!up) for (let i = 3; i < 10; i++) for (let x = -4 + f; x <= 4 + f * 2; x++) L.put(cx + x, y0 + i, (i === 3 || i === 9) && x & 1 ? '#f1f1ee' : i === 6 && Math.abs(x) < 3 ? '#b03a34' : '#5c1f2c', 2); }
  else if (k === 4) { for (let i = -3; i < 11; i++) { const w = i < 3 ? 3 + (i + 3) * .5 : 6 - Math.max(0, i - 7) * .8; L.row(cx - w, cx + w, y0 + i, i < -1 ? '#3e3438' : s); } const g = frame & 1; for (let i = 0; i < 3; i++) L.put(cx - 1 + i, y0 - 4 - (i === 1 ? 1 + g : 0), i & 1 ? '#e8d44a' : '#e8763a', 3); }
  else if (k === 7) { for (let i = 0; i < 10; i++) L.row(cx - 5, cx + 4, y0 + i, s); if (side) for (let i = 5; i < 10; i++) L.row(cx + 4, cx + 11 - (i - 5) * .6, y0 + i, i === 8 ? '#f1f1ee' : s); else if (!up) for (let i = 5; i < 14; i++) L.row(cx - 3 + (i > 10 ? 1 : 0), cx + 3 - (i > 10 ? 1 : 0), y0 + i, i === 11 ? '#f1f1ee' : s); if (!up) for (const x of side ? [2] : [-3, 3]) L.put(cx + x, y0 + 4, a.eyeC, 4); }
  else if (k === 8) { for (let i = -3; i < 9; i++) { const w = Math.sqrt(Math.max(0, 1 - ((i - 2) / 7) ** 2)) * 6.5; L.row(cx - w, cx + w, y0 + i, s); } if (!up) { for (const x of side ? [2] : [-3, 3]) { L.put(cx + x, y0 + 4, a.eyeC, 4); L.put(cx + x, y0 + 5, a.eyeC, 3); } } for (let t = -2; t <= 2; t++) for (let j = 0; j < 7; j++) L.put(cx + t * 2.2 + Math.sin(j * .8 + ph + t) * .8, y0 + 8 + j, j % 3 === 2 ? a.patC : s); }
}
function curseExtras(a, cx, cy, y0, side, up, buf, frame, near) {
  const L = LY, bone = '#d8cbb0', H = (x0, y, X1, Y1, w, c) => { const g = 1 + (a.ev || 0) * .13, x1 = x0 + (X1 - x0) * g, y1 = y + (Y1 - y) * g; w *= 1 + (a.ev || 0) * .07; const dx = x1 - x0, dy = y1 - y, m = Math.hypot(dx, dy) || 1; L.tri([x0 - dy / m * w, y + dx / m * w], [x0 + dy / m * w, y - dx / m * w], [x1, y1], (X, Y) => L.put(X, Y, c)); };
  const S = side ? [1] : [-1, 1];
  switch (a.hn) { case 1: for (const s of S) H(cx + s * 3, y0 + 1, cx + s * 4, y0 - 4, 1.1, bone); break; case 2: for (const s of S) { H(cx + s * 3, y0 + 1, cx + s * 6, y0 - 4, 1.5, bone); H(cx + s * 5, y0 - 3, cx + s * 5, y0 - 9, 1, bone); } break; case 3: H(cx + (side ? 3 : 0), y0 + 1, cx + (side ? 6 : 0), y0 - 8, 1.6, bone); break; case 4: for (const s of side ? [-1] : S) for (let i = 0; i < 9; i++) { const t = i / 8 * 4.4, r = 4 - i * .3; L.brush(cx + s * (5 + Math.sin(t) * r * .8), y0 + 2 - Math.cos(t) * r + 1, i > 6 ? 1 : 2, i % 3 ? bone : '#a68662'); } break; case 5: case 8: for (const s of S) { const c = a.hn === 8 ? '#6b4a35' : bone; H(cx + s * 3, y0 + 1, cx + s * 7, y0 - 9, 1.2, c); H(cx + s * 5, y0 - 4, cx + s * 10, y0 - 7, .9, c); H(cx + s * 4, y0 - 2, cx + s * 2, y0 - 8, .8, c); if (a.hn === 8) { L.brush(cx + s * 9, y0 - 8, 2, '#7da84a'); L.brush(cx + s * 2, y0 - 9, 2, '#e79ab4'); } } break; case 6: for (let i = -2; i <= 2; i++) H(cx + i * 2.4, y0 + 1, cx + i * 3.6, y0 - 7 + Math.abs(i) * 1.5, 1.1, a.patC); break; case 7: H(cx - 3, y0 + 1, cx - 6, y0 - 7, 1.4, bone); H(cx + 3, y0 + 1, cx + 4, y0 - 2, 1.4, bone); break; case 9: for (let i = 0; i < 8; i++) L.row(cx - 1, cx + 1, y0 - 6 + i, a.patC); break; }
  L.flush(buf);
  if (a.cm && !up && !(a.cm === 1 && side && near !== 'L')) { const c = ['', '#d8cbb0', '#f1f1ee', '#f8e9cf', '#686d7c', '#d6d9e6', '#e8e2c8'][a.cm], hx = side ? 1 : -5; for (let i = a.cm === 4 ? 6 : 1; i < (a.cm === 6 ? 13 : 11); i++) { const w = i > 8 ? 3 : 5, x0 = side ? 0 : a.cm === 1 ? 0 : a.cm === 6 ? -2 : -w, x1 = side ? 5 : a.cm === 6 ? 2 : w; L.row(cx + x0, cx + x1, y0 + i, c); } L.flush(buf); const k = col('#1b1620'), g = ramp(a.eyeC)[3]; if (a.cm !== 4 && a.cm !== 6) for (const x of side ? [3] : a.cm === 1 ? [3] : [-3, 3]) { buf.set(cx + x, y0 + 6, a.cm === 3 ? k : g); buf.set(cx + x - 1, y0 + 6, k); buf.set(cx + x + 1, y0 + 6, k); } if (a.cm === 3) for (let x = -2; x <= 2; x++) buf.set(cx + x, y0 + 9, col('#b03a34')); if (a.cm === 5) for (const [x, y] of [[0, 2], [1, 3], [1, 4], [0, 5], [-1, 8]]) buf.set(cx + x, y0 + y, k); if (a.cm === 4) for (let x = -3; x <= 3; x += 2) buf.set(cx + x, y0 + 8, k); if (a.cm === 6) for (let j = 3; j < 11; j += 2) { buf.set(cx, y0 + j, col('#b03a34')); buf.set(cx + (j % 4 ? 1 : -1), y0 + j + 1, col('#b03a34')); } }
}
function headgear(a, cx, y0, side, up, buf, opt = {}) {
  if (!a.hat) return; let top = y0 - 2; if ([8, 9, 11, 13, 14, 15].includes(a.hat)) { for (let y = y0 - 12; y < y0; y++) { let n = 0; for (let x = -4; x <= 4; x++) if (buf.get(cx + x, y)) n++; if (n >= 6) { top = y; break; } } top = Math.min(y0 - 1, top); } const L = LY, c = a.hatC, f = side ? 1 : 0, R = (w, y, m = c) => L.row(cx - w, cx + w, y0 + y, m);
  switch (a.hat) {
    case 1: R(5.6, 3); R(5.6, 4); if (!up) L.row(cx - 1, cx + 1, y0 + 3, shadeName(c)); if ((up || side) && !opt.cloth) { const x = side ? cx - 6 : cx; for (let i = 0; i < 5; i++) L.put(x - (side ? i * .7 : -1), y0 + 4 + i, c); } break;
    case 2: for (let i = -4; i < 3; i++) R(i < -2 ? 3 + i + 4 : 6, i); R(6.4, 3, shadeName(c)); R(6.4, 2, shadeName(c)); break;
    case 3: for (let i = -3; i < 3; i++) R(i < -1 ? 4 + i + 3 : 6, i); if (side) L.row(cx + 3, cx + 9, y0 + 3, shadeName(c)); else if (!up) { R(5, 3, shadeName(c)); R(4.5, 4, shadeName(c)); } break;
    case 4: for (let i = -4; i < 1; i++) R(3 + (i + 4) * .5, i, '#d9b96a'); R(5, 0, c); R(10, 1, '#d9b96a'); R(11, 2, '#d9b96a'); R(9.5, 3, '#c7a040'); break;
    case 5: for (let i = -11; i < 1; i++) L.row(cx - (i + 11) * .45 - (i < -7 ? 1.5 : 0) + (side ? -(i < -6 ? 2 : 0) : 0), cx + (i + 11) * .45 - (i < -7 ? 1.5 : 0) * 0, y0 + i, c); R(5, 0, '#c7a040'); R(9.5, 1); R(10.5, 2); break;
    case 6: { const h = a.jk ? a.jkC : c; for (let i = -2; i < 10; i++) { const w = i < 0 ? 4 + i + 2 : 6.6; if (up) R(w, i, h); else if (side) L.row(cx - w, cx + (i < 2 ? w - 1 : 0), y0 + i, h); else if (i < 1) R(w, i, h); else { L.row(cx - w, cx - w + 1, y0 + i, h); L.row(cx + w - 1, cx + w, y0 + i, h); } } break; }
    case 7: if (side && opt.near !== 'L') { for (let i = -5; i <= 4; i++) L.put(cx + i, y0 + 1, '#b03a34'); break; } if (up) { for (let i = -1; i < 7; i++) L.row(cx - 7 + (i > 4 ? 1 : 0), cx - 4, y0 + i, '#d6d9e6'); for (let i = -4; i <= 5; i++) L.put(cx + i, y0 + 1, '#b03a34'); break; } for (let i = -1; i < 7; i++) L.row(cx + (side ? -5 : 3), cx + (side ? 0 : 7) - (i > 4 ? 1 : 0), y0 + i, '#f1f1ee'); L.put(cx + (side ? -4 : 4), y0 + 2, '#b03a34'); L.put(cx + (side ? -1 : 6), y0 + 2, '#b03a34'); L.put(cx + (side ? -3 : 5), y0 + 5, '#17161d'); break;
    case 8: { const y = top + 1, w = 6; R(w, y - y0, '#3a2c28'); R(w, y - y0 + 1, '#241a18'); if (!up) for (const x of side ? [3] : [-3, 3]) { for (let j = -1; j <= 2; j++) L.row(cx + x - (j < 0 || j > 1 ? 1 : 2) + (side ? 1 : 0), cx + x + (j < 0 || j > 1 ? 0 : 1) + (side ? 1 : 0), y + j - 1, c, j < 1 ? 3 : 1); L.put(cx + x - (side ? 0 : 1), y - 1, '#e6f6ff', 3); } break; }
    case 9: { if (side) { for (let j = top - 1; j < y0 + 3; j++) { L.put(cx - 1, j, c, 3); L.put(cx, j, c, 1); } L.brush(cx - .5, y0 + 5, 5, shadeName(c)); L.brush(cx - .5, y0 + 5, 3, c, 3); L.put(cx - .5, y0 + 5, '#c9d2e4', 3); break; } const w = 6.4; for (let i = -w; i <= w; i += .5) L.put(cx + i, top - 1 + (Math.abs(i) / w) ** 3 * 4, c); for (const x of [-6.6, 6.6]) { for (let j = top - y0 + 2; j < 4; j++) L.put(cx + x, y0 + j, c); const q = Math.round(cx + x); for (let j = 3; j < 8; j++) L.row(q - (x < 0 ? 1 : 0), q + (x < 0 ? 0 : 1), y0 + j, j === 3 || j === 7 ? shadeName(c) : c, j < 5 ? 3 : 2); } break; }
    case 10: { if (side && opt.near !== 'L') break; const x = cx + (side ? 0 : up ? -5 : 5), y = y0 + 1; for (const [i, j] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [2, 0], [0, 2]]) L.put(x + i, y + j, i + j > 1 ? shadeName(c) : c, 3); L.put(x, y, '#e8d44a', 3); L.put(x - 2, y + 2, '#5c7a3a'); L.put(x - 3, y + 2, '#5c7a3a'); break; }
    case 11: { R(5.6, 1); R(5.6, 2, shadeName(c)); for (const s of side ? [2] : [-3.4, 3.4]) for (let i = 0; i < 6; i++) L.brush(cx + s + (i > 2 ? Math.sign(s) * (i - 2) * .6 : 0), top + 1 - i, i > 3 ? 1 : 2, i > 3 ? '#f1f1ee' : '#d8cbb0'); break; }
    case 12: for (let i = -1; i < 3; i++) R(i < 0 ? 4 : 5.8, i, (x, y) => (x + y * 3) % 5 ? c : '#f1f1ee'); break;
    case 13: for (let i = 0; i < 26; i++) { const t = i / 26 * 6.283; L.put(cx + Math.cos(t) * 5.6, top - 4 + Math.sin(t) * 1.7, '#f0d890', Math.sin(t) > 0 ? 3 : 2); } break;
    case 14: for (const s of side ? [-2.4, 2] : [-4, 4]) for (let i = 0; i < 6; i++) { const w = (5 - i) * .55; L.row(cx + s - w, cx + s + w, top + 2 - i, a.hairC); if (!up && i > 0 && i < 4 && !(side && s > 0)) L.row(cx + s - w * .4, cx + s + w * .4, top + 2 - i, '#e79ab4'); } break;
    case 15: { const y = top - y0 + 1; R(5, y, '#c7a040'); R(5, y - 1, '#e8d44a'); for (const x of side ? [-4, -1, 2, 4] : [-5, -2.5, 0, 2.5, 5]) { L.put(cx + x, y0 + y - 2, '#e8d44a', 3); if (x % 2 === 0) L.put(cx + x, y0 + y - 3, '#f0d890', 3); } L.put(cx + (side ? 2 : 0), y0 + y - 1, c, 3); break; }
  } L.flush(buf);
}
/** How far the head and its hair reach on one row, straight out from the middle, up to `m` either way. */
const spanOf = (buf, cx, y, m = 7) => { let l = 0, r = 0; while (l > -m && buf.get(cx + l - 1, y)) l--; while (r < m && buf.get(cx + r + 1, y)) r++; return [l, r]; };
const isHair = (a, v) => !!v && (ramp(a.hairC + '~').includes(v) || ramp(a.hairC2 + '~').includes(v));
const WRAPS = { 4: [4, 7], 9: [4, 7], 11: [2, 10] };
const wrapTone = (a, x, j) => a.fw === 4 ? ramp(a.fwC)[j === 4 ? 3 : j === 7 ? 1 : 2] : a.fw === 9 ? ramp('#ece4d2')[(j + ((x + 40) >> 2)) % 3 === 0 ? 1 : 2] : ramp(a.fwC)[(j + ((x + 40) >> 1)) % 3 === 0 ? 1 : 2];
/** Seen from behind. A band goes all the way round, as high as it is in front, over any hair. A strap or a collar disappears under long hair. Ear loops and glasses do not show at all. */
function tiedBehind(a, cx, y0, buf, long) {
  const W = WRAPS[a.fw], c = ramp(a.fwC); if (W) { for (let j = W[0]; j <= W[1]; j++) { const [l, r] = spanOf(buf, cx, y0 + j); for (let x = l; x <= r; x++) buf.set(cx + x, y0 + j, x === l || x === r ? ramp(a.fw === 9 ? '#ece4d2' : a.fwC)[1] : wrapTone(a, x, j)); } if (a.fw === 9) for (const [x, j] of [[1, 8], [1, 9], [2, 10], [2, 11]]) buf.set(cx + x, y0 + j, ramp('#ece4d2')[j & 1 ? 1 : 2]); return; }
  if (long) return; if (a.fw === 5 || a.fw === 8) { const j = a.fw === 5 ? 5 : 8, [l, r] = spanOf(buf, cx, y0 + j); for (let x = l; x <= r; x++) buf.set(cx + x, y0 + j, c[1]); if (a.fw === 8) { buf.set(cx, y0 + 9, c[2]); buf.set(cx + 1, y0 + 9, c[1]); } }
  if (a.fw === 7) for (let j = 8; j < 12; j++) for (let x = -5; x <= 5; x++) buf.set(cx + x, y0 + j, x === -5 || x === 5 ? c[1] : c[j === 8 ? 3 : 2]);
}
/** From the side: the same band carried to the back of the head, the arm of a pair of glasses, the loop round an ear. */
function roundTheSide(a, cx, y0, buf, long) {
  const W = WRAPS[a.fw], c = ramp(a.fwC); if (W) { for (let j = W[0]; j <= W[1]; j++) { const [l] = spanOf(buf, cx, y0 + j); for (let x = l; x < -4; x++) buf.set(cx + x, y0 + j, x === l ? ramp(a.fw === 9 ? '#ece4d2' : a.fwC)[1] : wrapTone(a, x, j)); } return; }
  const on = (x, j, k) => { const v = buf.get(cx + x, y0 + j); if (v && !(isHair(a, v) && (long || a.fw < 4 || a.fw === 6))) buf.set(cx + x, y0 + j, k); };
  if (a.fw < 4) for (let x = -2; x <= 0; x++) on(x, 6, c[1]); if (a.fw === 6) for (const [x, j] of [[-1, 8], [-2, 7], [-1, 10], [-2, 9]]) on(x, j, ramp('#e8edf2')[1]); if (a.fw === 5 || a.fw === 8) { const j = a.fw === 5 ? 5 : 8, [l] = spanOf(buf, cx, y0 + j); for (let x = l; x <= 0; x++) on(x, j, c[1]); }
}
function facewear(a, cx, y0, side, buf, near) {
  const c = ramp(a.fwC), S = (x, y, k) => { if ((a.fw === 7 || a.fw === 5) && (side ? x < 0 : Math.abs(x) > 3) && overNape(hairOf(a)) && (side || isHair(a, buf.get(cx + x, y0 + y)))) return; buf.set(cx + x, y0 + y, k); }, E = side ? [3] : [-3, 3], g = col('#bfe6ff');
  switch (a.fw) {
    case 1: for (const e of E) { for (let i = -2; i <= 1 + (side ? 0 : 1); i++) { S(e + i - (side ? 0 : 0), 5, c[1]); S(e + i, 8, c[1]); } S(e - 2, 6, c[1]); S(e - 2, 7, c[1]); if (!side) { S(e + 2, 6, c[1]); S(e + 2, 7, c[1]); } } S(0, 6, c[1]); break;
    case 2: for (const e of E) for (const [i, j] of [[-1, 5], [0, 5], [1, 5], [-2, 6], [2, 6], [-2, 7], [2, 7], [-1, 8], [0, 8], [1, 8]]) S(e + i, j, c[2]); if (!side) S(0, 6, c[2]); break;
    case 3: for (let x = side ? 0 : -5; x <= 5 - (side ? 1 : 0); x++) for (let j = 5; j < 8; j++) if (!(Math.abs(x) < 1 && j > 5)) S(x, j, j === 6 && (x === 3 || x === -2) ? c[4] : c[1]); break;
    case 4: for (let x = -5; x <= 5; x++) for (let j = 4; j < 8; j++) S(side ? x : x, j, c[j === 4 ? 3 : j === 7 ? 1 : 2]); break;
    case 5: { const x = 3; if (!side || near === 'L') for (let i = -1; i <= 1; i++) for (let j = 5; j < 8; j++) S(x + i, j, c[2]); for (let i = side ? 0 : -5; i <= 4; i++) S(i, i < -2 || side && i < 1 ? 5 : 4, c[1]); break; }
    case 6: for (let j = 8; j < 11; j++) for (let x = side ? -1 : -4; x <= 4; x++) if (Math.abs(x) < 5 - (j - 8)) S(x, j, ramp('#e8edf2')[j === 8 ? 3 : 2]); break;
    case 7: for (let j = 7; j < 12; j++) for (let x = side ? -5 : -5; x <= 5; x++) S(x, j, c[j === 7 ? 3 : 2]); S(0, 9, c[1]); break;
    case 8: for (let j = 7; j < 11; j++) for (let x = side ? 0 : -4; x <= 4; x++) if (Math.abs(x) < 6 - (j - 7)) S(x, j, j === 9 ? (x & 1 ? col('#f1f1ee') : c[0]) : c[2]); break;
    case 9: for (let j = 4; j < 8; j++) for (let x = -5; x <= 5; x++) S(x, j, ramp('#ece4d2')[(j + (x >> 2)) % 3 === 0 ? 1 : 2]); break;
    case 10: if (!side || near === 'L') for (const [i, j] of [[-1, 5], [0, 5], [1, 5], [-2, 6], [2, 6], [-2, 7], [2, 7], [-1, 8], [0, 8], [1, 8], [2, 9], [2, 10]]) S(3 + i, j, col('#e8d44a')); break;
    case 11: for (let j = 2; j < 11; j++) for (let x = -5; x <= 5; x++) if (!(j > 4 && j < 8 && (side ? x > 1 : Math.abs(x) > 1 && Math.abs(x) < 5))) S(x, j, c[(j + (x >> 1)) % 3 === 0 ? 1 : 2]); break;
  }
}
function drawBack(a, pr, ch, pel, T, sw, ph, p, side, up, buf) {
  const L = LY, c = a.bkC, k = a.bk; const back = pr(add(ch, [-2.5, 0, 0]));
  if (k === 1 || k === 2 || k === 8) { const n = k === 2 ? 8 : T + 7, drag = p.lean > 1.5 ? .7 : .12; for (let v = 0; v < n; v++) { const t = v / n, w = (side ? 2 : sw) + t * (k === 2 ? 1.5 : 2.5), x = back[0] - (side ? v * drag + 1 : 0) + Math.sin(v * .5 + ph) * t; for (let i = -Math.round(w); i <= Math.round(w); i++) { if (k === 8 && v > n - 5 && rnd2(i, v, 5) > .5) continue; L.put(x + i, back[1] + v, i % 3 === 0 && v > 3 ? shadeName(c) : c); } } }
  else if (k === 3) { // backpack: a real volume from the side, straps from the front
    const x = back[0] - (side ? 3.4 : 0), w = side ? 2.6 : 4; for (let v = 0; v < 10; v++) L.row(x - w + (v === 0 || v === 9 ? 1 : 0), x + w - (v === 0 || v === 9 ? 1 : 0), back[1] + v, v === 4 ? shadeName(c) : c); L.row(x - w + 1, x + w - 1, back[1] + 6, shadeName(c)); if (!side) L.row(x - 1, x + 1, back[1] - 1, shadeName(c)); }
  else if (k === 4 || k === 5) { // slung across the back; the end shows over the shoulder from the front
    for (let i = -10; i <= 10; i++) L.brush(back[0] + (side ? -2.6 - i * .32 : i * .75), back[1] + 4 + i * (side ? .85 : -.78), k === 5 ? 4 : 3, k === 4 ? (i % 3 ? '#d8cbb0' : '#f1f1ee') : Math.abs(i) > 7 ? '#6b4a35' : i === 0 ? shadeName(c) : c); }
  else if (k === 6) { const beat = Math.sin(ph * .75) * 2; for (const s of side ? [-1] : [-1, 1]) for (let i = 0; i < 11; i++) { const x0 = back[0] + s * (side ? 1 + i * .8 : 3 + i * .9), wd = 4.4 - i * .22, y = back[1] - 5 + i * 1.05 - beat * (1 - i / 14); L.row(Math.min(x0, x0 + s * wd), Math.max(x0, x0 + s * wd), y, i % 3 === 2 ? shadeName(c) : i % 3 ? '#f4f0e6' : c); } }
  else if (k === 7) { const x = back[0] + (side ? -2.6 : 3.4); for (let v = 0; v < 11; v++) L.brush(x - v * (side ? -.12 : .55), back[1] + v - 2, 3, v === 2 || v === 8 ? shadeName(c) : c); for (let i = 0; i < 3; i++) { L.put(x + i - .5, back[1] - 4 - (i & 1), '#f1f1ee'); L.put(x + i - .5, back[1] - 3, '#6b4a35'); } }
  L.flush(buf);
}
/** Weapons are defined by silhouette in content; this maps shape -> drawing. */
function drawWeapon(w, h, t, h2, buf) {
  const L = LY, dx = t[0] - h[0], dy = t[1] - h[1], m = Math.hypot(dx, dy) || 1, ux = dx / m, uy = dy / m, len = w.len || 14, c = w.c || '#c9d2e4', g = w.g || '#3a2c28', fore = Math.max(.35, Math.min(1, m)), P = i => [h[0] + ux * i * fore, h[1] + uy * i * fore];
  // blood gathers at the business end and works back toward the grip
  const BL = w.bl | 0, wet = (i, cc) => { if (!BL || i < 2) return cc; const t = i / (len + 3); if (t < [1, .68, .42, .16][BL] || rnd2(i * 2 | 0, 5, 77) > .5 + BL * .14) return cc; const k = rnd2(i * 2 | 0, 9, 31) < .4; return w.bv ? k ? '#4a1f6a' : '#8a4ac0' : k ? '#7a1220' : '#c0203a'; };
  const line = (a, b, wd, cc, tn = -1) => { for (let i = a; i <= b; i += .6) { const q = P(i); L.brush(q[0], q[1], wd, wet(i, typeof cc === 'function' ? cc(i) : cc), tn); } };
  switch (w.shape) {
    case 'katana': line(-3, 1, 1, g, 2); line(1.5, 2, 2, '#c7a040', 2); line(2, len, 1, c, 3); { for (let i = 2; i < len; i += .6) { const q = P(i); L.put(q[0] - uy * .9, q[1] + ux * .9, wet(i, c), 1); } } break;
    case 'greatsword': line(-3, 1, 2, g); line(1, len + 4, 4, c); break;
    case 'cleaver': line(-2, 1, 2, g); line(1, len - 2, 4, i => i % 4 < 1 ? '#e8e2d4' : c); break;
    case 'dagger': line(-1, 1, 1, g, 2); line(1.5, 8, 1, c, 3); break;
    case 'staff': line(-9, len, 2, i => Math.abs(i) % 7 < 1 ? '#c7a040' : c); break;
    case 'spear': line(-9, len, 1, g, 2); line(len, len + 5, 2, c); break;
    case 'nunchaku': for (const s of [0, 1, 2]) line(s * 6, s * 6 + 4.5, 2, c); break;
    case 'hammer': line(-1, 7, 1, g, 2); { const q = P(8); for (let i = -2; i <= 2; i += .7) L.brush(q[0] - uy * i, q[1] + ux * i, 2, wet(len + 1 + i, c)); } break;
    case 'axe': line(-4, len, 1, g, 2); { for (let i = len - 5; i < len; i += .6) { const q = P(i), r = 4 - Math.abs(i - len + 2.5); for (let k = 0; k < r; k += .7) L.put(q[0] - uy * k, q[1] + ux * k, wet(i + k, c)); } } break;
    case 'bow': for (let i = -9; i <= 9; i++) { const b = 4 - (i * i) / 20; L.put(h[0] + ux * b - uy * i, h[1] + uy * b + ux * i, wet(len * .4 + Math.abs(i), c)); L.put(h[0] - uy * i - ux * .5, h[1] + ux * i, '#e8e2d4', 3); } break;
    case 'brick': for (let j = 0; j < 3; j++) for (let i = -3; i <= 3; i++) for (let k = 0; k < 2; k++) L.put(h[0] + i, h[1] - 1 - j * 2.4 - k, j & 1 ? '#8f4632' : c, i === (j & 1 ? 0 : -1) ? 0 : k ? 3 : 2); break;
    case 'magnum': line(-1, 2, 2, c, 2); line(2, 9, 2, c, 3); for (let i = 3; i < 9; i += 1.5) { const q = P(i); L.put(q[0], q[1], '#2a2c36', 1); } { const q = P(2.4); L.brush(q[0], q[1], 4, c); L.put(q[0], q[1], '#2a2c36', 0); } for (let i = 0; i < 4; i++) L.put(h[0] - ux * (.6 + i * .5), h[1] + 1 + i, g, 2); break;
    case 'pistol': case 'revolver': { const r = w.shape === 'revolver'; line(-1, 2, 2, c); line(2, r ? 7 : 6, r ? 1 : 2, c, 3); if (r) { const q = P(2.4); L.brush(q[0], q[1], 3, c); } for (let i = 0; i < 3; i++) L.put(h[0] - ux * .6 - uy * i * (ux < 0 ? 1 : -1) * -1, h[1] + Math.abs(ux) * i + (Math.abs(ux) < .3 ? 0 : 0) + 1, g); break; }
    case 'smg': line(-3, 6, 3, c); line(6, 9, 1, c, 3); { const q = P(3); for (let i = 1; i < 6; i++) L.put(q[0], q[1] + i, g); } break; case 'shotgun': line(-5, 0, 2, g); line(0, 11, 2, c, 3); line(3, 8, 3, g); break; case 'rifle': line(-6, 1, 2, g); line(1, 15, 1, c, 3); line(1, 8, 2, g); { const q = P(3); for (let i = -1; i < 4; i++) { const k = P(2 + i); L.put(k[0], k[1] - 2, '#1c1e26', 1); } void q; } break;
    case 'prongblade': { const o = (i, k) => { const q = P(i); return [q[0] + uy * k, q[1] - ux * k]; }, dot = (i, k, cc, tn = -1) => { const q = o(i, k); L.put(q[0], q[1], wet(i, cc), tn); }; for (const [i, k] of [[-5, 0], [-6, 1], [-6, -1], [-7, 0]]) dot(i, k, '#8a8f9e', 3); line(-4, 1, 2, g, 2); for (let i = -3; i < 1; i += 2) dot(i, .6, '#4a4654', 3); for (let k = -1; k <= 3; k += .6) dot(2, k, '#6a6f80', 2); for (let i = 0; i < 10; i++) { const a = i / 10 * 6.283; dot(1.6 + Math.cos(a) * 1.7, -2.4 + Math.sin(a) * 1.7, '#7a8090', 3); } line(2.6, len - 3, 2, c, 3); line(len - 3, len, 1, c, 4); for (let k = 1; k < 4; k += .6) dot(3.2, k, c, 2); for (let i = 3; i < 8.5; i += .6) dot(i, 3.6, i > 7 ? '#f6f8ff' : c, 3); break; }
    case 'threestaff': for (const s of [0, 1, 2]) { const D = i => s === 2 ? (i - 16) * .45 * Math.abs(ux) : 0; for (let i = s * 8 - (s ? 0 : 2); i <= s * 8 + 6; i += .6) { const q = P(i), e = Math.min(i - s * 8 + (s ? 0 : 2), s * 8 + 6 - i), fl = e < .8 || e < 1.7 && Math.round(i * 2) % 3 === 0; L.brush(q[0], q[1] + D(i), 2, wet(i, fl ? g : c), fl ? 1 : 3); } if (s < 2) { const q = P(s * 8 + 7); L.put(q[0], q[1] + D(s * 8 + 7), '#d8dbe4', 4); L.put(q[0] + uy, q[1] - ux, '#8a8f9e', 2); } } break;
    case 'furkatana': line(-7, 1, 1, i => Math.abs(Math.round(i)) % 2 ? g : '#6a5a7a', 2); for (let i = 3; i <= len; i += .5) { const u = i / len, b = u * u * 3.4, q = P(i); L.put(q[0] + uy * b, q[1] - ux * b, wet(i, c), 4); if (i < len - 1) L.put(q[0] + uy * (b - 1), q[1] - ux * (b - 1), wet(i, c), 2); if (i < len - 6) L.put(q[0] + uy * (b - 1.8), q[1] - ux * (b - 1.8), wet(i, c), 1); } for (let i = 0; i < 20; i++) { const a = i / 20 * 6.283, r = 1.6 + rnd2(i, 3, 8) * 2.2, q = P(2); L.put(q[0] + Math.cos(a) * r, q[1] + Math.sin(a) * r, i % 3 ? '#2a221f' : '#5a4a40', i % 3 ? 2 : 3); L.put(q[0] + Math.cos(a) * r * .5, q[1] + Math.sin(a) * r * .5, '#3a302b', 2); } break;
    case 'jetblade': line(-5, 1, 1, i => Math.abs(Math.round(i)) % 2 ? g : '#5a5468', 2); { const q = P(1.8); L.brush(q[0], q[1], 3, '#5a5f70'); } for (let i = 2.6; i <= len; i += .5) for (let k = -2; k <= 1.6; k += .6) { if (i > len - 3.4 && k < -2 + (i - len + 3.4) * 1.1) continue; const q = P(i); L.put(q[0] + uy * k, q[1] - ux * k, wet(i, k < -1 ? '#4a4e5c' : c), k > 1 ? 4 : k < -1 ? 2 : 3); } for (const i of [6, 9.4, 12.8]) for (const [j, k, x] of [[0, -1.8, 0], [.8, -1.8, 0], [0, -2.8, 1], [.8, -2.8, 1]]) { const q = P(i + j); L.put(q[0] + uy * k, q[1] - ux * k, w.hot ? x ? '#ffd060' : '#ff8a30' : x ? '#6a6f80' : '#14121a', w.hot ? 4 : x ? 3 : 0); } break;
    case 'huntknife': line(-4, 1, 1, g, 2); for (let i = 2.6; i <= len; i += .5) for (let k = -1.6; k <= 1.4; k += .6) { if (i > len - 2.6 && k < -1.6 + (i - len + 2.6) * 1.2) continue; const q = P(i), wrap = i < 5; L.put(q[0] + uy * k, q[1] - ux * k, wrap ? Math.round(i * 1.4) % 2 ? '#e8e0cc' : '#c4b89c' : wet(i, c), wrap ? 3 : k > .8 ? 4 : 3); } for (const i of [len - 4.6, len - 2.6]) { const q = P(i); L.put(q[0] - uy * .4, q[1] + ux * .4, '#1a1820', 0); } for (let i = 0; i < 12; i++) { const a = i / 12 * 6.283, r = 1.3 + rnd2(i, 5, 4) * 1.2, q = P(1.6); L.put(q[0] + Math.cos(a) * r, q[1] + Math.sin(a) * r, i % 3 ? '#17141a' : '#3a343e', 2); } break;
    case 'longchain': for (let i = 0; i < len; i++) { const q = P(i), k = Math.sin(i * .7) * 1.1, on = i & 1; L.put(q[0] - uy * k, q[1] + ux * k, wet(i, on ? c : '#5c6170'), on ? 4 : 2); if (on) L.put(q[0] - uy * (k + 1), q[1] + ux * (k + 1), wet(i, '#7a8090'), 2); } { const q = P(len); for (const [i, k] of [[0, 1], [1, 1.6], [2.4, 1.2], [3, 0], [2.4, -1.2], [1, -1.6]]) { const z = P(len + i); L.put(z[0] - uy * k, z[1] + ux * k, '#e4e8f0', 4); } void q; } for (const [r, w0] of [[4, 0], [6, 1]]) for (let i = 0; i < 14; i++) { const a = i / 13 * 3.14; L.put(h[0] + Math.cos(a) * 2.6 + w0, h[1] + 1 + Math.sin(a) * r, i & 1 ? c : '#5c6170', i & 1 ? 3 : 1); } break;
    case 'rope': for (let i = 0; i < len; i += .6) { const q = P(i), k = Math.sin(i * .5) * 1.4; L.brush(q[0] - uy * k, q[1] + ux * k, 2, wet(i, Math.round(i) % 3 ? c : g), Math.round(i) % 3 ? 2 : 3); } for (const k of [-1.6, 0, 1.6]) { const q = P(len + 1.4); L.put(q[0] - uy * k, q[1] + ux * k, g, 2); } for (let i = 0; i < 10; i++) { const a = i / 9 * 3.14; L.put(h[0] + Math.cos(a) * 2.4, h[1] + 1 + Math.sin(a) * 4.4, i % 3 ? c : g, 2); } break;
    case 'wrapblade': line(-4, 1, 1, g, 2); for (let i = 1.4; i <= len; i += .6) for (let k = -1.8; k <= 1.8; k += .6) { const q = P(i), sp = rnd2(Math.round(i / 1.6), Math.round(k / 1.3) + 4, 23) > .7; L.put(q[0] - uy * k, q[1] + ux * k, wet(i, sp ? '#1c1a22' : c), sp ? 1 : k > 1 ? 2 : 3); } break;
    case 'nailhammer': line(-3, 7, 1, g, 2); { const q = P(6); L.put(q[0], q[1], '#8a90a0', 3); } for (let k = -2.6; k <= 2.6; k += .6) for (let i = 7; i < 9.8; i += .6) { const q = P(i); if (k < -1.6 && i > 8.4) continue; L.put(q[0] - uy * k, q[1] + ux * k, wet(len + k, k > 1.8 ? '#e4e8f0' : c), k > 1.8 ? 4 : 2); } { const q = P(8.2); L.put(q[0], q[1], '#ff5a9a', 3); L.put(q[0] + 1, q[1], '#ff5a9a', 3); } break;
    case 'glaive': line(-10, len - 8, 1, i => i < -9.2 || i > -8 && i < -7 || i > -6 && i < -5 ? '#e0b848' : g, 2); for (let i = 0; i < 14; i++) { const a = i / 14 * 6.283, r = 1.2 + rnd2(i, 6, 2) * 1.5, q = P(len - 7.6); L.put(q[0] + Math.cos(a) * r, q[1] + Math.sin(a) * r, i % 3 ? '#4a3c34' : '#7a6654', i % 3 ? 2 : 3); } for (let i = len - 6.6; i <= len; i += .5) { const u = (i - len + 6.6) / 6.6, b = u * u * 2.6, q = P(i); L.put(q[0] + uy * b, q[1] - ux * b, wet(i, '#aab2c4'), 4); if (u < .85) L.put(q[0] + uy * (b - 1), q[1] - ux * (b - 1), wet(i, c), 2); } break;
    case 'jitte': line(-3, 1, 1, g, 2); line(1, len, 2, c, 3); { for (let i = 2; i < 7; i += .6) { const q = P(i), k = i < 3 ? (i - 1) * 2 : 3; L.put(q[0] - uy * k, q[1] + ux * k, c, 2); } } break;
    case 'fist': L.brush(h[0], h[1], 3, wet(len, c)); if (h2) L.brush(h2[0], h2[1], 3, wet(len + 1, c)); break;
    case 'broom': line(-9, len - 4, 1, g, 2); line(len - 4, len + 2, 4, '#d9b96a'); break;
    case 'chain': for (let i = 0; i < len; i++) { const q = P(i); L.put(q[0], q[1] + Math.sin(i) * 1.2, wet(i, i & 1 ? c : '#686d7c'), 3); } { const q = P(len); L.brush(q[0], q[1], 3, wet(len + 2, c)); } break;
  } L.flush(buf);
}
let older = new Map(), sprites = new Map(); let hits = 0;
const keyOf = new WeakMap();
export function appKey(a) { let k = keyOf.get(a); if (!k) { k = JSON.stringify(a); keyOf.set(a, k); } return k; }
/** A weapon by itself, at one of 24 angles. `cut` pixels of the point are left out: they are inside something. */
const loose = new Map(); export function weaponSprite(w, a, cut = 0) { const q = ((Math.round(a / 6.28319 * 24) % 24) + 24) % 24, k = w.id + (w.len | 0) + '|' + q + '|' + cut; let c = loose.get(k); if (c) return c; if (loose.size > 300) loose.clear(); const b = new Buf(FW, FH), t = q / 24 * 6.28319, u = Math.cos(t), v = Math.sin(t), n = w.len || 14, m = /^(spear|staff|axe|glaive)$/.test(w.shape) ? n * .3 : n * .5; const h = [36 - u * m, 36 - v * m]; drawWeapon(w, h, [h[0] + u * 2, h[1] + v * 2], null, b); if (cut) for (let y = 0; y < FH; y++) for (let x = 0; x < FW; x++) if ((x - h[0]) * u + (y - h[1]) * v > n - cut) b.d[y * FW + x] = 0; b.outline(0xff1e141a); c = b.canvas(); c.tip = [36 + u * (n - m - cut), 36 + v * (n - m - cut)]; loose.set(k, c); return c; }
/** Facing left is the right-facing drawing turned over, so whatever sits on one side only has to be told which side we are looking at. */
const other = k => k.replace(/([LR])$/, m => m === 'L' ? 'R' : 'L'), swapLR = q => Array.isArray(q) ? q.map(other) : Object.fromEntries(Object.entries(q).map(([k, v]) => [other(k), v]));
export function mirrored(opt) { const o = { ...opt, near: 'L' }; /* a whole body shows its weapon hand to whoever is looking; one with an arm out of use has to be shown as it is */ if (!opt.weapon || opt.lost?.armL || opt.lost?.armR || opt.limp?.some(k => k[0] === 'a')) { if (opt.lost) o.lost = swapLR(opt.lost); if (opt.limp) o.limp = swapLR(opt.limp); } else if (opt.limp) o.limp = opt.limp.map(k => /leg/.test(k) ? other(k) : k); return o; }
/** Cached canvas for a frame. dir: 0 down 1 up 2 left 3 right. */
/** Does anything on this outfit move with the air? Decides whether wind needs its own frames. */
const swy = new WeakMap(); function swayable(a) { let v = swy.get(a); if (v === undefined) swy.set(a, v = (JACKETS[a.jk]?.len || 0) > 3 || !!PANTS[a.pt]?.skirt || a.nk === 6 || !a.fauna && !headSpec(a)?.whole && flowing(hairOf(a, headSpec(a)?.hair || headSpec(a)?.base || a.hd))); return v; }
/** Milliseconds that may still go into drawing new character frames before this frame is late. The view fills it up. */
export const art = { left: Infinity };
const key = (a, anim, frame, dir, opt) => appKey(a) + anim + frame + (dir) + (opt.limp?.length ? opt.limp.join('') + (opt.wob | 0) : '') + (opt.weapon ? opt.weapon.id + (opt.weapon.len | 0) + (opt.weapon.hot ? 'h' : '') + (opt.weapon.bl | 0) + (opt.weapon.bv | 0) : '') + (opt.lostK || '') + (opt.expr ?? '') + (opt.shut ? 's' : '') + (opt.shout ? 'o' : '') + (opt.drag | 0) + (opt.cloth ? 'c' : '') + (opt.sway && swayable(a) ? 'w' + opt.sway : '') + (opt.from ? '<' + opt.from[0] + opt.from[1] + '/' + (opt.from[2] ?? '') : '');
export function spriteFor(a, anim, frame, dir, opt = {}) {
  const k = key(a, anim, frame, dir, opt);
  let c = sprites.get(k); if (c) return c; c = older.get(k); if (c) { store(k, c); return c; }
  /* the rest of this walk will be wanted in a moment */ if (opt.old !== undefined && ANIMS[anim]?.fps && !opt.from) for (let i = 1; i < ANIMS[anim].f.length; i++) { const f = (frame + i) % ANIMS[anim].f.length, q = key(a, anim, f, dir, opt); if (!sprites.has(q) && !older.has(q)) studio.ask(q, a, anim, f, dir, opt, 0); }
  /* not drawn yet: hold the last picture for the few milliseconds it takes */ if (opt.old && (!opt.now || art.left <= 0) && (studio.ask(k, a, anim, frame, dir, opt, 1) || art.left <= 0)) return opt.old;
  /* nothing to hold, and this frame is already late: they arrive with the next one */ if (opt.wait && art.left <= -6) { studio.ask(k, a, anim, frame, dir, opt, 1); return null; }
  const t0 = performance.now(); c = framed(frameOf(a, anim, frame, dir, opt)); store(k, c); art.left -= performance.now() - t0; return c;
}
/** Have a whole walk drawn for somebody who is about to be seen. */
export function warm(a, anim, dir, opt) { const A = ANIMS[anim]; if (A?.fps) for (let f = 0; f < A.f.length; f++) { const q = key(a, anim, f, dir, opt); if (!sprites.has(q) && !older.has(q)) studio.ask(q, a, anim, f, dir, opt, 0); } }
const store = (k, c) => { if (sprites.size > 1700) { older = sprites; sprites = new Map(); } sprites.set(k, c); };
/** Take in what the other thread has finished, for at most `ms` milliseconds. */
export function collect(ms = 2) { const t0 = performance.now(), L = studio.done; let i = 0; while (i < L.length && (i < 3 || performance.now() - t0 < ms)) { const { k, f } = L[i++]; if (!sprites.has(k)) store(k, framed(f)); } if (i) L.splice(0, i); }
/** One finished frame as plain pixels, turned the right way round, with where everything on it is. Needs no page, so it can be drawn anywhere. */
export function frameOf(a, anim, frame, dir, opt = {}) {
  const flip = dir === 2, b = drawCharacter(a, anim, frame, dir > 1 ? 2 : dir, flip ? mirrored(opt) : opt), W = b.w; if (flip) for (let y = 0; y < b.h; y++) { const r = b.d.subarray(y * W, y * W + W); r.reverse(); }
  const j = b.j || [CX, 40, CX, 34], at = {}; for (const n in b.at || {}) at[n] = flip ? [W - 1 - b.at[n][0], b.at[n][1]] : b.at[n];
  return { d: b.d, w: W, h: b.h, j: flip ? [W - 1 - j[0], j[1], W - 1 - j[2], j[3]] : j, ox: b.ox ?? CX, oy: b.oy ?? GY, hy: b.hy, own: b.own, at };
}
function framed(f) { const c = picture(f); c.j = f.j; c.ox = f.ox; c.oy = f.oy; c.hy = f.hy; c.own = f.own; c.at = f.at; return c; }
export { animFrame };
