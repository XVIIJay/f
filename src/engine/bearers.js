// What a spirit can do with a piece of something far older inside it. It is no technique: it is that thing's own weight, and it grows with every
// piece. It comes on top of whatever the spirit was born with, or stands in for it if that was nothing.
const memo = new WeakMap(), mixed = new WeakMap();
/** Somebody else is out: what they remember comes first, and what the body itself knows is still there. */
const mix = (pack, T, c) => { const R = c.ride, B = pack.techniques[R.tech]; if (!B) return T; let M = mixed.get(pack); if (!M) mixed.set(pack, M = new Map()); const key = `${T ? c.tech : ''}|${R.tech}|${R.ids.join()}|${R.dom}|${c.side && R.own ? 1 : 0}`; let q = M.get(key); if (!q) { const own = B.skills.filter(s => R.ids.includes(s.id)), all = T === B ? T.skills.filter(s => !R.ids.includes(s.id)) : T?.skills.filter(s => !R.ids.includes(s.id)) || []; M.set(key, q = { ...B, skills: [...own, ...all], domain: c.side && R.own ? T.domain : R.dom ? B.domain || T?.domain : T?.domain, born: T }); } return q; };
export const bearerKit = pack => pack.techniques[pack.bearer?.tech] || null;
/** Everything somebody can call on: their own technique, and what they have swallowed. */
export function kitOf(pack, c) {
  const T = !c || c.awake === 0 ? null : pack.techniques[c.tech] || null, B = c?.bearer > 0 && c.path === 'spirit' ? bearerKit(pack) : null; if (c?.ride) return mix(pack, T, c); if (!B || T === B) return T; const key = T || B; let q = memo.get(key); if (q) return q;
  const own = B.skills.filter(s => !s.max); q = T ? { ...T, skills: [...T.skills, ...own], born: T } : { ...B, skills: own, born: null }; memo.set(key, q); return q;
}
export const bearers = {
  /** One line each in the tree, never bought: they come with the pieces. */
  bearNodes(c) { const B = c.bearer > 0 && c.path === 'spirit' && bearerKit(this.pack); if (!B) return []; const own = this.pack.techniques[c.tech], L = B.skills.filter(s => !s.max).map(s => ({ id: 'tech.' + s.id, br: 'tech', tier: s.bear <= 1 ? 1 : s.bear <= 2 ? 2 : s.bear <= 3 ? 3 : s.bear <= 4 ? 4 : 5, name: s.name, desc: s.desc, cost: 0, lv: 1, req: [], mods: {}, skill: s.id, bear: s.bear || 1, train: null })); if (c.awake === 0 || !own?.skills.some(s => s.r)) L.push({ id: 'tech.vary', br: 'tech', tier: 3, name: 'Variation', desc: 'Hold R and use one of these to bring out its other form, once you have used the original 25 times.', cost: 0, lv: 1, req: [], mods: {}, bear: 3, train: null }); return L; },
  /** Whatever the pieces allow is simply there. A new one takes an empty place on the bar. */
  growKit(c) { for (const n of this.bearNodes(c)) if (n.bear <= c.bearer && !c.nodes[n.id]) { c.nodes[n.id] = 1; if (n.skill && !c.bar.includes(n.skill)) { const i = c.bar.indexOf(null); if (i >= 0) c.bar[i] = n.skill; } } },
};
