// What a name is worth in a fight. Somebody far above you is not just harder to hurt: they hit as hard as they are said to, they do not leave gaps, they
// do not bleed out from a scratch, and the best of them open their own world when it gets serious.
import { clamp } from './util.js'; import { tierFactor } from './rules.js';
/** from: the tier where it starts to show. phys, tech, speed: what every step above that adds. least: how little a slow death from somebody beneath them can get. */
export const STATURE = { from: 4, phys: .42, tech: .46, speed: 4.5, pace: .085, tell: .07, least: .03, cast: .022, domain: 6.5, when: .75, mend: .0006, quiet: .3 };
export const stature = {
  /** Called whenever somebody with a name gets serious, right after their plain strength has been set. */
  towers(e, N) { const g = Math.max(0, (N.tier || 1) - STATURE.from); e.lore = Math.max(g, .01); e.phys *= 1 + g * STATURE.phys; e.tech *= 1 + g * STATURE.tech; e.speed += g * STATURE.speed; e.pace = clamp(1 - g * STATURE.pace, .45, 1); e.telegraph = clamp(1.15 - g * STATURE.tell, .78, 1.15); e.smart = Math.max(e.smart || 0, clamp(.45 + N.tier * .06, .5, .97)); return e; },
  standsDown(e) { e.lore = 0; e.pace = 1; e.telegraph = 1; },
  /** Poison, fire, blood and everything else that takes a share of a life asks whose life it is. */
  lifeShare(e, src) { if (!e.lore) return 1; return Math.max(STATURE.least, tierFactor(src?.tier ?? 1, e.tier || 1)); },
  /** Spirits knit themselves together, and a few people can do the same with what they have. */
  tickStature(e, n) { if (e.lore && !e.dead && e.lost && (e.app?.curse || e.def?.rct) && !(e.st.silence > 0)) { const k = ['armL', 'armR', 'legL', 'legR'].find(k => e.lost[k] === 1); if (k) this.growLimb(e, k, n / 300); } if (!e.lore || e.dead || e.hp >= e.maxHp || !(e.app?.curse || e.def?.rct) || e.st.silence > 0 || e.st.burnout > 0) return; e.hp = Math.min(e.maxHp, e.hp + e.maxHp * STATURE.mend * n / 15 * Math.min(1, e.lore / 3)); },
  /** Their own world, once the other one has proved worth it. */
  expands(e, t, d) { const D = e.techDef?.domain; if (!D || !e.lore || (e.tier || 1) < STATURE.domain || e.domIn || t.domIn || d > D.r * .55 || (e.cds.domain || 0) > this.tick || e.hp > e.maxHp * STATURE.when && (t.tier || 1) < e.tier - 1.5 || Math.random() > .05) return false; return !!this.openDomain(e); },
};

