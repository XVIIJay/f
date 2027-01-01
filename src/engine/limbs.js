// What each thing somebody does takes from their body. One table, read by the rules, the drawing and the skill bar alike,
// so nobody claps with one hand, kicks off a leg that is gone, or is told no without the button having said so first.
// A need is a short word: h = one hand, hh = both hands, f = both legs, nothing = anybody can.
import { partState } from './body.js';
const list = (need, names) => names.split(' ').map(n => [n, need]);
/** Every pose there is. tests/limbs.test.js refuses one that is not here. */
export const USE = Object.fromEntries([
  ...list('hh', 'clap heave hpunch rend twinf'),
  ...list('h', 'p1 p2 p4 heavy axe slash1 slash2 thrust barrage grab seize hold holdw holdrun toss choke chokew ready dragger gut mount1 mount2 reload jack hammer clean guard cast cast2 sign raise slam hookr hookl over body elbow elbup backf spinb palm palm2 chop spearh dhammer lariat duckup drum yank parry2 gatling rake rakel rend iai upsl lowc pommel spins stabd reap butt twirl revst crossc rounds sheath reach swipe straight lungep gpound drag inch dropf'),
  ...list('f', 'p3 sweep stomp surf knee fknee teep sidek round lowk hookk spink axek cresc heeld dropk sciss slidek trip dstomp'),
  ...list('hf', 'hknee cart handk leaps vault'),
  ...list('', 'giveout stir haul openeyes plead beg swear mend idle stance walk run dragged bow tremble tumble fold clutch clutchw retch swim tread wadein divein climbo coiled choked seized held crawl prone lick howl gulp flare p_cross p_pocket p_beckon p_knuckle p_point p_turn p_laugh dodge speak hurt meditate sit shake eat crouch push cheer cross phone down shoulder headb lunge pounce whirl coil'),
]);
export const needOf = anim => USE[anim] ?? USE[anim?.slice(anim.indexOf(':') + 1)] ?? '';
/** An arm or leg that does no work right now: broken, or not there. A prosthetic works. */
export const isOut = (b, l, k) => { const n = partState(b, l, k); return n === 2 || n === 3; };
const gone = (l, k) => l?.[k] === 1;
/** Things with arms to spare do not run out of hands. */
export const spare = app => !!app && (!!app.fauna || !!app.curse && app.limbs > 0);
/** Can this body do that? A technique can still be shaped, slowly, through a broken arm; a blow cannot, and nothing that takes two hands can. */
export function can(b, l, need, o = {}) {
  if (!need || !b && !l) return true; if (need.includes('f') && (isOut(b, l, 'legL') || isOut(b, l, 'legR')) && !o.app?.fauna) return false; if (!need.includes('h') || spare(o.app)) return true;
  if (need.includes('hh')) return !isOut(b, l, 'armL') && !isOut(b, l, 'armR'); return o.tech ? !gone(l, 'armL') || !gone(l, 'armR') : !isOut(b, l, 'armL') || !isOut(b, l, 'armR');
}
/** The same in words, for whichever part of it is missing. */
export const whyNot = (b, l, need, o) => need.includes('f') && !can(b, l, 'f', o) ? 'That takes two good legs' : need.includes('hh') ? 'That takes two working hands' : 'You have no hand left to do that with';
export const NEED = { hh: 'Takes both hands', h: 'Takes a free hand', f: 'Takes both legs', hf: 'Takes a free hand and both legs', hhf: 'Takes both hands and both legs' };
// ---- techniques
/** Done to yourself, by will alone. */
const INNER = /^(buff|toggle|cost|heal|lift|cmd|throat)$/, memo = new WeakMap();
/** What a skill takes. `limbs` on the skill decides; otherwise it follows from how it is performed. */
export function limbsOf(sk) { if (!sk) return ''; let n = memo.get(sk); if (n === undefined) { const D = sk.do || [], own = sk.limbs; n = own ?? (D.length && D.every(d => INNER.test(d.k)) ? '' : needOf(sk.anim) + (D.some(d => d.k === 'dash') && !needOf(sk.anim).includes('f') ? 'f' : '')); memo.set(sk, n); } return n; }
/** Say what the skills of some techniques take: { technique: { skill: need } }. The other form of a skill follows it unless it says otherwise. */
export function setLimbs(T, M) { for (const t in M) for (const id in M[t]) { const s = T[t]?.skills.find(q => q.id === id); if (!s) throw new Error(`no ${t}.${id}`); s.limbs = M[t][id]; if (s.r && s.r.limbs === undefined) s.r.limbs = M[t][id]; } return T; }
/** What a blow takes. A sweep with a long weapon is done with the arms. */
export const needOfBlow = (m, cat) => cat !== 'fist' && m.anim === 'sweep' && !m.leg ? 'h' : needOf(m.anim);
// ---- weapons
/** Weapons that take both hands, whoever is holding them. */
export const twoHanded = w => !!w && (/^(great|polearm|ranged)$/.test(w.cat) || (w.gun ? !/pistol|revolver/.test(w.gun) : /^(smg|shotgun|rifle)$/.test(w.shape)));
/** Which hand has it: R, L once the right one is out of use, or nothing. */
export function grip(w, b, l) { const R = isOut(b, l, 'armR'), L = isOut(b, l, 'armL'); return !w || R && L || (R || L) && twoHanded(w) ? '' : R ? 'L' : 'R'; }
/** What a body looks like to somebody who can only see it: which limbs hang, and which are missing. */
export const seen = limp => limp?.length ? Object.fromEntries(['armL', 'armR', 'legL', 'legR'].map(k => [k, limp.includes(k) ? 0 : 100])) : null;
// ---- when a pose cannot be done
const CASTS = /^(cast2?|raise|slam|sign|clap)$/, STILL = /^(guard|hold|holdw|holdrun|seize|choke|chokew|reload|dragger|ready|mount[12]|hammer|jack|heave|sheath)$/;
/** The nearest thing this body can still do. Whatever asked for the pose, nothing moves that is not there. */
export function fitPose(anim, b, l, o = {}) {
  const need = o.armed && /(^|:)sweep$/.test(anim) ? 'h' : needOf(anim); if (!need || can(b, l, need, o)) return anim; const a = anim.slice(anim.indexOf(':') + 1), hand = can(b, l, 'h', o), feet = can(b, l, 'f', o);
  if (CASTS.test(a)) return hand ? 'cast' : 'flare'; if (STILL.test(a)) return a === 'heave' && hand ? 'raise' : 'stance'; if (need.includes('f') && hand) return a === 'stomp' || a === 'dstomp' ? 'slam' : 'p4'; return feet ? a === 'heavy' || a === 'axe' || a === 'thrust' ? 'round' : 'p3' : 'headb';
}
