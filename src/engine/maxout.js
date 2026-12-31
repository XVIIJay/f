// Maximum Output: one per technique, built from its most direct attack and pushed past what a body should survive.
const HIT = new Set(['proj', 'beam', 'burst', 'cone', 'line', 'zone', 'touch', 'carve', 'dash', 'blink', 'swap', 'cmd', 'resonate', 'soul', 'rain', 'doom']);
export const MAX = { lv: 45, points: 10, output: 48, control: 34, uses: 150, flashes: 1 };
const sum = s => s.do.reduce((a, d) => a + (HIT.has(d.k) ? (d.dmg || 0) * (d.n || 1) : 0), 0);
export function addMax(T, from) {
  const L = T.skills.filter(s => !s.max && sum(s) > 0 && HIT.has(s.do[0].k)); const b = T.skills.find(s => s.id === from) || L.sort((x, y) => sum(y) - sum(x))[0]; if (!b || T.skills.some(s => s.max)) return; const tot = sum(b), slow = b.do.some(d => /zone|beam|line/.test(d.k)), k = slow ? 2.1 : Math.max(1.15, Math.min(20, Math.max(11, tot * 2.2)) / tot), up = (v, m) => v === undefined ? undefined : Math.round(v * m * 100) / 100;
  const grow = d => { if (!HIT.has(d.k)) return { ...d }; const o = { ...d, dmg: up(d.dmg, k), knock: up(d.knock || 60, 1.8) }; for (const [f, m] of [['r', d.k === 'proj' ? 2 : 1.45], ['w', 1.8], ['len', 1.3], ['rng', 1.25], ['ex', 1.7], ['exDmg', k]]) if (d[f] !== undefined) o[f] = up(d[f], m); if (d.k === 'proj' && !d.ex && !(d.n > 6)) { o.ex = 70; o.exDmg = 2.4; } if (d.st) o.st = d.st.map(([s, t]) => [s, up(t, 1.5)]); return o; };
  T.skills.push({ id: 'max', max: 1, from: b.id, name: `Maximum Output: ${b.name.replace(/^.*: /, '')}`, lv: MAX.lv, cost: Math.round(Math.max(60, b.cost * 2.6)), cd: 75, cast: Math.max(26, Math.round(b.cast * 2)), anim: b.anim, tech: b.tech, c: b.c || T.c, desc: `Everything you have, through one opening. ${b.name}, far past its limit. Leaves you drained.`, do: b.do.map(grow) });
}
