// The other way to use a technique. Each entry is a full skill of its own, hung on the one it grew out of (`skill.r`),
// with its own price and its own wait. One lesson opens them all; each still has to be earned with its original.
export const VARY = { lv: 20, points: 3, uses: 60, each: 25 };
/** R: { skillId: [name, cost, cooldown, cast, anim, description, ...steps] } */
export function addVariants(T, R) {
  for (const id in R) { const b = T.skills.find(s => s.id === id); if (!b) throw new Error(`no ${id} to vary in ${T.name}`); const [name, cost, cd, cast, anim, desc, ...steps] = R[id], o = typeof steps[steps.length - 1]?.k === 'string' ? {} : steps.pop(); b.r = { id: id + '_r', of: id, r: 1, name, lv: Math.max(VARY.lv, b.lv), cost, cd, cast, anim, desc, tech: b.tech, c: b.c || T.c, do: steps, ...o }; }
}
export const variants = {
  /** What holding the modifier would do for this slot, or why it does nothing. */
  variantOf(p, s) {
    const c = p.ch, r = s.r; if (!r) return this.deny(p, `${s.name} has no other form`); if (!c.nodes['tech.vary']) return this.deny(p, 'You have not learned to vary your technique'); if (r.needs && !r.needs.every(k => c.tamed?.[k])) return this.deny(p, `First tame: ${r.needs.filter(k => !c.tamed?.[k]).map(k => p.skillMap[k]?.name || k).join(', ')}`);
    const n = c.mastery[s.id] || 0; if (n < VARY.each) return this.deny(p, `Use ${s.name} ${VARY.each - n} more times first`); return r;
  },
  /** The key that modifies also switches reinforcement on and off. Using it as a modifier takes that back. */
  heldAsModifier(p) { if (p.rWas === undefined) return; p.reinf = p.rWas; p.rWas = undefined; p.relN = 0; },
};
