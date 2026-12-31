// Titles belong to the server, not to a character. One person holds each, everybody can see it, and it can be taken.
import { TICK } from './rules.js';
const LAPSE = 14 * 864e5;
/** Records go to whoever has the most, once somebody has enough to count. */
export const RECORDS = { flash: { stat: 'flash', min: 4 }, kill: { stat: 'kill', min: 100 }, arena: { stat: 'arena', min: 5 }, beatdowns: { stat: 'beatdowns', min: 10 } };
/** Being the one everybody means is not only a word. */
const CROWN = { hp: .25, physDmg: .2, techDmg: .2, def: .2, speed: .08, ce: .2, st: .2 }, FIRST = { hp: .5, physDmg: .4, techDmg: .4, def: .4, speed: .15, ce: .4, st: .4 };
export const crownMods = (T, id) => T?.strongest?.hist[0]?.id === id ? [{ mods: FIRST }] : T?.strongest?.now?.id === id ? [{ mods: CROWN }] : [];
const WORDS = { strongest: ['The Strongest', 'Reach the top grade while nobody holds it, or defeat whoever does.'], first: ['Strongest in History', 'The first person who was ever The Strongest. This one cannot be taken.'], flash: ['Never Misses', 'Most flash strikes landed.'], kill: ['The Exterminator', 'Most enemies put down.'], arena: ['Pit Champion', 'Deepest run in the arena.'], beatdowns: ['Public Menace', 'Most people beaten into the pavement.'] };
export const titles = {
  setupTitles(saved) { this.titles = saved && typeof saved === 'object' ? saved : {}; for (const k of ['strongest', ...Object.keys(RECORDS)]) { const T = this.titles[k] ||= { now: null, hist: [] }; T.hist = Array.isArray(T.hist) ? T.hist : []; } },
  titleWord(k) { return this.pack.titles?.[k] || WORDS[k]; },
  topGrade(c) { const P = this.pack.paths[c.path]; return c.rank >= (c.path === 'spirit' ? P.ctRank ?? 4 : P.ranks.length - 1); },
  /** Hand a title over, and write it down. */
  crown(k, c, how, from) {
    const T = this.titles[k], now = Date.now(), old = T.now; if (old?.id === c.id) return; if (T.hist.length) T.hist.at(-1).to ??= now; T.now = { id: c.id, n: c.name, at: now, seen: now, v: k === 'strongest' ? c.lvl : c.stats?.[RECORDS[k].stat] || 0 }; T.hist.push({ id: c.id, n: c.name, at: now, how, from: from || old?.n || null }); if (T.hist.length > 80) T.hist.splice(1, 1); const W = this.titleWord(k)[0], first = k === 'strongest' && T.hist.length === 1;
    if (k === 'strongest') this.broadcast({ t: 'news', k: 'crown', big: 1, h: W, text: first ? `${c.name} is ${W}. The first anybody has ever called that.` : how === 'took' ? `${c.name} has defeated ${from || old?.n}. ${c.name} is ${W} now.` : `${c.name} is ${W}.` }); else this.broadcast({ t: 'news', k: 'raid', text: `${c.name} is now known as ${W}.` }); for (const p of this.players.values()) if ([c.id, old?.id].includes((p.hostCh || p.ch).id)) { this.redescribe(p); this.refresh(p); if ((p.hostCh || p.ch).id === c.id) this.fx(p, { e: 'crown', id: p.id, x: p.x, y: p.y }, 900); } this.onTitle?.();
  },
  vacate(k, why) { const T = this.titles[k]; if (!T.now) return; if (T.hist.length) { T.hist.at(-1).to = Date.now(); T.hist.at(-1).end = why; } if (k === 'strongest') this.broadcast({ t: 'news', k: 'raid', text: `Nobody is ${this.titleWord(k)[0]} any more. ${T.now.n} ${why}.` }); const id = T.now.id; T.now = null; for (const p of this.players.values()) if ((p.hostCh || p.ch).id === id) this.refresh(p); this.onTitle?.(); },
  /** Somebody beat somebody. If a title was on the line, it moves, whatever grade the winner is. */
  bested(loser, by) { const T = this.titles.strongest; if (T.now?.id !== loser.id) return; if (by?.kind === 'p') { const c = by.hostCh || by.ch; if (c.id !== loser.id && !this.barred(c)) this.crown('strongest', c, 'took', loser.name); } },
  barred(c) { return !!c.tested && !this.sandbox; },
  /** Every ten seconds: is anybody owed anything? */
  tickTitles() {
    if (this.tick % (10 * TICK)) return; const now = Date.now(), L = [...this.players.values()].filter(p => !p.bot && !p.wiped).map(p => p.hostCh || p.ch), T = this.titles.strongest; if (T.now) { if (L.some(c => c.id === T.now.id)) T.now.seen = now; else if (now - T.now.seen > LAPSE) this.vacate('strongest', 'has not been seen in two weeks'); } if (!T.now) { const c = L.filter(c => this.topGrade(c) && !this.barred(c)).sort((a, b) => b.lvl - a.lvl)[0]; if (c) this.crown('strongest', c, T.hist.length ? 'claimed' : 'first'); }
    for (const k in RECORDS) { const { stat, min } = RECORDS[k], R = this.titles[k]; let b = null; for (const c of L) if (!this.barred(c) && (c.stats?.[stat] || 0) >= min && (!b || c.stats[stat] > b.stats[stat])) b = c; if (!b) continue; if (R.now?.id === b.id) R.now.v = b.stats[stat]; else if (!R.now || b.stats[stat] > R.now.v) this.crown(k, b, 'record'); }
  },
  titlesOf(id) { const o = [], T = this.titles; if (T.strongest.now?.id === id) o.push(this.titleWord('strongest')[0]); if (T.strongest.hist[0]?.id === id) o.push(this.titleWord('first')[0]); for (const k in RECORDS) if (T[k].now?.id === id) o.push(this.titleWord(k)[0]); return o; },
  sendTitles(p) { const T = this.titles, H = q => ({ n: q.n, at: q.at, to: q.to, how: q.how, from: q.from, end: q.end }); p.send({ t: 'titles', L: [['strongest', T.strongest.now?.n, T.strongest.now?.v, T.strongest.hist.slice(0, 1).concat(T.strongest.hist.slice(1).slice(-24)).map(H)], ['first', T.strongest.hist[0]?.n, 0, []], ...Object.keys(RECORDS).map(k => [k, T[k].now?.n, T[k].now?.v, T[k].hist.slice(-12).map(H)])].map(([k, n, v, h]) => ({ k, w: this.titleWord(k), n: n || null, v: v || 0, h })) }); },
};
