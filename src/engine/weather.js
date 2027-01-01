// The sky. Weather is a pure function of world time, so the server and every client agree without sending much.
import { VESSEL } from './vessel.js'; import { hashStr } from './util.js';
export const SPELL = 300, SEASON = 3 * 1440; // minutes: five real minutes a spell, three game days a season
export const SEASONS = ['spring', 'summer', 'autumn', 'winter'];
export const SKY = { clear: ['Clear', .16], cloud: ['Overcast', .34], breeze: ['High wind', 1.05], rain: ['Rain', .5], storm: ['Thunderstorm', 1.3], fog: ['Fog', .05], snow: ['Snow', .3], blizzard: ['Blizzard', 1.45], heat: ['Heatwave', .08] };
/** Weather comes in fronts: five spells that follow from one another and always end quietly enough for the next to begin. */
export const FRONT = 5;
const FRONTS = { fair: ['clear', 'clear', 'clear', 'clear', 'clear'], mild: ['clear', 'cloud', 'cloud', 'clear', 'clear'], windy: ['clear', 'breeze', 'breeze', 'breeze', 'clear'], wet: ['cloud', 'rain', 'rain', 'cloud', 'clear'], soak: ['cloud', 'rain', 'rain', 'rain', 'cloud'], tempest: ['cloud', 'rain', 'storm', 'rain', 'cloud'], murk: ['cloud', 'fog', 'fog', 'cloud', 'clear'], swelter: ['clear', 'heat', 'heat', 'heat', 'clear'], frost: ['cloud', 'snow', 'snow', 'snow', 'cloud'], whiteout: ['cloud', 'snow', 'blizzard', 'snow', 'cloud'] };
const LIKELY = { spring: { fair: 30, mild: 20, windy: 10, wet: 22, soak: 9, murk: 6, tempest: 3 }, summer: { fair: 34, mild: 12, windy: 4, swelter: 24, wet: 10, tempest: 13, murk: 3 }, autumn: { fair: 22, mild: 20, windy: 24, wet: 15, soak: 8, murk: 8, tempest: 3 }, winter: { fair: 20, mild: 17, frost: 40, whiteout: 13, windy: 4, murk: 6 } };
export const seasonAt = t => SEASONS[Math.floor(t / SEASON) % 4];
function front(f) { if (f < 1) return 'fair'; const s = seasonAt(f * FRONT * SPELL), o = LIKELY[s]; let r = hashStr('front' + f) % 100, k = 'fair'; for (k in o) if ((r -= o[k]) < 0) break; return /frost|whiteout|swelter/.test(k) && seasonAt((f + 1) * FRONT * SPELL - 1) !== s ? 'mild' : k; }
export function spell(n) { if (n < 0) return 'clear'; return FRONTS[front(Math.floor(n / FRONT))][n % FRONT]; }
/** { k kind, i intensity 0..1, wind signed strength, season, next } */
export function sky(t, force) { const n = Math.floor(t / SPELL), own = spell(n), k = force || own, u = t - n * SPELL, i = k !== own ? 1 : Math.min(1, spell(n - 1) === k ? 1 : u / 22, spell(n + 1) === k ? 1 : (SPELL - u) / 22), dir = hashStr('wind' + Math.floor(n / FRONT)) & 1 ? 1 : -1; return { k, i, season: seasonAt(t), next: spell(n + 1), left: SPELL - u, wind: dir * (.14 + (SKY[k][1] - .14) * i) * (1 + .32 * Math.sin(t * .37) + .2 * Math.sin(t * 1.13)) }; }
export const wet = k => k === 'rain' || k === 'storm', cold = k => k === 'snow' || k === 'blizzard';
export const weather = {
  weather() { if (this.wxT === this.tick) return this.wxK; this.wxT = this.tick; return this.wxK = this.forceSky || (this.mournT > this.time ? 'rain' : '') || spell(Math.floor(this.time / SPELL)); },
  outside(e) { return e.zone === 'world'; },
  /** How far something can make you out through this. */
  sightK(e) { if (!this.outside(e)) return 1; const w = this.weather(); return w === 'fog' ? .62 : w === 'blizzard' ? .55 : wet(w) ? .88 : 1; },
  /** How the air changes what clings to you. */
  clingK(e, id) { /* whoever has kept one of those down keeps anything down */ if ((id === 'poison' || id === 'rot') && (e.hostCh || e.ch)?.soul) return VESSEL.poison; if (!this.outside(e)) return 1; const w = this.weather(); return id === 'burn' ? wet(w) ? .5 : cold(w) ? .8 : w === 'heat' ? 1.35 : 1 : id === 'paralyze' && wet(w) ? 1.35 : (id === 'frozen' || id === 'slow') && cold(w) ? 1.3 : 1; },
  tickSky() { if (this.weather() !== 'storm') return; for (const p of this.players.values()) { if (!this.outside(p) || p.dead || p.down || p.lvl < 5 || Math.random() > .045) continue; const R = this.zones.world.regionAt(p.x, p.y); if (R?.safe || R?.newbie) continue; const a = Math.random() * 6.283, d = 20 + Math.random() * 130, x = p.x + Math.cos(a) * d, y = p.y + Math.sin(a) * d; if (this.zones.world.solid(x, y)) continue; const at = { zone: 'world', x, y }; this.fx(at, { e: 'tele', x, y, r: 34, t: 40, c: '#e8f0ff' }); this.later(40, () => this.bolt(at)); } },
  bolt(at) { this.fx(at, { e: 'bolt', x: at.x, y: at.y }, 900); this.scarGround('world', at.x, at.y, 13); this.smash('world', at.x, at.y, 30, 20); this.near('world', at.x, at.y, 36, o => { if (o.kind === 'o' || o.kind === 'n' || o.dead || o.down || o.ifr > 0) return; this.hurt(o, Math.min(o.hp - 1, o.maxHp * (o.boss ? .03 : .16)), null); this.addStatus(o, 'paralyze', 2.5); o.stagger = Math.max(o.stagger || 0, 14); }); },
};
