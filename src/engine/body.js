// What being hurt does to you. One table, read by the simulation, the HUD and the character sheet, so they always agree.
export const PARTS = ['head', 'torso', 'armL', 'armR', 'legL', 'legR'];
export const PART_NAME = { head: 'Head', torso: 'Ribs', armL: 'Left arm', armR: 'Right arm', legL: 'Left leg', legR: 'Right leg' };
/** 0 fine, 1 injured, 2 broken, 3 lost, 4 replaced by a prosthetic */
export const partState = (b, l, k) => l?.[k] === 2 ? 4 : l?.[k] ? 3 : !b ? 0 : b[k] > 55 ? 0 : b[k] > 22 ? 1 : 2;
export const STATE_NAME = ['Fine', 'Injured', 'Broken', 'Lost', 'Prosthetic'];
const arm = s => ({ 1: `Blows from this side are 20% weaker.`, 2: `It hangs. You fight with the other hand and shape techniques slowly. Nothing that takes two: no big weapons, no clapping, no two-handed signs.`, 3: `Gone. You fight with the other hand. Nothing that takes two: no big weapons, no clapping, no two-handed signs, no domain.`, 4: 'Holds up, mostly.' });
const leg = { 1: 'You limp. 12% slower.', 2: 'No kicks, no sprinting, no flash step, and your dodge barely moves you.', 3: 'Gone. No kicks, no sprinting, no flash step.', 4: 'Holds up, mostly.' };
export const EFFECT = { head: { 1: 'Dizzy. Techniques cost 15% more.', 2: 'Concussed. Your vision swims, techniques cost 40% more, and a domain is out of the question.' }, torso: { 1: 'Every breath catches. Stamina returns 40% slower.', 2: 'Broken ribs. Far less stamina, heavy blows and dodges hurt you, and hits land 15% harder.' }, armL: arm('left'), armR: arm('right'), legL: leg, legR: leg };
/** Everything wrong with someone, worst first. */
export const injuries = (b, l) => PARTS.map(k => ({ k, n: partState(b, l, k), name: PART_NAME[k] })).filter(q => q.n).map(q => ({ ...q, state: STATE_NAME[q.n], text: EFFECT[q.k][q.n] || '' })).sort((x, y) => (y.n === 4 ? 0 : y.n) - (x.n === 4 ? 0 : x.n));
/** The best an injury gets without somebody else's hands on it: usable, still injured. */
export const HELD = 50;
/** Mend one part. Bruises (above 55) fade on their own; anything worse is only held together unless someone treats it. */
export const mend = (b, k, n, treated) => { b[k] = treated || b[k] > 55 ? Math.min(100, b[k] + n) : Math.max(b[k], Math.min(HELD, b[k] + n)); };
const cache = new WeakMap();
/** Combined consequences. */
export function hurtMods(b, l) {
  const key = PARTS.map(k => partState(b, l, k)).join(''); let c = b && cache.get(b); if (c?.key === key) return c; const s = Object.fromEntries(PARTS.map((k, i) => [k, +key[i]])), bad = k => s[k] === 2 || s[k] === 3;
  c = { key, s, noR: bad('armR'), noL: bad('armL'), weakR: s.armR === 1, weakL: s.armL === 1, noRun: bad('legL') || bad('legR'), stm: s.torso === 2 ? .6 : s.torso === 1 ? .88 : 1, reg: s.torso === 2 ? .4 : s.torso === 1 ? .6 : 1, taken: s.torso === 2 ? 1.15 : 1, cost: s.head === 2 ? 1.4 : s.head === 1 ? 1.15 : 1, spd: 1 - .12 * ((s.legL === 1) + (s.legR === 1)) - .3 * (bad('legL') + bad('legR')), dodge: 1 - .5 * (bad('legL') || bad('legR')) };
  if (b) cache.set(b, c); return c;
}
/** Which limbs hang limp, for the sprite. */
export const limp = (b, l) => PARTS.filter(k => /arm|leg/.test(k) && partState(b, l, k) === 2);
