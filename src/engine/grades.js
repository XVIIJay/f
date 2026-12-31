// Moving up a grade. The work earns you the right to be looked at; the assessment decides. It is set wherever you are standing:
// two or three pieces of ordinary work done against a clock, and at the end one opponent of the grade you are asking for.
// What you do to yourself and to the people you were meant to protect comes off your mark. Only the living are assessed.
import { TICK, ranksOf, NODE, ENERGY, VOWS, hollowNode } from './rules.js'; import { clamp, dist } from './util.js';
import { TS } from './world.js';
/** What is asked for each step up, easiest first. [kind, how many or how long, something extra] */
export const PARTS = [[['clear', 4], ['duel', 1]], [['free', 3], ['duel', 1]], [['clear', 6], ['hold', 22], ['duel', 1]], [['free', 4], ['clear', 5, { up: 1 }], ['duel', 1]], [['hold', 30], ['free', 4], ['duel', 1]], [['clear', 3, { elite: 1 }], ['hold', 38], ['duel', 1]]];
const SAY = { clear: n => `Exorcise ${n} spirits`, free: n => `Get ${n} people out alive`, hold: n => `Hold the place for ${n} seconds`, duel: () => 'Put down the one waiting at the end' }, LEVELS = [7, 12, 18, 26, 35, 45], AGAIN = 60 * TICK;
export const partsOf = r => (PARTS[r] || []).map(([k, n]) => SAY[k](n));
export const letterOf = m => m >= 88 ? 'S' : m >= 74 ? 'A' : m >= 55 ? 'B' : 'C';
export const limitOf = r => 100 + (PARTS[r] || []).reduce((a, [k, n]) => a + (k === 'hold' ? n + 45 : k === 'duel' ? 110 : 40 + n * 12), 0);
/** Whoever is on your side is not somebody you are sent after. */
export const ownKind = (c, M) => c.path === 'guardian' && M?.faction === 'society';
/** Everything that is made of energy. */
export const SEALED = ['ctrl', 'reinf', 'tech', 'barrier', 'rct', 'domain'];
export const grades = {
  examOf(p) { const c = p.ch; for (const id in c.quests) if (this.questDef[id]?.exam) return id; return null; },
  /** Everything the grade page needs, for the living. The nearest board is looked up now and then, not every time. */
  gradeInfo(p) {
    const c = p.ch; if (c.path !== 'guardian' || p.hostCh) return null; const R = ranksOf(this.pack, c); if (c.rank >= R.length - 1) return { top: 1, marks: c.marks || {} }; if (!p.brd || p.brd.t < this.tick - 150 || p.brd.z !== p.zone) { let b = null, bd = 1e12; for (const e of this.ents.values()) if (e.ob === 'board' && !e.gone) { const d = e.zone === p.zone ? dist(e, p) : 9e4 + (e.zone === 'world' ? 0 : 1e5); if (d < bd) { bd = d; b = e; } } p.brd = { t: this.tick, z: p.zone, at: b && { zone: b.zone, x: Math.round(b.x), y: Math.round(b.y) } }; }
    return { to: R[c.rank + 1], lv: this.rankLvl(c.rank), cap: c.rank >= this.capRank(c) ? 1 : 0, parts: partsOf(c.rank), sec: limitOf(c.rank), at: p.brd.at, on: this.examOf(p) ? 1 : 0, wait: Math.max(0, Math.ceil(((p.examCd || 0) - this.tick) / TICK)), marks: c.marks || {} };
  },
  /** Somewhere open, a short walk from the last part. */
  examSpot(q) { return { ...this.spotFor(q, [210, 360]) }; },
  assess(p) {
    const c = p.ch, no = s => { this.toast(p, s, 'bad'); }; if (!c.exam || p.hostCh || this.examOf(p)) return; if (p.examCd > this.tick) return no(`The assessor needs ${Math.ceil((p.examCd - this.tick) / TICK)} more seconds.`); if (p.down || p.dead || p.duel) return no('Not like this.'); if (p.zone !== 'world') return no('Assessments are held outdoors. Step outside and ask again.'); if (this.threatOf(p)) return no('Nobody will assess you while you are wanted.');
    const r = c.rank, R = ranksOf(this.pack, c), id = `exam_${r}_${this.tick}_${c.id}`; let from = p; const steps = PARTS[r].map(([k, n, o]) => { const at = this.examSpot(from); from = at; return { t: 'x' + k, at, n: k === 'hold' ? undefined : n, sec: k === 'hold' ? n : undefined, text: SAY[k](n), mob: this.examMob(p, k === 'duel').id, ...o }; });
    const Q = { id, name: `Assessment: ${R[r + 1]}`, exam: 1, board: 1, giver: '', lvl: c.lvl, steps, reward: {} }; this.questDef[id] = Q; (c.boardQ ||= {})[id] = Q; this.startQuest(p, id); Object.assign(c.quests[id], { until: this.tick + limitOf(r) * TICK, dmg: 0, lost: 0 }); p.xhp = p.hp; p.send({ t: 'exam', k: 'start', g: R[r + 1], parts: partsOf(r), sec: limitOf(r) }); this.sheetDirty(p);
  },
  /** Spirits only. What a sorcerer is measured against is never a person. */
  examMob(p, last) { const lv = last ? Math.max(LEVELS[p.ch.rank] || 48, p.lvl) : p.lvl, L = this.pack.mobs.filter(m => !m.summon && !m.boss && !m.overwhelm && !m.human && m.lvl <= lv + 4).sort((a, b) => b.lvl - a.lvl); return (last ? L[0] : L[Math.random() * Math.min(4, L.length) | 0]) || this.pack.mobs[0]; },
  tickExam(p) {
    const c = p.ch, id = this.examOf(p); /* good news waits until nobody is swinging at you */ if (p.tellGrade && !id && !(p.combatT > this.tick - 100)) { p.tellGrade = 0; if (c.exam && c.path === 'guardian' && !p.hostCh) p.send({ t: 'exam', k: 'ready', g: ranksOf(this.pack, c)[c.rank + 1], parts: partsOf(c.rank), sec: limitOf(c.rank) }); } if (!id) return; const Q = this.questDef[id], q = c.quests[id], T = this.tick, s = Q.steps[q.i]; if (!s) return; if (p.hp < p.xhp) q.dmg = (q.dmg || 0) + (p.xhp - p.hp) / p.maxHp; p.xhp = p.hp; const left = Math.max(0, Math.ceil((q.until - T) / TICK)); if (left !== q.left) { q.left = left; this.sheetDirty(p); } if (T > q.until) return this.failExam(p, 'Out of time.');
    const d = p.zone === 'world' ? dist(p, s.at) : 1e9, here = () => { let n = 0; for (const e of this.ents.values()) if (e.askQ === id && e.askS === q.i && e.kind === 'm' && !e.dead && !e.gone) n++; return n; }, put = (n, o = {}) => { for (let i = 0; i < n; i++) { const a = i * 1.7 + T * .1, f = this.zones.world.freeNear((s.at.x + Math.cos(a) * (o.far || 58)) / TS | 0, (s.at.y + Math.sin(a) * (o.far || 58) * .76) / TS | 0, 6), e = this.spawnMob(s.mob, 'world', f.x, f.y, { lvl: Math.max(1, p.lvl + (s.up || 0) - (o.weak || 0)), elite: s.elite, ...o.e }); if (!e) continue; e.askQ = id; e.askS = q.i; e.evt = 1; this.setOn(e, p); e.hunter = 0; if (o.f) o.f(e); } };
    if (d > 340) return; if (s.t === 'xclear') { const w = s.n - (q.n || 0) - here(); if (w > 0 && !(q.sq > T)) { q.sq = T + 150; put(Math.min(4, w)); } }
    else if (s.t === 'xfree') {
      if (!q.civ) { q.civ = []; for (let i = 0; i < s.n; i++) { const e = this.spawnCiv('world', s.at.x + (i - s.n / 2) * 26, s.at.y + (i & 1) * 20, { trapped: 1, evt: 1 }); e.askC = id; q.civ.push(e.id); } put(2 + (c.rank > 2 ? 1 : 0), { weak: 1 }); }
      q.civ = q.civ.filter(k => { const e = this.ents.get(k); if (!e || e.dead || e.gone && e.trapped) { q.lost = (q.lost || 0) + 1; this.toast(p, 'One of them did not make it.', 'bad'); return false; } if (e.trapped) return true; q.n = (q.n || 0) + 1; this.sheetDirty(p); return false; }); if (!q.civ.length) { q.civ = null; q.n ? this.advance(p, id) : this.failExam(p, 'Nobody was left to save.'); }
    } else if (s.t === 'xhold') { q.st ||= { t: 0 }; if (d < 190) q.st.t += 1; if (here() < 4 && !(q.sq > T)) { q.sq = T + 40; put(1, { far: 140, weak: 1, e: { life: 1500 } }); } const n = Math.floor(q.st.t * 15 / TICK); if (n !== q.n) { q.n = n; this.sheetDirty(p); } if (n >= s.sec) this.advance(p, id); }
    else if (s.t === 'xduel' && !here() && !(q.dq > T)) { q.dq = T + 90; const M = this.mobs[s.mob]; put(1, { far: 40, e: { lvl: Math.max(LEVELS[c.rank] || 48, p.lvl), elite: 1, name: `${ranksOf(this.pack, c)[c.rank + 1]}: ${M.name}` }, f: e => { e.maxHp = Math.round(e.maxHp * (.8 + c.rank * .09)); e.hp = e.maxHp; this.fx(e, { e: 'entrance', x: e.x, y: e.y, n: e.name, s: 'The last part', c: '#c9a0ff' }, 700); } }); }
  },
  /** Something set for an assessment has been put down. */
  examKill(p, id, q, s, e) { if (s.t !== 'xclear' && s.t !== 'xduel' || e.askS !== q.i) return; q.n = (q.n || 0) + 1; this.sheetDirty(p); if (q.n >= s.n) this.advance(p, id); },
  /** Every part done. Time, blood and other people's lives make the mark; the grade itself is yours either way. */
  endExam(p, id) {
    const c = p.ch, q = c.quests[id], r = c.rank, all = limitOf(r) * TICK, used = 1 - Math.max(0, q.until - this.tick) / all, mark = Math.round(clamp(100 - Math.min(45, (q.dmg || 0) * 30) - (q.lost || 0) * 12 - Math.max(0, used - .4) * 45, 10, 100)), L = letterOf(mark), G = ranksOf(this.pack, c)[r + 1]; this.clearExam(p, id); (c.marks ||= {})[r + 1] = L; this.passExam(p); const pay = { S: { sp: 1, money: 400 + c.lvl * 90 }, A: { money: 250 + c.lvl * 60 }, B: { money: 100 + c.lvl * 30 }, C: {} }[L]; this.gain(p, { ...pay, rep: { society: 3 } }); this.count(p, 'assessed');
    p.send({ t: 'exam', k: 'pass', g: G, L, mark, hurt: Math.round((q.dmg || 0) * 100), lost: q.lost || 0, left: Math.max(0, Math.ceil((q.until - this.tick) / TICK)), sp: 2 + (pay.sp || 0), money: pay.money || 0 }); p.mustSave = 1;
  },
  failExam(p, why) { const id = this.examOf(p); if (!id) return; const Q = this.questDef[id]; this.clearExam(p, id); p.examCd = this.tick + AGAIN; p.send({ t: 'exam', k: 'fail', why, g: Q.name.replace(/^[^:]*: /, ''), sec: AGAIN / TICK }); },
  clearExam(p, id) { const c = p.ch; delete c.quests[id]; delete this.questDef[id]; if (c.boardQ) delete c.boardQ[id]; for (const e of this.ents.values()) { if (e.askQ === id && !e.dead) e.gone = 1; if (e.askC === id && e.trapped) e.gone = 1; } if (c.track === id) c.track = Object.keys(c.quests)[0] || null; this.sheetDirty(p); },
  /** Born without energy: nothing that needs any can stay, however it got there. What it cost is given back. */
  hollow(c) {
    let back = 0; for (const id in c.nodes) { const n = NODE[id]; if (id.startsWith('tech.') || n && (SEALED.includes(n.br) || hollowNode(n))) { back += n?.cost || 1; delete c.nodes[id]; } } if (back) c.sp += back; /* what it has no use for goes into the body: half straight away, the rest as points to spend. What practice added was only ever worth half. */ for (const a of ENERGY) if (c.attr[a] > 0) { const t = c.trained?.[a] || 0, h = Math.ceil(c.attr[a] * .5); c.attr[{ output: 'might', reserve: 'vigor', control: 'agility' }[a]] += h; c.ap = (c.ap || 0) + Math.max(0, Math.round(c.attr[a] - h - t * .5)); c.attr[a] = 0; if (c.trained) c.trained[a] = 0; if (c.ax) c.ax[a] = 0; } if (c.vows?.some(v => VOWS[v]?.en)) { c.inv.veilstone = (c.inv.veilstone || 0) + c.vows.filter(v => VOWS[v]?.en).length; c.vows = c.vows.filter(v => !VOWS[v]?.en); } if (c.tech) c.tech = null; if (c.nature) c.nature = 0; if (c.bar?.some(Boolean)) c.bar = c.bar.map(() => null);
  },
  /** The clock in a saved assessment means nothing in another session. It can simply be asked for again. */
  staleExam(c) { for (const id in c.quests) if (id.startsWith('exam_')) { delete c.quests[id]; if (c.boardQ) delete c.boardQ[id]; if (c.track === id) c.track = null; } },
};
