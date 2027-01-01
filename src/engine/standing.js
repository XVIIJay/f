// What people on your own side think of you grows with what you put down. Every path, every kill, no errand needed.
import { clamp } from './util.js';
/** rep: how much of a point a fair fight is worth with the people you belong to, others: with the rest of your side. rank: towards the next grade, and what each level of the enemy adds. */
export const STANDING = { rep: .5, others: .3, civil: .3, boss: 6, elite: 2.2, rank: 3, each: .2, eliteRank: 3, bossRank: 40, bossEach: 2, civ: .35, civRank: 2, player: 6 };
export const standing = {
  /** k: how big a thing it was. kind: what sort of body it was. */
  renown(p, k, o = {}) {
    if (p?.kind !== 'p' || p.hostCh || !(k > 0)) return; const P = this.pack, F = (P.paths[p.path].factions || []).filter(f => P.factions[f]), home = p.path === 'guardian' ? P.schoolFaction : F[0]; if (o.own) return; for (const f of new Set([home, ...F])) if (f) this.repQuiet(p, f, k * (f === home ? STANDING.rep : STANDING.others)); if (p.path === 'guardian' && !o.human) this.repQuiet(p, 'civil', k * STANDING.civil); this.sheetDirty(p);
  },
  /** An enemy is down. `low` is how much less it means because it was no match. */
  felledBy(p, e, low) {
    const M = e.mob, k = clamp((e.lvl + 3) / (p.lvl + 3), .15, 1.5) * (e.boss ? STANDING.boss : e.elite ? STANDING.elite : 1); /* nobody is thanked for putting down their own side */ this.renown(p, k, { human: M.human, own: p.path === 'guardian' && M.faction === 'society' || p.path === 'rogue' && M.faction === 'rogues' && !e.boss && !e.exam });
    if (!e.exam) this.rankXp(p, (e.boss ? STANDING.bossRank + e.lvl * STANDING.bossEach : (STANDING.rank + e.lvl * STANDING.each) * (e.elite ? STANDING.eliteRank : 1)) * low);
  },
  /** People who were only standing there. It counts for those it would count for. */
  preyOn(p) { if (p.path !== 'spirit') return; this.renown(p, STANDING.civ); this.rankXp(p, STANDING.civRank); },
  /** Another player. Less and less for the same one. */
  slew(p, H, n) { if (p.path === H.path && p.path !== 'rogue') return; const d = [1, .4, .1, 0][Math.min(3, n)]; if (!d) return; this.renown(p, STANDING.player * d * clamp((H.lvl + 3) / (p.lvl + 3), .15, 1.5)); this.rankXp(p, (30 + H.lvl) * d); },
};
