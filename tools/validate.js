// Cross-reference check for a content pack: every mark, mob, item, npc and quest link must resolve.
import { buildWorld } from '../src/engine/world.js';
export function validate(p) {
  const bad = new Set(), zones = buildWorld(p), M = new Set(); for (const k in zones) for (const m in zones[k].marks) { M.add(k + '/' + m); M.add(m); if (zones[k].b(zones[k].marks[m].px >> 4, zones[k].marks[m].py >> 4)) bad.add('blocked mark ' + k + '/' + m); }
  const ck = m => M.has(m) || bad.add('mark ' + m), mob = new Set(p.mobs.map(m => m.id)), npc = new Set(p.npcs.map(n => n.id)), item = p.items, qs = new Set(p.quests.map(q => q.id)), cm = m => mob.has(m) || bad.add('mob ' + m), cn = n => npc.has(n) || bad.add('npc ' + n), ci = o => Object.keys(o || {}).forEach(i => item[i] || bad.add('item ' + i));
  for (const n of p.npcs) { n.sched.forEach(s => ck(s[1])); (n.shop || []).forEach(i => item[i] || bad.add('item ' + i)); if (n.tech && !p.techniques[n.tech]) bad.add('tech ' + n.tech); if (n.weapon && !item[n.weapon]) bad.add('item ' + n.weapon); }
  for (const q of p.quests) { cn(q.giver); (q.req?.done || []).forEach(d => qs.has(d) || bad.add('quest ' + d)); ci(q.reward.items); Object.keys(q.reward.rel || {}).forEach(cn); for (const s of q.steps) { if (s.t === 'ride' && !(p.trains || []).some(L => L.stops.some(x => x.zone === s.to))) bad.add('no train to ' + s.to); if (s.at) ck(s.at); if (s.mob) cm(s.mob); (s.mobs || []).forEach(cm); if (s.npc) cn(s.npc); (s.allies || []).forEach(cn); if (s.item) ci({ [s.item]: 1 }); for (const o of s.opts || []) { Object.keys(o.rel || {}).forEach(cn); ci(o.item); } } }
  for (const m of p.mobs) { ci(m.drops); if (m.weapon) ci({ [m.weapon]: 1 }); if (m.tech && !p.techniques[m.tech]) bad.add('tech ' + m.tech); (m.phases || []).forEach(f => f.add && cm(f.add[0])); if (m.app?.ref) cn(m.app.ref); }
  for (const l of p.lore) ck(l.at); for (const r of p.raids) { ck(r.at); cm(r.mob); } for (const t of p.territories) ck(t.at); for (const k in p.world.start) ck(p.world.start[k]);
  for (const R of [...p.world.regions, ...p.interiors]) { (R.mobs || []).forEach(cm); if (R.boss) cm(R.boss); } for (const r of p.recipes) { ci(r.need); ci({ [r.out]: 1 }); } for (const t of Object.values(p.techniques)) for (const s of [...t.skills, ...(t.domain ? [t.domain] : [])]) for (const d of s.do) if (d.mob) cm(d.mob);
  for (const L of p.world.landmarks) if (L.to && !zones[L.to]) bad.add('interior ' + L.to);
  return { bad: [...bad], zones };
}
