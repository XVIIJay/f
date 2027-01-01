// Everything wrong with somebody that is not a broken part: what is open, what is inside, what is still in there, what the face
// remembers, what is in the blood, and what will never go away. One list, read by the character page and by the doctors.
import { partState } from './body.js'; import { FACE, FACE_NAME } from './marks.js';
const WHERE = { head: 'head', torso: 'chest', armL: 'left arm', armR: 'right arm', legL: 'left leg', legR: 'right leg' };
/** Where a bullet hole, kept as [zone, x, y], went in. */
export const holeAt = ([z, x]) => z === 0 ? 'head' : z === 2 ? x > 0 ? 'legL' : 'legR' : x >= 5 ? 'armL' : x <= -5 ? 'armR' : 'torso';
export const GROUPS = { open: 'Open wounds', inside: 'On the inside', face: 'Face', sick: 'Wearing you down', skin: 'Marks that stay' };
const SICK = {
  poison: ['Poison', 'Eats at your health and halves what healing gives you.', 'Antidote, surgery kit, or let it run out'], burn: ['Burns', 'Still burning. It hurts every second.', 'Water, a dodge or two, or a surgery kit'], rot: ['Rot', 'Flesh coming away. You take more from every blow.', 'It stops by itself, or a doctor stops it'],
  throat: ['Torn throat', 'Your voice is in pieces.', 'It passes'], daze: ['Rattled', 'Slower, weaker, and nothing goes where you aim it.', 'It passes'], paralyze: ['Shocked nerves', 'Your muscles answer late.', 'It passes'], frozen: ['Frozen through', 'You cannot move.', 'It passes'], exhaust: ['Exhaustion', 'Slow, and out of breath long before you should be.', 'It passes'], burnout: ['Technique burnout', 'Whatever makes your technique work has overheated. It will not answer.', 'It passes'], nervous: ['Nerves', 'Somebody far above you is standing right there, and your hands know it.', 'It passes'], warped: ['Twisted soul', 'Your body no longer agrees with its own shape: slower, weaker, easier to hurt, and another touch like that is far worse.', 'It passes'], weak: ['Weakened', 'A quarter of your strength is somewhere else.', 'It passes'],
};
const CARE = 'Surgery kit, reversal or a doctor';
/**
 * w: { st, sk, wd, gp, bl, stuck: [{ p, name }], hole, cuts, bu, face }, as much of it as is known.
 * Gives back [{ g: group, k, n: 0 a mark, 1 bad, 2 worse, 3 worst, name, state, text, fix, at }], worst first within each group.
 */
export function wounds(w) {
  const L = [], st = w.st || {}, add = (g, k, n, name, state, text, fix, at) => L.push({ g, k, n, name, state, text, fix, at });
  if (w.hole || st.pierced > 0) add('open', 'hole', 3, 'Run through', 'Straight through', 'There is a hole in the middle of you, and it does not close by itself.', CARE, 'torso');
  for (const [i, q] of (w.stuck || []).entries()) add('open', 'stuck' + i, 3, q.name || 'A blade', `Still in your ${WHERE[q.p] || 'chest'}`, 'It does more damage every second it stays there.', 'Press Use to pull it out', q.p || 'torso');
  const d = w.wd || 0; if (d > 0) add('open', 'wd', d < 25 ? 1 : d < 60 ? 2 : 3, 'Open wound', d < 25 ? 'Shallow' : d < 45 ? 'Open' : d < 70 ? 'Deep' : 'Gaping', d < 25 ? 'Bleeding a little. It will close if you stop running on it.' : d < 60 ? 'Bleeding steadily.' : 'Pouring. This one will not close without help.', 'Bandage, surgery kit, reversal or a doctor', 'torso');
  if (st.facebleed > 0) add('open', 'fb', 1, 'Bleeding face', 'Running', 'It gets in your eyes and takes a little health with it.', 'Bandage, or it dries', 'head');
  { const N = {}; for (const b of w.bu || []) { const p = holeAt(b); N[p] = (N[p] || 0) + 1; } for (const p in N) add('open', 'bu' + p, p === 'head' ? 3 : 2, N[p] > 1 ? `${N[p]} bullet wounds` : 'Bullet wound', WHERE[p][0].toUpperCase() + WHERE[p].slice(1), 'It went in, and the hole is still there.', CARE, p); }
  { const f = { head: [0, 0], torso: [0, 0] }; for (const c of w.cuts || []) f[c[1] < 0 ? 'head' : 'torso'][c[3] ? 0 : 1]++; for (const p in f) { const at = p === 'head' ? 'Face' : 'Body'; if (f[p][0]) add('open', 'cut' + p, 1, f[p][0] > 1 ? `${f[p][0]} deep cuts` : 'Deep cut', at, 'Fresh. Left alone, it sets into a scar for good.', CARE + ', soon', p); if (f[p][1]) add('skin', 'scar' + p, 0, f[p][1] > 1 ? `${f[p][1]} scars` : 'Scar', at, 'Healed badly. It does nothing but show.', '', p); } }
  const g = w.gp || 0; if (g > 0 || st.belly > 0) add('inside', 'gut', g < 20 ? 1 : g < 60 ? 2 : 3, 'Internal bleeding', g < 20 ? 'Settling' : g < 45 ? 'Bruised organs' : g < 70 ? 'Something burst' : 'Ruptured', g < 20 ? 'Sore, slower and short of breath.' : 'Slower, weaker, and it comes up through your mouth and takes health with it.', 'Stop running and swinging, heal, or see a doctor', 'torso');
  const b = w.bl ?? 100; if (b < 85) add('inside', 'blood', b <= 35 ? 3 : b <= 60 ? 2 : 1, 'Blood loss', b < 18 ? 'Nearly empty' : b <= 35 ? 'Severe' : b <= 60 ? 'Heavy' : 'Light', b < 18 ? 'A third of your strength is gone, you are slow, and you keep blacking out.' : b <= 35 ? 'You hit a third weaker and move slower.' : b <= 60 ? 'You hit weaker than you should.' : 'Pale, and no worse than that yet.', 'Stop the bleeding, then eat and rest');
  if (w.face) for (const k of FACE) { const n = w.face[k] || 0; if (n) add('face', k, k[0] === 'e' ? n : 1, FACE_NAME[k][n - 1], '', k[0] === 'e' ? n > 1 ? 'That side is dark, and perfect guards are harder to time.' : 'Puffy, but you can see past it.' : k === 'teeth' ? 'Not coming back by themselves.' : 'Hurts, and looks worse than it is.', k === 'teeth' || n > 2 ? CARE : 'Goes down with rest', 'head'); }
  for (const k in SICK) if (st[k] > 0) { const [name, text, fix] = SICK[k], n = w.sk?.[k] || 0; add('sick', k, k === 'rot' || n > 2 ? 2 : 1, name, n > 1 ? `×${n}` : '', text, fix); }
  const G = Object.keys(GROUPS); return L.sort((x, y) => G.indexOf(x.g) - G.indexOf(y.g) || y.n - x.n);
}
/** Is there anything here a doctor would want to see? */
export const needsCare = (body, lost, w) => ['head', 'torso', 'armL', 'armR', 'legL', 'legR'].some(k => { const n = partState(body, lost, k); return n === 1 || n === 2; }) || wounds(w).some(q => q.g !== 'skin' && q.g !== 'sick' && (q.n > 1 || q.k.startsWith('cut') || q.k === 'teeth'));
