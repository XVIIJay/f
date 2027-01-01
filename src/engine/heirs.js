// A place somebody left does not stay empty. Whoever comes does the same work at the same hours: stands there, teaches, spars, answers the same calls.
// They are somebody else in every other way: their own name, face, clothes of the same house, technique and opinions, and they know whose place it was.
import { TS } from './world.js'; import { Rng } from './util.js'; import { TICK } from './rules.js'; import { NAMED } from './fame.js'; import { mk, randomAppearance, SKINS } from './appearance.js';
/** How long a place stays empty (minutes), how much of whoever had it the next one is, and how many a place has seen before everybody stops counting. */
export const HEIR = { wait: [5, 9], tier: .78, lvl: .86, look: 5 * TICK, out: 470, rel: 40, grudge: -25 };
const OUTFIT = ['jk', 'jkC', 'jkC2', 'top', 'topC', 'topC2', 'pt', 'ptC', 'sh', 'shC'], LINES = {
  guardian: { any: ['{was} stood here before me. I was told when to come and where to stand. The rest I am still learning.', 'I am {me}. Not {was}. You would be surprised how often I have to say it.', 'Somebody has to do this. This month that is me.'], friend: ['You talk to me as if I were me. Most of them still look past my shoulder.'], met: 'You knew {was}, I think. I can tell by the way you stopped. I am sorry. I am only {me}.', who: 'I have the keys, the timetable and half of the notes. {was} had everything else. I do not pretend otherwise.', me: 'They went down a list until somebody said yes. I said yes. My technique is my own, so do not expect the same tricks.', say: 'This was {was}\'s work. Now it is mine.' },
  rogue: { any: ['{was} is gone. The work is not. You can talk to me.', 'The name is {me}. Same corner, same hours, better manners.', 'An empty place costs everybody money. So I am here.'], friend: ['You are all right. {was} never mentioned that.'], met: 'You came for {was}. Everybody does, the first time. Sit down, I do not bite.', who: 'Good business, bad end. I kept the customers and changed the locks.', me: 'I do things my own way. What you have heard about {was} does not count for me, in either direction.', say: '{was} sent nobody. I am here for myself.' },
  spirit: { any: ['(It stands where {was} used to stand. It has the place right, and nothing else.)', 'This place was warm when I found it. Now it is mine.', '(It looks at you as if it were trying to remember something that happened to somebody else.)'], friend: ['You smell of the one who was here. I have decided that I like it.'], met: '(It knows what you are looking for, and it is not that.)', who: 'Fear of a place does not die because one of us does. It only needs somebody else to wear it.', me: 'I was something small, under something large. Then there was room.', say: 'It was hungry here before me. It still is.' } };
export const heirs = {
  rootOf: N => N?.heirOf || N?.id,
  /** Who does this person's work now: they themselves, whoever came after them, or nobody yet. */
  holder(id) { const h = this.passed?.[id]; return h ? h.h?.in ? this.npcDef[`${id}~${h.h.g}`] || null : null : this.npcDef[id] || null; },
  heirDue(by) { return { s: Math.random() * 1e9 | 0, in: 0, due: Date.now() + (HEIR.wait[0] + Math.random() * (HEIR.wait[1] - HEIR.wait[0])) * 6e4, by: by?.kind === 'p' ? by.ch.id : '' }; },
  /** The same person every time it is asked, whatever happened to the server in between. */
  heirDef(root, h) {
    const O = this.pack.npcs.find(n => n.id === root), K = this.pack.heirs || {}, H = K[root] || {}, side = this.sideOf(O.faction) || 'rogue', r = new Rng(h.s + h.g * 977), F = h.g === 1 && H.name ? H : null, spirit = side === 'spirit', id = `${root}~${h.g}`, taken = new Set(this.pack.npcs.map(n => n.name).concat(Object.values(K).map(q => q.name)));
    let name = F?.name; for (let i = 0; i < 30 && (!name || !F && taken.has(name)); i++) { const M = K.names || {}; name = spirit ? r.pick(M.spirit || ['What Came After']) : `${r.pick(M.given || ['Ren'])} ${r.pick(M.family || ['Mori'])}`; }
    const T = this.pack.techniques, kin = spirit ? 'spirit' : side, pool = Object.keys(T).filter(k => k !== O.tech && !T[k].ruinous && !T[k].hands && T[k].rar < 2 && T[k].paths.includes(kin)), tech = F ? F.tech : pool.length ? r.pick(pool) : undefined;
    let app = F?.app; if (!app) { app = randomAppearance(r, spirit); if (!spirit) { const from = H.app || O.app; for (const k of OUTFIT) if (from[k] !== undefined && !(from.curse && /^(jk|top|pt|sh)$/.test(k) && !from[k])) app[k] = from[k]; for (const k of ['hat', 'fw', 'bk', 'gl']) app[k] = 0; if (app.hairC === O.app.hairC) app.hairC = O.app.hairC === '#17161d' ? '#6b4a35' : '#17161d'; if (app.skin === O.app.skin) app.skin = SKINS[(SKINS.indexOf(app.skin) + 2) % SKINS.length]; } } app = mk(app);
    const say = s => s.replaceAll('{was}', O.name).replaceAll('{me}', name), L = LINES[side], G = F?.greet, greet = { any: (G || L.any).map(say), friend: (F?.friend ? [F.friend] : L.friend).map(say) }, topics = { [`About ${O.name}`]: say(F?.who || L.who), 'About you': say(F?.me || L.me) };
    return { id, heirOf: root, gen: h.g, name, title: F?.title || H.post || O.title, faction: O.faction, tier: Math.max(NAMED.tier + .1, O.tier * HEIR.tier + r.next() * .4), lvl: Math.max(14, Math.round(O.lvl * HEIR.lvl)), app, tech, weapon: F ? F.weapon : tech ? undefined : O.weapon, un: tech ? undefined : O.un, physical: F?.physical, sched: O.sched, act: O.act, greet, met: say(F?.met || L.met), say: say(F?.say || L.say), topics, teach: O.teach && { ...O.teach, text: say(F?.teach || 'I teach it the way I learnt it, which is not the way you would have heard it here before. Watch my feet.') }, spar: O.spar || (O.noSpar ? { lvl: Math.max(12, O.lvl - 22) } : undefined), likes: F?.likes };
  },
  /** Places that are empty, and for how long. */
  tickHeirs() { const P = this.passed; for (const id in P) { const N = this.npcDef[id]; if (!N) continue; const h = P[id].h ||= { g: 1, ...this.heirDue(null) }; if (h.in || Date.now() < h.due) continue; this.seatHeir(id); } },
  /** They come from somewhere. If somebody is standing there, they walk up the street; into a room, they wait until nobody is looking. */
  seatHeir(id, quiet) {
    const P = this.passed[id], h = P.h; if (!h) return null; const N = this.npcDef[`${id}~${h.g}`] = this.heirDef(id, h), m = this.mark(N.sched[0][1]); if (!quiet && this.zones[m.zone].indoor && this.playerNear(m.zone, m.x, m.y, 430)) { delete this.npcDef[N.id]; return null; }
    for (const e of this.ents.values()) if (e.def?.id === N.id) e.gone = 1; this.placeNpc(N); const e = [...this.ents.values()].filter(q => q.def === N).pop(); if (!e) return null; h.in = 1; this.soulsDirty = 1; if (quiet) return e;
    if (this.playerNear(e.zone, e.x, e.y, 430)) { const z = this.zones[e.zone]; for (let k = 0; k < 24; k++) { const a = k * 2.399, q = z.freeNear((e.x + Math.cos(a) * HEIR.out) / TS | 0, (e.y + Math.sin(a) * HEIR.out) / TS | 0, 5); if (!this.playerNear(e.zone, q.x, q.y, 430) && !z.solid(q.x, q.y) && this.offRoad(z, q.x, q.y)) { e.x = q.x; e.y = q.y; break; } } }
    this.broadcast({ t: 'news', k: 'raid', h: 'Somebody new', text: h.g > 1 && h.was ? `${N.name} has taken over from ${h.was}. ${P.n}'s old place has not been lucky` : `${N.name} has taken ${P.n}'s place` }); this.tellHeirs(); return e;
  },
  /** One of those is dead too. The place is empty again. */
  heirFell(N, e, by) { const P = this.passed[N.heirOf], h = P?.h; if (!h?.in || N.gen !== h.g) return false; P.h = { ...this.heirDue(by), g: h.g + 1, was: N.name }; for (const t of [...(this.tombs || [])]) if (t.id.startsWith(`n${N.heirOf}~`)) { const s = this.ents.get(t.eid); if (s) s.gone = 1; this.tombs.splice(this.tombs.indexOf(t), 1); } delete this.npcDef[N.id]; return true; },
  /** Nobody is standing in for them any more, because they are back. */
  heirGoes(id) { const h = this.passed?.[id]?.h; if (!h) return; for (const e of this.ents.values()) if (e.def?.heirOf === id || String(e.responder || '').startsWith(id + '~')) e.gone = 1; for (const t of [...(this.tombs || [])]) if (t.id.startsWith(`n${id}~`)) { const s = this.ents.get(t.eid); if (s) s.gone = 1; this.tombs.splice(this.tombs.indexOf(t), 1); } delete this.npcDef[`${id}~${h.g}`]; },
  /** A spot somebody kept is free for the next one. */
  freePost(e) { for (const z in this.posts || {}) this.posts[z] = this.posts[z].filter(o => o.id !== e.id); },
  /** What they say to whoever made the vacancy, and to whoever misses the one before. */
  heirLine(p, N) {
    const c = p.ch, h = this.passed?.[N.heirOf]?.h, new_ = !c.seen?.[N.id]; if (h?.by && h.by === c.id) { if (new_) this.rel(p, N.id, HEIR.grudge); if ((c.rel[N.id] || 0) < 20) return ['I know why this place was free. So do you. Say what you want and go.', 'You have some nerve, standing exactly there.']; } return new_ && (c.rel?.[N.heirOf] || 0) >= HEIR.rel ? [N.met] : null;
  },
  /** For the page that lists people: who is dead, and who is there instead. */
  heirList() { const L = []; for (const id in this.passed || {}) { const N = this.passed[id].h?.in && this.npcDef[`${id}~${this.passed[id].h.g}`]; L.push({ of: id, ...(N ? { id: N.id, name: N.name, title: N.title, app: N.app } : {}) }); } return { t: 'heirs', L }; },
  tellHeirs(p) { if (p) return p.hostSend(this.heirList()); const m = this.heirList(); for (const q of this.players.values()) q.hostSend(m); },
  /** Those who came and went do not stay in anybody's book for ever. */
  forgetHeirs(c) { for (const b of [c.rel, c.seen, c.giftDay, c.taught]) for (const k in b || {}) if (k.includes('~') && !this.npcDef[k]) delete b[k]; for (const k in c.heard || {}) if (k.includes('~') && !Object.keys(this.npcDef).some(i => i.includes('~') && k.startsWith(i))) delete c.heard[k]; },
};

