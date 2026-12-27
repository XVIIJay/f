// The sky. Weather is a pure function of world time, so the server and every client agree without sending much.
import { hashStr } from './util.js';
export const SPELL = 300, SEASON = 3 * 1440; // minutes: five real minutes a spell, three game days a season
export const SEASONS = ['spring', 'summer', 'autumn', 'winter'];
export const SKY = { clear: ['Clear', .16], cloud: ['Overcast', .34], breeze: ['High wind', 1.05], rain: ['Rain', .5], storm: ['Thunderstorm', 1.3], fog: ['Fog', .05], snow: ['Snow', .3], blizzard: ['Blizzard', 1.45], heat: ['Heatwave', .08] };
const ODDS = { spring: { clear: 40, cloud: 18, breeze: 12, rain: 22, fog: 6, storm: 2 }, summer: { clear: 38, cloud: 10, breeze: 6, rain: 12, storm: 14, heat: 18, fog: 2 }, autumn: { clear: 30, cloud: 18, breeze: 22, rain: 16, fog: 10, storm: 4 }, winter: { clear: 26, cloud: 18, breeze: 8, snow: 32, blizzard: 8, fog: 8 } };
export const seasonAt = t => SEASONS[Math.floor(t / SEASON) % 4];
export function spell(n) { if (n < 4) return 'clear'; const o = ODDS[seasonAt(n * SPELL)]; let r = hashStr('sky' + n) % 100; for (const k in o) if ((r -= o[k]) < 0) return k; return 'clear'; }
/** { k kind, i intensity 0..1, wind signed strength, season, next } */
export function sky(t, force) { const n = Math.floor(t / SPELL), own = spell(n), k = force || own, u = t - n * SPELL, i = k !== own ? 1 : Math.min(1, spell(n - 1) === k ? 1 : u / 22, spell(n + 1) === k ? 1 : (SPELL - u) / 22), dir = hashStr('wind' + (n >> 2)) & 1 ? 1 : -1; return { k, i, season: seasonAt(t), next: spell(n + 1), left: SPELL - u, wind: dir * (.14 + (SKY[k][1] - .14) * i) * (1 + .32 * Math.sin(t * .37) + .2 * Math.sin(t * 1.13)) }; }
export const wet = k => k === 'rain' || k === 'storm', cold = k => k === 'snow' || k === 'blizzard';
export const weather = {
  weather() { if (this.wxT === this.tick) return this.wxK; this.wxT = this.tick; return this.wxK = this.forceSky || spell(Math.floor(this.time / SPELL)); },
  outside(e) { return e.zone === 'world'; },
  /** How far something can make you out through this. */
  sightK(e) { if (!this.outside(e)) return 1; const w = this.weather(); return w === 'fog' ? .62 : w === 'blizzard' ? .55 : wet(w) ? .88 : 1; },
  /** How the air changes what clings to you. */
  clingK(e, id) { if (!this.outside(e)) return 1; const w = this.weather(); return id === 'burn' ? wet(w) ? .5 : cold(w) ? .8 : w === 'heat' ? 1.35 : 1 : id === 'paralyze' && wet(w) ? 1.35 : (id === 'frozen' || id === 'slow') && cold(w) ? 1.3 : 1; },
  tickSky() { if (this.weather() !== 'storm') return; for (const p of this.players.values()) { if (!this.outside(p) || p.dead || p.down || p.lvl < 5 || Math.random() > .045) continue; const R = this.zones.world.regionAt(p.x, p.y); if (R?.safe || R?.newbie) continue; const a = Math.random() * 6.283, d = 20 + Math.random() * 130, x = p.x + Math.cos(a) * d, y = p.y + Math.sin(a) * d; if (this.zones.world.solid(x, y)) continue; const at = { zone: 'world', x, y }; this.fx(at, { e: 'tele', x, y, r: 34, t: 40, c: '#e8f0ff' }); this.later(40, () => this.bolt(at)); } },
  bolt(at) { this.fx(at, { e: 'bolt', x: at.x, y: at.y }, 900); this.scarGround('world', at.x, at.y, 13); this.smash('world', at.x, at.y, 30, 20); this.near('world', at.x, at.y, 36, o => { if (o.kind === 'o' || o.kind === 'n' || o.dead || o.down || o.ifr > 0) return; this.hurt(o, Math.min(o.hp - 1, o.maxHp * (o.boss ? .03 : .16)), null); this.addStatus(o, 'paralyze', 2.5); o.stagger = Math.max(o.stagger || 0, 14); }); },
};
