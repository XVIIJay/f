// Latent potential: what a person was born able to become, separate from which technique they happen to have.
import { clamp } from './util.js';
export const APT = { str: 'Strength', spd: 'Speed', out: 'Energy output', res: 'Energy reserves', ctl: 'Control', tou: 'Toughness' };
export const CEIL = [9, 15, 21, 28, 36, 46, 60];          // level at which each birth ceiling is reached
const CAPW = [7, 13, 25, 22, 19, 9, 5];                   // rarity of each ceiling, lowest rank first
export const FEAT_NEED = 100, MAX_BREAKS = 2;
const bell = r => (r() + r() + r()) / 3;                   // 0..1, centred
export function rollPotential(ranks = 7, rnd = Math.random) { let t = CAPW.reduce((a, b) => a + b, 0) * rnd(), cap = 0; for (let i = 0; i < CAPW.length; i++) { t -= CAPW[i]; if (t <= 0) { cap = i; break; } } const p = { cap: Math.min(cap, ranks - 1), ceil: cap, breaks: 0, feat: 0 }; for (const k in APT) p[k] = Math.round((.66 + bell(rnd) * .74 + (cap - 3) * .012) * 100) / 100; return p; }
export const grade = v => v >= 1.28 ? 'S' : v >= 1.16 ? 'A' : v >= 1.04 ? 'B' : v >= .93 ? 'C' : v >= .82 ? 'D' : 'E';
export const ceilLvl = pot => pot ? CEIL[clamp((pot.ceil ?? pot.cap) + (pot.breaks || 0), 0, 6)] : 60;
/** Growth past your ceiling still happens, at under a third of the rate. */
export const soft = (v, cap, k = .3) => v <= cap ? v : cap + (v - cap) * k;
/** An aptitude shows more as you grow into it. */
export const shown = (pot, k, lvl) => { if (!pot) return 1; const a = pot[k] ?? 1, real = clamp(lvl / ceilLvl(pot), .25, 1); return 1 + (a - 1) * real; };
export const potential = {
  ensurePot(c) { if (c.pot) return; const n = this.pack.paths[c.path].ranks.length; c.pot = rollPotential(n); if (c.rank > c.pot.cap) { c.pot.cap = c.rank; c.pot.ceil = Math.max(c.pot.ceil, c.rank); } while (CEIL[c.pot.ceil] < c.lvl && c.pot.ceil < 6) { c.pot.ceil++; c.pot.cap = Math.min(n - 1, Math.max(c.pot.cap, c.pot.ceil)); } },
  capRank: c => (c.pot ? Math.min(c.pot.cap + (c.pot.breaks || 0), 9) : 9),
  /** What you do with it. Feats only build toward a breakthrough once you are near your ceiling. */
  feat(p, n, why) { if (p.kind !== 'p' || p.hostCh) return; const c = p.ch, P = c.pot; if (!P || P.breaks >= MAX_BREAKS || (P.ceil + P.breaks) >= 6) return; if (c.lvl < ceilLvl(P) - 4) return; P.feat = Math.min(FEAT_NEED, (P.feat || 0) + n); if (n >= 5 && P.feat > 45 && !(p.stirT > this.tick)) { p.stirT = this.tick + 3600; this.toast(p, P.feat > 80 ? 'It is right there. One more push.' : 'For a moment, something in you shifted.', ''); } if (P.feat >= FEAT_NEED) this.breakthrough(p); this.sheetDirty(p); },
  breakthrough(p) { const c = p.ch, P = c.pot; P.breaks++; P.feat = 0; this.grantSp(c, 3); c.ap += 6; this.refresh(p); p.hp = p.maxHp; p.ce = p.maxCe; this.addStatus(p, 'zone', 20); this.fx(p, { e: 'phase', x: p.x, y: p.y - 18, c: '#ffd35e' }, 900); this.fx(p, { e: 'level', id: p.id, v: 'BREAKTHROUGH' }); this.toast(p, 'Something that was always in the way is gone. You can go further than you were ever meant to.', 'good'); this.broadcast({ t: 'news', k: 'raid', x: p.x, y: p.y, text: `${c.name} has broken past their limits.` }); },
};
