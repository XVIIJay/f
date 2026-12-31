// Lives come back, slowly, to people who go on living. Never more than you started with, and never for standing still.
import { TICK, LEVEL_CAP } from './rules.js'; import { fmtTime } from './util.js';
/** Every this many levels; this long played without dying (in ticks); and how often a boss is carrying another heartbeat. */
export const LIFE = { every: 5, alive: 3 * 3600 * TICK, drop: .05, item: 'pulse' };
export const nextLifeLvl = lvl => { const n = (Math.floor(lvl / LIFE.every) + 1) * LIFE.every; return n <= LEVEL_CAP ? n : 0; };
/** How somebody who is missing a life can earn it, and how far along they are. [what, where they stand] */
export const waysBack = (c, item) => [...(nextLifeLvl(c.lvl) ? [['Reach level ' + nextLifeLvl(c.lvl), 'every ' + LIFE.every]] : []), [c.path === 'spirit' ? 'Evolve' : 'Reach a new grade', ''], ['Play on without dying', fmtTime(Math.max(0, LIFE.alive - (c.alive || 0)) / TICK)], ['Finish a week of daily tasks', c.week?.got ? 'next week' : `${Math.min(c.week?.n || 0, c.week?.of || 14)}/${c.week?.of || 14}`], ...(item ? [[`Use a ${item}`, 'bosses, altar']] : [])];
export const lives = {
  /** One life back. False if none was missing. */
  giveLife(p, why) {
    const c = p.hostCh || p.ch; if (p.kind !== 'p' || p.bot || c.dead || c.sealed) return false; c.lives ??= this.livesAt; if (c.lives >= this.livesAt) return false; c.lives++; c.alive = 0; p.mustSave = 1; this.count(p, 'livesback'); this.fx(p, { e: 'pulse', id: p.id, x: p.x, y: p.y }, 700); this.toast(p, `${why} A life has come back to you: ${c.lives} of ${this.livesAt}.`, 'good'); this.sheetDirty(p); return true;
  },
  /** Ten seconds at a time, and only while somebody is really there: moving, fighting, doing something. */
  tickLives(p) {
    if (p.linger || p.bot || p.down || p.dead) return; const c = p.hostCh || p.ch; if ((c.lives ?? this.livesAt) >= this.livesAt) { if (c.alive) c.alive = 0; return; } const at = p.livedAt, been = at && (at.z !== p.zone || Math.hypot(at.x - p.x, at.y - p.y) > 24 || p.combatT > this.tick - 300); p.livedAt = { z: p.zone, x: p.x, y: p.y }; if (!been) return; c.alive = (c.alive || 0) + 300; if (c.alive >= LIFE.alive) this.giveLife(p, 'You went on living.');
  },
  /** Spare heartbeats: carried by some of the things that have names. */
  lifeDrop(p, e) { if (!this.pack.items[LIFE.item] || !e.boss || e.lvl < p.lvl - 10) return; const c = p.hostCh || p.ch; if (Math.random() < LIFE.drop * ((c.lives ?? this.livesAt) < this.livesAt ? 2 : 1)) this.give(p, LIFE.item); },
};
