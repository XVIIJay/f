// Authoritative simulation. Runs in Node for multiplayer and in the browser for solo play.
// Clients only send intentions; every number that matters is decided here.
import * as D from './data.js';
import { MAP, REGIONS, PIT, SPAWN, TS, solidAt, regionAt, moveBox } from './map.js';
import { CAST, HIGH } from './abilities.js';

export const TICK = 1 / 30;
const { STATUS, WEAPONS, ENEMIES, ITEMS, NODES, TREES, QUESTS, ABILITIES } = D;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const ang = (a, b) => Math.atan2(b.y - a.y, b.x - a.x);
const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));
const own = (o, k) => typeof k === 'string' && Object.hasOwn(o, k);
const ARMS = ['larm', 'rarm'], LEGS = ['lleg', 'rleg'], LIMBS = [...ARMS, ...LEGS];
const newParts = () => Object.fromEntries(Object.keys(D.PARTS).map(k => [k, 100]));
const REP_OF = { warden: 'warden', wrecker: 'wrecker', tideling: 'tide' };
const cleanName = s => String(s || '').replace(/[^\p{L}\p{N} '\-]/gu, '').replace(/\s+/g, ' ').trim().slice(0, 16);

export function newProfile(o = {}) {
  const bg = own(D.BACKGROUNDS, o.bg) ? o.bg : 'orphan', trait = own(D.TRAITS, o.trait) ? o.trait : 'none';
  const a0 = clamp(o.answers?.[0] | 0, 0, 2), a1 = clamp(o.answers?.[1] | 0, 0, 1), calling = trait === 'dry' ? null : D.AWAKEN[a0][a1];
  const look = {}, house = own(D.HOUSES, o.house) ? o.house : 'none'; for (const k in D.LOOK) look[k] = clamp(o.look?.[k] | 0, 0, D.LOOK[k][1] - 1);
  const b = D.BACKGROUNDS[bg], p = {
    v: 1, name: cleanName(o.name) || 'Nameless', look, bg, trait, calling, house, heir: false, path: null, rank: 0, level: 1, xp: 0, ap: 4, sp: house === 'none' ? 2 : 1,
    stats: Object.fromEntries(Object.keys(D.STATS).map(k => [k, 5])), nodes: {}, mastery: {}, eq: { weapon: null, coat: null, charm: null },
    inv: { bandage: 2, broth: 2 }, coin: 20, active: {}, done: {}, rep: { warden: 0, wrecker: 0, tide: 0, ...b.rep },
    bar: calling ? [D.CALLINGS[calling].start] : [], counts: { quests: 0, perfect: 0, whitecap: 0, bosses: 0, kills: 0 },
    parts: newParts(), lost: {}, pros: {}, oath: null, trial: false, elo: 1000, crew: null, used: {}, bounty: null, hp: null, x: SPAWN.quay[0] * TS + 8, y: SPAWN.quay[1] * TS + 8 };
  p.inv[b.item] = (p.inv[b.item] || 0) + 1; if (ITEMS[b.item].type === 'weapon') p.eq.weapon = b.item;
  return p;
}
// Rejects or repairs damaged saves instead of letting them poison the world.
export function repairProfile(p) {
  if (!p || typeof p !== 'object' || p.v !== 1 || typeof p.name !== 'string') return null;
  const base = newProfile({ name: p.name, bg: p.bg, trait: p.trait });
  const num = (v, d, a = 0, b = 1e9) => Number.isFinite(v) ? clamp(v, a, b) : d, out = { ...base, ...p, name: cleanName(p.name) || 'Nameless' };
  for (const k of ['stats', 'rep', 'counts', 'parts', 'look']) { out[k] = { ...base[k] }; for (const j in base[k]) out[k][j] = num(p[k]?.[j], base[k][j], -100); }
  for (const k of ['nodes', 'mastery', 'inv', 'active', 'done', 'lost', 'pros', 'used', 'eq']) out[k] = p[k] && typeof p[k] === 'object' ? p[k] : base[k];
  out.inv = Object.fromEntries(Object.entries(out.inv).filter(([k, v]) => own(ITEMS, k) && Number.isInteger(v) && v > 0));
  out.nodes = Object.fromEntries(Object.entries(out.nodes).filter(([k]) => own(NODES, k)));
  out.active = Object.fromEntries(Object.entries(out.active).filter(([k, v]) => own(QUESTS, k) && Array.isArray(v)));
  for (const s of ['weapon', 'coat', 'charm']) if (!out.inv[out.eq[s]]) out.eq = { ...out.eq, [s]: null };
  out.level = num(p.level, 1, 1, D.MAX_LEVEL) | 0; out.rank = num(p.rank, 0, 0, 4) | 0; for (const k of ['xp', 'ap', 'sp', 'coin']) out[k] = num(p[k], base[k]) | 0;
  if (out.calling !== null && !own(D.CALLINGS, out.calling)) out.calling = base.calling;
  if (!own(D.HOUSES, out.house)) out.house = 'none'; out.heir = !!out.heir; for (const k in out.look) out.look[k] = clamp(out.look[k] | 0, 0, D.LOOK[k][1] - 1);
  if (out.path && !own(D.PATHS, out.path)) out.path = null;
  if (out.oath && !own(D.OATHS, out.oath.id)) out.oath = null;
  out.bar = (Array.isArray(p.bar) ? p.bar : base.bar).filter(k => own(ABILITIES, k)).slice(0, 5);
  if (!Number.isFinite(p.x) || !Number.isFinite(p.y) || solidAt(p.x, p.y)) { out.x = base.x; out.y = base.y; }
  return out;
}

export class World {
  constructor({ rand = Math.random, crews = {} } = {}) {
    this.rand = rand; this.nid = 1; this.time = 60; this.ents = new Map(); this.projs = []; this.zones = []; this.evs = []; this.crews = crews; this.weather = 'clear'; this.weatherT = 90; this.respawns = []; this.pvpLog = new Map();
    for (const s of MAP.spawns) for (let i = 0; i < s.count; i++) this.spawnCamp(s);
    for (const [k, n] of Object.entries(D.NPCS)) this.add({ kind: 'n', npc: k, name: n.name, look: n.look, art: n.sign ? 'board' : n.art || 'man', x: n.x * TS + 8, y: n.y * TS + 8, hp: 1, lv: 0 });
  }
  add(e) { e.id = this.nid++; e.aim ??= Math.PI / 2; e.rad ??= 7; e.status ??= {}; e.hist = []; e.ver = 1; e.kx = 0; e.ky = 0; e.stun = 0; this.ents.set(e.id, e); return e; }
  get night() { return (this.time / 600) % 1 > .55; }
  players() { const o = []; for (const e of this.ents.values()) if (e.kind === 'p') o.push(e); return o; }

  // ---------------------------------------------------------------- spawning
  spawnCamp(s) {
    let x = s.x, y = s.y; for (let i = 0; i < 40; i++) { const a = this.rand() * 6.28, d = this.rand() * s.rad; x = s.x + Math.cos(a) * d; y = s.y + Math.sin(a) * d; if (!solidAt(x, y) && !solidAt(x + 6, y) && !solidAt(x - 6, y) && !solidAt(x, y + 5) && !solidAt(x, y - 5)) break; }
    return this.spawnEnemy(s.type, x, y, { camp: s });
  }
  spawnEnemy(type, x, y, o = {}) {
    const d = ENEMIES[type], k = o.scale || 0, T = !d.boss ? D.TUNE.mob : d.scale ? D.TUNE.examiner : D.TUNE.boss, hp = Math.round(d.hp * T.hp * (1 + k * .7));
    return this.add({ kind: 'e', type, name: d.name, art: d.art, look: d.look, weapon: d.weapon, boss: d.boss, lv: d.lv + k * 5, x, y, home: { x, y }, hp, maxhp: hp, gd: hp * .22 + 20, maxgd: hp * .22 + 20, basehp: hp, dmgK: T.dmg * (1 + k * .3), parts: d.parts ? newParts() : null, lost: {}, rad: d.art === 'train' ? 26 : d.boss && d.art !== 'man' ? 15 : type === 'brute' ? 10 : 7, cd: 1, phase: 0, mem: [], by: new Map(), wander: 0, ...o });
  }
  spawnLure(p, dur) { this.add({ kind: 's', name: p.name, art: 'lure', owner: p.id, x: p.x, y: p.y, hp: 60 + p.prof.stats.output * 5, maxhp: 60 + p.prof.stats.output * 5, lv: p.prof.level, life: dur }); }

  // ---------------------------------------------------------------- players
  addPlayer(prof) {
    const p = this.add({ kind: 'p', prof, name: prof.name, x: prof.x, y: prof.y, inq: [], ack: 0, keys: {}, cds: {}, combo: 0, comboT: 0, blockT: 9, blockGap: 9, gdT: 0, stT: 0, out: [], known: new Map(), party: null, safeT: 3, lag: 0, dirty: true, act: null, reinf: false, mendT: 0, buckets: 40 });
    this.derive(p); p.hp = prof.hp > 0 ? Math.min(prof.hp, p.d.maxhp) : p.d.maxhp; p.st = p.d.maxst; p.br = p.d.maxbr; p.gd = p.d.maxgd; return p;
  }
  removePlayer(id) { const p = this.ents.get(id); if (!p || p.kind !== 'p') return; if (p.duel) this.endDuel(p, this.ents.get(p.duel)); this.leaveParty(p); for (const e of this.ents.values()) if (e.only === id) this.ents.delete(e.id); this.ents.delete(id); }
  saveOf(p) { const s = p.prof; s.x = p.x; s.y = p.y; s.hp = p.dead ? 0 : p.hp; return s; }
  weaponOf(p) {
    const it = ITEMS[p.prof.eq.weapon]; if (!it) return { set: WEAPONS.fists, kind: 'fists', pow: 1 };
    const arms = ARMS.filter(a => !p.prof.lost[a] || p.prof.pros[a]).length + (p.prof.nodes.t3 && this.pathOk(p, 't3') ? 1 : 0);
    return arms < WEAPONS[it.w].hands ? { set: WEAPONS.fists, kind: 'fists', pow: 1 } : { set: WEAPONS[it.w], kind: it.w, pow: it.pow, it };
  }
  pathOk(p, id) { return NODES[id] && (TREES[NODES[id].tree].path || p.prof.path) === p.prof.path; }
  // Recomputes every derived number from the save. Status mods are applied live through mod().
  derive(p) {
    const s = p.prof, S = s.stats, f = {}, put = o => { for (const k in o) f[k] = (f[k] || 0) + o[k]; }, w = this.weaponOf(p);
    for (const id in s.nodes) { const t = TREES[NODES[id].tree]; if (t.weapon && t.weapon !== w.kind) continue; if (t.path && t.path !== s.path) continue; if (t.house && t.house !== s.house) continue; if (t.brine && s.trait === 'dry') continue; put(NODES[id].fx); }
    put(D.TRAITS[s.trait].fx); put(D.HOUSES[s.house].fx); for (const k of ['coat', 'charm']) if (ITEMS[s.eq[k]]) put(ITEMS[s.eq[k]].fx);
    if (s.oath) put(D.OATHS[s.oath.id].fx);
    const inj = (l, sev, hurt, lost) => l.reduce((a, k) => a + (s.lost[k] ? (s.pros[k] ? hurt : lost) : s.parts[k] < 35 ? sev : s.parts[k] < 70 ? hurt : 0), 0);
    f.lightSpd = (f.lightSpd || 0) - inj(ARMS, .15, .05, .12); f.legHurt = inj(LEGS, .16, .06, .3);
    f.guardMax = (f.guardMax || 0) - inj(ARMS, .15, .06, .3);
    const dry = s.trait === 'dry';
    f.maxhp = Math.round((90 + S.durability * 7 + s.level * 6) * (1 + (f.hp || 0))); f.maxst = Math.round((80 + S.stamina * 5) * (1 + (f.stam || 0)));
    f.maxbr = dry ? 0 : Math.round((50 + S.reserves * 7) * (1 + (f.brineMax || 0))); f.maxgd = Math.round((40 + S.durability * 3) * (1 + (f.guardMax || 0)));
    f.speedB = 78 * (1 + .22 * S.agility / (S.agility + 30) + (f.speed || 0)) * (1 - f.legHurt); f.resistB = S.durability * .5 / (S.durability + 60) + (f.resist || 0); f.effB = clamp(1 - S.efficiency / (S.efficiency + 70) + (f.cost || 0), .3, 2);
    p.d = f; p.hp = Math.min(p.hp ?? f.maxhp, f.maxhp); p.weapon = w.kind; p.ver++; p.dirty = true;
  }
  mod(e, k) { let v = 0; for (const s in e.status) { const m = STATUS[s].mods?.[k]; if (m) v += m * (STATUS[s].stack ? e.status[s].n : 1); } return v; }
  maxhp(e) { return e.kind === 'p' ? e.d.maxhp * (1 + this.mod(e, 'hp')) : e.maxhp; }
  reinfOn(p) { return p.reinf && p.d.reinf && p.br > 1; }
  speed(p) {
    if (p.dead || p.stun > 0 || p.status.stun || p.status.root || p.mendT > 0) return 0;
    if (p.act && p.act.k !== 'dodge') return p.d.speedB * .28;
    let v = p.d.speedB * Math.max(.2, 1 + this.mod(p, 'speed') + (this.reinfOn(p) ? p.d.reinfSpeed || 0 : 0));
    if (p.keys.block || p.keys.still) v *= .5; else if (p.keys.sprint && p.st > 1 && !p.status.exhausted && !LEGS.some(l => p.prof.lost[l] && !p.prof.pros[l])) v *= 1.5 + (p.d.sprint || 0);
    const ti = MAP.t[(p.y / TS | 0) * 160 + (p.x / TS | 0)]; return ti === 8 ? v * .7 : v;
  }
  physDmg(p, base) { const w = this.weaponOf(p); return base * w.pow * (1 + p.prof.stats.might * .035 + (p.d.physDmg || 0) + this.mod(p, 'physDmg') + (this.reinfOn(p) ? p.d.reinf + p.prof.stats.output * .006 : 0) + this.fury(p)); }
  fury(p) { return p.d.desperate && p.hp < this.maxhp(p) * .35 ? p.d.desperate : 0; }
  callDmg(p, base) { const o = p.prof.oath && D.OATHS[p.prof.oath.id].night; return base * (1 + p.prof.stats.output * .045 + (p.d.callDmg || 0) + this.mod(p, 'callDmg') + (o ? (this.night ? o : -o) : 0) + this.fury(p)); }
  cost(p, c) { return c * Math.max(.3, p.d.effB + this.mod(p, 'cost')); }
  say(p, t, c) { p.out.push({ t: 'msg', m: t, c }); }
  fx(k, x, y, o) { this.evs.push({ k, x: Math.round(x), y: Math.round(y), ...o }); }

  // ---------------------------------------------------------------- who may hurt whom
  hostile(a, b) {
    if (!a || !b || a === b || b.dead || a.kind === 'n' || b.kind === 'n') return false;
    if (a.kind === 's') a = this.ents.get(a.owner); if (b.kind === 's') { const o = this.ents.get(b.owner); return a?.kind === 'e' || (o && a !== o && this.hostile(a, o)); }
    if (!a) return false;
    if (a.kind === 'p' && b.kind === 'p') {
      if (a.duel === b.id) return true; if (a.duel || b.duel || a.safeT > 0 || b.safeT > 0 || (a.party && a.party === b.party)) return false;
      if (Math.min(a.prof.level, b.prof.level) < 5) return false;
      if (dist(a, PIT) < PIT.r && dist(b, PIT) < PIT.r) return true;
      return !!(a.war && b.war && a.prof.path !== b.prof.path && Math.abs(a.prof.level - b.prof.level) <= 6 && !regionAt(a.x, a.y)?.safe && !regionAt(b.x, b.y)?.safe && (this.pvpLog.get(a.prof.name + '>' + b.prof.name) || 0) < this.time);
    }
    if (a.kind === 'e' && b.kind === 'e') return false;
    const e = a.kind === 'e' ? a : b, p = a.kind === 'p' ? a : b; if (e.only && e.only !== p.id) return false;
    const f = ENEMIES[e.type].fac, path = p.prof.path;
    if (f === 'warden') return path !== 'warden' && (path || p.prof.rep.warden < -20); if (f === 'wrecker') return path !== 'wrecker' || p.prof.rep.wrecker < -20;
    if (f === 'lampboss') return path !== 'warden'; if (f === 'wreckboss') return path !== 'wrecker';
    return true;
  }
  foes(a) { const o = []; for (const e of this.ents.values()) if (this.hostile(a, e) && Math.abs(e.x - a.x) < 420 && Math.abs(e.y - a.y) < 420) o.push(e); return o; }
  facing(a, b, arc, aim = a.aim) { return Math.abs(wrap(ang(a, b) - aim)) <= arc / 2 + Math.atan2(b.rad, Math.max(6, dist(a, b))) * .8; }

  // ---------------------------------------------------------------- status and injuries
  addStatus(e, id, dur, n = 1, by) {
    if (e.dead) return; const S = STATUS[id]; if (id === 'stun') { e.stun = Math.max(e.stun, dur); }
    if (id === 'burn' && this.weather === 'rain') dur *= .5; if (e.type === 'dummy' && dur > 3) dur = 3;
    const c = e.status[id]; e.status[id] = { t: Math.max(dur, c?.t || 0), n: S.stack ? Math.min(S.stack, (c?.n || 0) + n) : 1, by: by?.id };
  }
  cure(e, list) { for (const k of list) delete e.status[k]; }
  partOf(h) { const r = this.rand(); if (h.part && r < .78) return h.part === 'arm' ? ARMS[this.rand() * 2 | 0] : h.part === 'leg' ? LEGS[this.rand() * 2 | 0] : h.part; return 'torso'; }
  hurtPart(e, part, dmg, h) {
    const holder = e.kind === 'p' ? e.prof : e; if (!holder.parts || holder.lost[part]) return;
    const limb = LIMBS.includes(part), before = holder.parts[part]; let loss = dmg / this.maxhp(e) * 100 * (h.sever || 1) * (h.heavy ? 1.15 : .8); if (limb && e.kind === 'p') loss *= 1 - (e.d.limbs || 0);
    let v = before - loss; const nm = D.PARTS[part].toLowerCase();
    // A limb only comes off when it is already severely injured and a heavy or severing blow lands on it.
    if (v <= 0 && limb && before < 35 && (h.heavy || h.sever)) { holder.parts[part] = 0; holder.lost[part] = 1; this.addStatus(e, 'bleed', 14, 4); this.fx('limb', e.x, e.y, { a: e.aim }); if (e.kind === 'p') { this.say(e, `You lost your ${nm}. Find Nell, a prosthetic, or a way to regrow it.`, 'bad'); this.derive(e); } else e.ver++; return; }
    v = holder.parts[part] = Math.max(limb ? 1 : 5, v);
    if (e.kind === 'p' && ((before >= 35 && v < 35) || (before >= 70 && v < 70))) {
      this.say(e, v < 35 ? `Severe injury: ${nm}.` : `Injured: ${nm}.`, 'bad'); if (v < 35) { if (part === 'head') this.addStatus(e, 'dazed', 6); else if (part === 'torso') this.addStatus(e, 'internal', 40); else if (h.heavy) this.addStatus(e, 'fracture', 40); } this.derive(e);
    }
  }
  heal(e, n) { if (e.dead) return; if (e.kind === 'p' && e.prof.oath && D.OATHS[e.prof.oath.id].forbids === 'heal') return; const b = e.hp; e.hp = Math.min(this.maxhp(e), e.hp + n); if (e.hp - b >= 3) this.fx('heal', e.x, e.y, { n: Math.round(e.hp - b) }); }

  // ---------------------------------------------------------------- the one place damage happens
  // Returns damage dealt, 0 when guarded away, -1 when avoided.
  hit(a, t, h) {
    if (!this.hostile(a, t)) return -1;
    const src = h.from || a, pT = t.kind === 'p', pA = a.kind === 'p';
    if (!h.dot && pT) {
      if (t.act?.k === 'dodge' && t.act.t < .26) { if (t.act.t < .15 && !t.act.perfect) { t.act.perfect = 1; this.fx('pdodge', t.x, t.y); this.addStatus(t, 'opening', 1.4); t.prof.counts.perfect++; this.gain(t, 'guard', 3); if (t.d.dodgeBack) t.st = Math.min(t.d.maxst, t.st + t.d.dodgeBack); } return -1; }
      if (t.safeT > 0 && !pA) return -1;
    }
    if (!h.dot && !pT && t.evT > 0) { this.fx('miss', t.x, t.y); return -1; }
    let dmg = h.dmg * (t.kind === 'p' ? 1 : 1); const guard = (h.guard || dmg * .8) * (1 + (pA ? a.d.guardDmg || 0 : 0)), front = Math.abs(wrap(ang(t, src) - t.aim)) < 1.35;
    // guarding
    const guarding = pT ? this.isBlocking(t) : t.blockT > 0 && !(t.stun > 0);
    if (!h.dot && !h.unblock && guarding && front) {
      if (pT && t.blockT < .13 + (t.d.parryWin || 0) && !t.blockSpam) {
        this.fx('parry', t.x + Math.cos(t.aim) * 10, t.y + Math.sin(t.aim) * 10); t.gd = Math.min(t.d.maxgd, t.gd + 20); this.addStatus(t, 'opening', 1.4); t.parried = this.time; t.prof.counts.perfect++; this.gain(t, 'guard', 6);
        if (!h.ranged) { a.stun = Math.max(a.stun, a.boss ? .55 : 1); a.act = null; if (a.kind === 'e') a.gd -= 25; } return 0;
      }
      const pierce = pA && this.weaponOf(a).it?.pierce || 0, red = pT ? clamp(.7 + (t.d.blockRed || 0) + (this.reinfOn(t) ? t.d.reinfBlock || 0 : 0), 0, .95) : .7;
      t.gd -= guard; t.gdT = 1.4; this.fx('block', t.x + Math.cos(t.aim) * 9, t.y + Math.sin(t.aim) * 9); if (pT) this.gain(t, 'guard', 1.5);
      if (t.gd <= 0) { t.gd = (pT ? t.d.maxgd : t.maxgd) * .5; t.blockT = pT ? 9 : 0; this.stagger(t, 1.2, true); this.fx('gbreak', t.x, t.y); if (pT) t.keys.block = false; } else { dmg *= 1 - red * (1 - pierce); h = { ...h, stun: 0, kb: (h.kb || 0) * .3, st: null, st2: null, chip: 1 }; }
    }
    // resistance
    let res = pT ? t.d.resistB + this.mod(t, 'resist') + (this.reinfOn(t) ? t.d.reinfGuard || 0 : 0) + (h.kind === 'call' ? t.d.callRes || 0 : 0) : this.mod(t, 'resist');
    if (t.adapt && t.adapt === h.key) { res += .4; this.fx('adapt', t.x, t.y); }
    if (pA) {
      if (a.status.opening && h.kind === 'phys') dmg *= 1.15 + (a.d.counterDmg || 0) + .35 * 0 + this.mod(a, 'counterDmg');
      if (t.status.heavy && a.d.vsHeavy) dmg *= 1 + a.d.vsHeavy; if (t.status.bleed && a.d.vsBleed && h.kind === 'phys') dmg *= 1 + a.d.vsBleed;
      if (h.back && Math.abs(wrap(ang(t, src) - t.aim)) > 2) dmg *= h.back;
    }
    dmg = Math.max(h.dot ? .1 : 1, dmg * (1 - clamp(res, -.6, .75)) * (h.dot ? 1 : .94 + this.rand() * .12));
    if (pT && pA) dmg *= .6; // PvP runs at a slower pace so a single combination never decides it
    if (!h.dot && pT && t.status.mirror && !h.ranged && h.kind !== 'reflect') this.hit(t, a, { dmg: dmg * .4, kind: 'reflect', key: 'mirror', stun: 0, kb: 0 });
    if (t.type !== 'dummy') t.hp -= dmg; t.hitT = this.time; if (a.kind === 'p' && t.kind === 'e') t.by.set(a.id, this.time);
    if (!h.dot || dmg >= 2) this.fx('hit', t.x, t.y - 6, { n: Math.round(dmg), i: t.id, a: Math.round(ang(src, t) * 10) / 10, c: h.wc ? 2 : h.kind === 'call' ? 1 : h.chip ? 3 : 0, h: h.heavy ? 1 : 0 });
    if (!h.dot) {
      if (!h.chip && dmg > 2) this.hurtPart(t, this.partOf(h), dmg, h);
      for (const s of [h.st, h.st2]) if (s) this.addStatus(t, s[0], s[0] === 'stun' && t.boss ? s[1] * .4 : s[1], h.stacks || 1, a);
      this.stagger(t, h.stun || 0); const kb = (h.kb || 0) * (t.boss ? .15 : 1) * (t.status.moor ? 0 : 1), ka = ang(src, t); t.kx += Math.cos(ka) * kb; t.ky += Math.sin(ka) * kb;
      if (pT) { t.mendT = 0; t.keys.mend = false; }
      if (t.kind === 'e' && ENEMIES[t.type].adapt && pA && h.key) { t.mem.push(h.key); if (t.mem.length > 9) t.mem.shift(); const c = t.mem.filter(k => k === h.key).length, was = t.adapt; t.adapt = c >= 6 ? h.key : t.adapt === h.key || !t.mem.includes(t.adapt) ? null : t.adapt; if (t.adapt && t.adapt !== was) this.fx('say', t.x, t.y, { i: t.id, m: 'Again? It has learned that one.' }); }
    }
    if (t.hp <= 0) this.kill(t, a);
    return dmg;
  }
  stagger(t, s, force) {
    if (t.status.moor && !force) return; if (t.kind === 'p') s *= 1 - (t.d.stagRec || 0); let r = t.kind === 'p' ? (t.d.stagRes || 0) : t.boss ? .8 : t.type === 'brute' ? .6 : 0; if (force) r = 0;
    s *= Math.max(0, 1 - r); if (s < .08) return; t.stun = Math.max(t.stun, s); if (t.act?.k !== 'dodge') { if (t.act) t.act = null; }
  }

  // ---------------------------------------------------------------- death, rewards
  kill(t, by) {
    if (t.dead) return;
    if (t.kind === 'p') {
      const foe = t.duel && this.ents.get(t.duel); if (foe) { t.hp = 1; this.endDuel(t, foe, foe); return; }
      t.dead = true; t.hp = 0; t.act = null; t.deadT = 4; t.status = {}; t.reinf = false; this.fx('die', t.x, t.y);
      if (by?.kind === 'p') { this.pvpLog.set(by.prof.name + '>' + t.prof.name, this.time + 600); if (Math.abs(by.prof.level - t.prof.level) <= 6) { this.elo(by, t); } }
      else { const l = Math.floor(t.prof.coin * .05); t.prof.coin -= l; this.say(t, `You drowned on dry land.${l ? ` Lost ${l} coin.` : ''}`, 'bad'); }
      for (const e of this.ents.values()) if (e.only === t.id) this.ents.delete(e.id); t.dirty = true; return;
    }
    t.dead = true; this.ents.delete(t.id); this.fx('die', t.x, t.y, { art: t.art });
    if (t.kind === 's') { return; }
    const d = ENEMIES[t.type]; if (t.camp) this.respawns.push([this.time + (d.respawn || 22), t.camp]);
    const got = new Set(); for (const [id, tm] of t.by) { const p = this.ents.get(id); if (!p || this.time - tm > 60) continue; got.add(p); if (p.party) for (const q of this.players()) if (q.party === p.party && dist(q, t) < 500) got.add(q); }
    for (const p of got) {
      if (p.dead) continue; const gap = p.prof.level - t.lv, k = gap > 4 ? Math.max(.15, 1 - (gap - 4) * .14) : 1; this.xp(p, d.xp * (1 + (t.scale || 0) * .8) * k * (got.size > 1 ? .8 : 1));
      const c = Math.round(d.coin[0] + this.rand() * (d.coin[1] - d.coin[0])); p.prof.coin += c; p.prof.counts.kills++;
      for (const [i, ch] of Object.entries(d.drop)) if (this.rand() < ch) this.give(p, i, 1);
      if (d.boss && !t.only) { p.prof.counts.bosses++; if (p.prof.crew && this.crews[p.prof.crew]) this.crews[p.prof.crew].score += 10; }
      if (d.fac === 'warden') this.rep(p, 'warden', -1); if (d.fac === 'wrecker') this.rep(p, 'wrecker', -1);
      if (p.prof.path === 'tideling' && d.fac !== 'dummy') { p.prof.mastery.fed = (p.prof.mastery.fed || 0) + (d.boss ? 10 : 1); p.br = Math.min(p.d.maxbr, p.br + 6); this.heal(p, 4); }
      this.progress(p, 'kill', t.type); this.bountyTick(p, t.type); this.crewKill(p);
      if (t.only === p.id) { p.prof.rank++; const R = D.PATHS[p.prof.path].ranks[p.prof.rank]; p.prof.sp += 2; p.prof.ap += 2; this.say(p, `Trial passed. You are now ${R}. +2 skill points, +2 attribute points.`, 'gold'); this.fx('levelup', p.x, p.y); }
      p.dirty = true;
    }
  }
  gain(p, k, v) { if (k === 'calling' && D.HOUSES[p.prof.house].favours.includes(p.prof.calling)) v *= 1.25; const m = p.prof.mastery, a = D.masteryLevel(m[k]); m[k] = (m[k] || 0) + v; const b = D.masteryLevel(m[k]); if (b > a) { p.dirty = true; if (b % 3 === 0) { p.prof.sp++; this.say(p, `${k[0].toUpperCase() + k.slice(1)} mastery ${b}. +1 skill point.`, 'gold'); } else this.say(p, `${k[0].toUpperCase() + k.slice(1)} mastery ${b}.`, 'good'); } }
  xp(p, n) { const s = p.prof; if (s.level >= D.MAX_LEVEL) return; s.xp += Math.max(1, Math.round(n * (1 + (p.d.learn || 0)))); while (s.level < D.MAX_LEVEL && s.xp >= D.xpFor(s.level)) { s.xp -= D.xpFor(s.level); s.level++; s.ap += 3; s.sp++; this.derive(p); p.hp = this.maxhp(p); this.fx('levelup', p.x, p.y); this.say(p, `Level ${s.level}. +3 attribute points, +1 skill point.`, 'gold'); } p.dirty = true; }
  give(p, i, n) { p.prof.inv[i] = (p.prof.inv[i] || 0) + n; this.say(p, `+${n} ${ITEMS[i].name}`, 'item'); p.dirty = true; }
  take(p, i, n) { if (!own(p.prof.inv, i) || p.prof.inv[i] < n) return false; p.prof.inv[i] -= n; if (!p.prof.inv[i]) { delete p.prof.inv[i]; for (const s in p.prof.eq) if (p.prof.eq[s] === i) { p.prof.eq[s] = null; this.derive(p); } } p.dirty = true; return true; }
  rep(p, k, n) { p.prof.rep[k] = clamp(p.prof.rep[k] + n, -100, 100); }
  elo(w, l) { const e = 1 / (1 + 10 ** ((l.prof.elo - w.prof.elo) / 400)), d = Math.round(28 * (1 - e)); w.prof.elo += d; l.prof.elo = Math.max(0, l.prof.elo - d); this.say(w, `Victory over ${l.name}. Rating ${w.prof.elo} (+${d}).`, 'gold'); this.say(l, `Defeated by ${w.name}. Rating ${l.prof.elo} (-${d}).`, 'bad'); w.dirty = l.dirty = true; }

  // ---------------------------------------------------------------- quests
  canTake(p, id) { const q = QUESTS[id], s = p.prof; return !s.done[id] && !s.active[id] && (!q.path || q.path === s.path) && (!q.house || q.house === s.house) && (!q.req || s.done[q.req]) && (!q.lv || s.level >= q.lv); }
  complete(p, id) { const a = p.prof.active[id]; return a && QUESTS[id].obj.every((o, i) => a[i] >= o.n); }
  progress(p, k, t) {
    for (const [id, a] of Object.entries(p.prof.active)) QUESTS[id].obj.forEach((o, i) => { if (o.k === k && (o.t === t || o.t === 'any') && a[i] < o.n) { a[i]++; p.dirty = true; this.say(p, `${o.label} ${a[i]}/${o.n}`, 'quest'); if (this.complete(p, id)) { if (!QUESTS[id].end) this.finish(p, id); else this.say(p, `${QUESTS[id].name}: return to ${D.NPCS[QUESTS[id].end].name}.`, 'quest'); } } });
  }
  finish(p, id) { const q = QUESTS[id], s = p.prof; delete s.active[id]; s.done[id] = 1; s.counts.quests++; if (q.rw.coin) s.coin += q.rw.coin; if (q.rw.item) this.give(p, q.rw.item, 1); if (q.rw.rep) this.rep(p, ...q.rw.rep); if (q.rw.sp) s.sp += q.rw.sp; if (q.rw.trial) { s.trial = true; } if (q.rw.heir) { s.heir = true; this.say(p, `${D.HOUSES[s.house].name} names you an heir.`, 'gold'); } this.xp(p, q.rw.xp); this.say(p, `Completed: ${q.name}`, 'gold'); p.dirty = true; }
  bountyTick(p, type) { const b = p.prof.bounty; if (!b || b.t !== type || b.c >= b.n) return; b.c++; p.dirty = true; this.say(p, `Bounty ${b.c}/${b.n}`, 'quest'); }
  crewKill(p) { const c = this.crews[p.prof.crew]; if (!c) return; c.kills = (c.kills || 0) + 1; if (c.kills >= 150) { c.kills = 0; c.score += 25; for (const q of this.players()) if (q.prof.crew === p.prof.crew) { q.prof.coin += 100; this.say(q, 'Crew tally met: 150 kills. +100 coin.', 'gold'); q.dirty = true; } } }

  // ---------------------------------------------------------------- party, duel
  leaveParty(p) { if (!p.party) return; const id = p.party; p.party = null; const rest = this.players().filter(q => q.party === id); if (rest.length === 1) rest[0].party = null; rest.forEach(q => { this.say(q, `${p.name} left the party.`); q.dirty = true; }); p.dirty = true; }
  endDuel(a, b, winner) { for (const [x, y] of [[a, b], [b, a]]) if (x) { x.duel = null; x.status = {}; x.act = null; x.stun = 0; if (x.preDuel) { x.prof.parts = x.preDuel.parts; x.prof.lost = x.preDuel.lost; x.preDuel = null; } x.hp = Math.max(x.hp, x.d.maxhp * .5); x.safeT = 3; this.derive(x); } if (winner && a && b) this.elo(winner, winner === a ? b : a); }

  // ---------------------------------------------------------------- client messages
  handle(id, m) {
    const p = this.ents.get(id); if (!p || !m || typeof m !== 'object') return;
    if (m.t === 'in') { if (p.inq.length < 12 && Number.isFinite(m.mx) && Number.isFinite(m.my) && Number.isFinite(m.a) && Number.isInteger(m.s) && m.s > p.ack) p.inq.push(m); return; }
    if (p.buckets < 1) return; p.buckets--; // token bucket: 20 actions a second, burst 40
    if (m.t === 'act') return this.action(p, m);
    const f = own(UI, m.t) && UI[m.t]; if (f && (!p.dead || m.t === 'chat')) { f(this, p, m); }
  }
  isBlocking(p) { return p.keys.block && !p.act && !(p.stun > 0) && !p.status.stun && p.prof.oath?.id !== 'openhand' && ARMS.some(a => !p.prof.lost[a] || p.prof.pros[a]); }
  startMove(p, k, m, o = {}) {
    if (p.st < 2) return false; const c = m.cost; p.st -= c; p.stT = .5; if (p.st <= 0) { p.st = 0; this.addStatus(p, 'exhausted', 2.5); }
    if (p.status.bleed) p.status.bleed.t += .25; p.act = { k, m, t: 0, aim: p.aim, seen: new Set(), id: this.nid++, ...o }; return true;
  }
  action(p, m) {
    if (p.dead || p.stun > 0 || p.status.stun) return;
    if (Number.isFinite(m.aim)) p.aim = m.aim;
    const w = this.weaponOf(p), armless = ARMS.every(a => p.prof.lost[a] && !p.prof.pros[a]), oneLeg = LEGS.some(l => p.prof.lost[l] && !p.prof.pros[l]);
    if (m.a === 'light') {
      if (p.act) { const A = p.act; if (A.m && !A.pressed && A.m.startup) { A.pressed = 1; if (A.t >= A.m.startup - .1 && A.t <= A.m.startup + A.m.active) A.timed = 1; } A.buf = 'light'; return; }
      return this.light(p, w, armless, oneLeg);
    }
    if (m.a === 'heavy') { if (p.act) { p.act.buf = 'heavy'; return; } if (armless) return this.startMove(p, 'heavy', D.KICK); if (p.keys.block && p.d.grapple) return this.startMove(p, 'heavy', D.GRAPPLE); return this.startMove(p, 'heavy', w.set.heavy); }
    if (m.a === 'dodge') {
      if (p.status.root) return; if (p.prof.oath?.id === 'planted') return this.say(p, 'Your Oath holds your feet.', 'bad');
      if (p.act && (p.act.k === 'dodge' || p.act.k === 'cast' || (p.act.m && p.act.t < p.act.m.startup + p.act.m.active))) return;
      const c = 20 * (1 + (p.d.dodgeCost || 0)); if (p.st < c * .6) return; p.st = Math.max(0, p.st - c); p.stT = .6; if (p.status.bleed) p.status.bleed.t += .4; delete p.status.burn; p.mendT = 0;
      const a = Number.isFinite(m.dir) ? m.dir : p.aim; p.act = { k: 'dodge', t: 0, aim: a, dur: .32, v: 235 * (1 + (p.d.dodgeDist || 0) + p.prof.stats.agility * .004) * (oneLeg ? .55 : 1) }; return;
    }
    if (m.a === 'reinf') { if (p.d.reinf) { p.reinf = !p.reinf; p.dirty = true; } return; }
    if (m.a === 'high') return this.castHigh(p);
    if (m.a === 'abil') {
      const k = p.prof.bar[m.i | 0], ab = own(ABILITIES, k) && ABILITIES[k]; if (!ab || p.act || !this.knows(p, k)) return;
      if (p.prof.oath?.id === 'silence') return this.say(p, 'Your Oath of Silence holds.', 'bad'); if (p.status.interference || p.status.burnout) return this.say(p, 'Your Calling does not answer.', 'bad');
      if ((p.cds[k] || 0) > this.time) return; const dry = p.prof.trait === 'dry', c = dry ? ab.cost : this.cost(p, ab.cost); if ((dry ? p.st : p.br) < c) return this.say(p, dry ? 'Too winded.' : 'Not enough Brine.', 'bad');
      p.act = { k: 'cast', t: 0, ab, key: k, cost: c, dur: ab.cast, x: Number.isFinite(m.x) ? m.x : p.x + Math.cos(p.aim) * 90, y: Number.isFinite(m.y) ? m.y : p.y + Math.sin(p.aim) * 90 };
    }
  }
  light(p, w, armless, oneLeg) {
    if (p.parried > this.time - 1 && p.d.riposte) { p.parried = 0; return this.startMove(p, 'heavy', D.RIPOSTE); }
    if (armless) return this.startMove(p, 'light', D.KICK);
    if (p.keys.sprint && p.moving && !p.status.root) return this.startMove(p, 'lunge', w.set.lunge);
    if (p.comboT <= 0) p.combo = 0; let mv = w.set.chain[p.combo % w.set.chain.length]; if (oneLeg && mv.anim === 'kick') mv = w.set.chain[0]; const last = p.combo % w.set.chain.length === w.set.chain.length - 1;
    if (this.startMove(p, 'light', mv, { last })) p.combo++;
  }
  knows(p, k) { const s = p.prof; if (D.HOUSES[s.house].art === k) return Object.keys(TREES['h_' + s.house].nodes).some(i => NODES[i].gives === k && s.nodes[i]); if (!s.calling) return false; if (D.CALLINGS[s.calling].start === k) return true; const id = Object.keys(TREES['c_' + s.calling].nodes).find(i => NODES[i].gives === k); return !!(id && s.nodes[id]); }

  // ---------------------------------------------------------------- High Water
  castHigh(p) {
    if (!p.d.domain || p.act) return; if (p.status.interference || p.status.burnout) return this.say(p, 'Nothing rises.', 'bad'); const c = Math.min(p.d.maxbr * .9, this.cost(p, 110)); if (p.br < c) return this.say(p, 'High Water needs nearly all your Brine.', 'bad');
    p.br -= c; const full = p.d.domain >= 2; this.raise(p, p.prof.calling, full, p.prof.stats.control * 1.5 + D.masteryLevel(p.prof.mastery.calling) * 3 + p.prof.stats.output * .5 + (full ? 15 : 0), p.d.refine || 0);
  }
  raise(o, calling, full, power, refine = 0) {
    const z = this.zone({ k: 'high', x: o.x, y: o.y, r: full ? 165 : 105, t: full ? 11 : 6, every: .5, owner: o.id, calling, full, power: power * (1 + refine), n: 0 }); this.fx('high', o.x, o.y, { c: calling, r: z.r, i: o.id });
    for (const y of this.zones) if (y !== z && y.k === 'high' && !y.clash && this.hostile(o, this.ents.get(y.owner)) && dist(y, z) < y.r + z.r) { y.clash = z.clash = 1.6; y.vs = z; z.vs = y; this.fx('clash', (y.x + z.x) / 2, (y.y + z.y) / 2); }
  }
  endHigh(z, lost) { z.t = 0; const o = this.ents.get(z.owner); if (!o) return; if (o.kind === 'p') { this.addStatus(o, 'burnout', lost ? 20 : 12); if (lost) this.say(o, 'Your High Water collapsed.', 'bad'); } if (lost) this.stagger(o, 1.1, true); }

  // ---------------------------------------------------------------- projectiles and zones
  shoot(o, a, q) { this.projs.push({ id: this.nid++, x: o.x + Math.cos(a) * 9, y: o.y - 4 + Math.sin(a) * 9, a, owner: o.id, ...q, h: { ranged: 1, ...q.h } }); }
  zone(z) { z.id = this.nid++; z.tick = z.every || 0; this.zones.push(z); return z; }
  stepProjs(dt) {
    for (const q of this.projs) {
      q.life -= dt; const o = this.ents.get(q.owner); if (!o) { q.life = 0; continue; }
      if (q.seek) { let b = null, bd = 150; for (const e of this.foes(o)) { const d = dist(e, q); if (d < bd) { bd = d; b = e; } } if (b) q.a += clamp(wrap(ang(q, b) - q.a), -5 * dt, 5 * dt); }
      q.x += Math.cos(q.a) * q.v * dt; q.y += Math.sin(q.a) * q.v * dt; if (solidAt(q.x, q.y + 4)) { q.life = 0; this.fx('spark', q.x, q.y); continue; }
      for (const z of this.zones) if (z.k === 'pane' && z.owner !== q.owner && dist(z, q) < z.r && this.hostile(o, this.ents.get(z.owner))) { q.life = 0; this.fx('spark', q.x, q.y); }
      if (q.life <= 0) continue;
      for (const e of this.foes(o)) if (Math.hypot(e.x - q.x, e.y - 5 - q.y) < e.rad + 5) {
        const r = this.hit(o, e, { ...q.h, from: { x: q.x - Math.cos(q.a) * 20, y: q.y - Math.sin(q.a) * 20 } }); if (r < 0) break;
        if (r > 0 && q.pull) { if (!e.boss) { const d = Math.max(0, dist(o, e) - 22), a = ang(e, o); for (let i = 0; i < d; i += 5) if (moveBox(e, Math.cos(a) * 5, Math.sin(a) * 5)) break; } if (q.root) this.addStatus(e, 'root', q.root); }
        q.life = 0; break;
      }
    }
    this.projs = this.projs.filter(q => q.life > 0);
  }
  stepZones(dt) {
    for (const z of this.zones) {
      z.t -= dt; if (z.k === 'high') {
        const o = this.ents.get(z.owner); if (!o || o.dead) { z.t = 0; continue; }
        if (z.clash > 0) { z.t += dt; z.clash -= dt; if (z.clash <= 0 && z.vs) { const v = z.vs, d = z.power / Math.max(1, v.power); v.clash = 0; v.vs = z.vs = null; if (d > .92) this.endHigh(v, true); if (d < 1.08) this.endHigh(z, true); } continue; }
        if (z.t <= 0) { this.endHigh(z); continue; }
      }
      if (!z.every) continue; z.tick -= dt; if (z.tick > 0) continue; z.tick += z.every; z.n = (z.n || 0) + 1;
      const o = this.ents.get(z.owner); if (!o) { z.t = 0; continue; }
      if (z.k === 'flurry') { const e = this.ents.get(z.target); if (!e || e.dead || dist(o, e) > 80) { z.t = 0; continue; } z.x = e.x; z.y = e.y; this.fx('cut', e.x, e.y - 10, { a: Math.round(this.rand() * 62) / 10 }); this.hit(o, e, z.h); continue; }
      if (z.k === 'toll') this.fx('nova', z.x, z.y, { r: z.r, c: 'ring' });
      for (const e of this.foes(o)) if (dist(e, z) < z.r + e.rad) {
        if (z.k !== 'high') { this.hit(o, e, { ...z.h, from: z }); continue; }
        if (e.kind === 'p' && (e.prof.trait === 'dry' || this.isStill(e))) { if (z.n % 2) this.fx('still', e.x, e.y); continue; }
        if (!z.full && this.rand() < .5) continue; const k = z.full ? 1 : .5, h = HIGH[z.calling](this, z, o, e, k); this.hit(o, e, { kind: 'call', key: 'high', kb: 0, stun: 0, unblock: 1, ranged: 1, ...h, dmg: (o.kind === 'p' ? this.callDmg(o, h.dmg) : h.dmg * 1.3) * k });
      }
    }
    this.zones = this.zones.filter(z => z.t > 0);
  }
  isStill(p) { return p.keys.still && p.d.still && p.br > 1 && !p.act && p.stun <= 0; }

  // ---------------------------------------------------------------- tick
  step(dt = TICK) {
    this.time += dt; this.weatherT -= dt; if (this.weatherT <= 0) { this.weatherT = 80 + this.rand() * 120; this.weather = ['clear', 'clear', 'rain', 'rain', 'fog'][this.rand() * 5 | 0]; }
    if (this.respawns.length) { const due = this.respawns.filter(r => r[0] <= this.time); if (due.length) { this.respawns = this.respawns.filter(r => r[0] > this.time); due.forEach(r => this.spawnCamp(r[1])); } }
    const ps = this.players();
    for (const e of this.ents.values()) {
      if (e.kind === 'n') continue; if (e.kind === 's') { e.life -= dt; if (e.life <= 0) { const o = this.ents.get(e.owner); this.ents.delete(e.id); this.fx('die', e.x, e.y); if (o?.d?.lureBoom) { this.fx('nova', e.x, e.y, { r: 60, c: 'flare' }); for (const f of this.foes(o)) if (dist(f, e) < 60) this.hit(o, f, { dmg: this.callDmg(o, 26), kind: 'call', key: 'lure', st: ['burn', 5], stun: .4, kb: 90, from: e }); } } continue; }
      if (e.kind === 'e') { e.near = ps.some(p => Math.abs(p.x - e.x) < 460 && Math.abs(p.y - e.y) < 460); if (!e.near && !e.act) continue; } // idle far from anyone: sleep
      this.stepStatus(e, dt); if (e.dead && e.kind !== 'p') continue; if (e.stun > 0) e.stun -= dt;
      if (e.kx || e.ky) { moveBox(e, e.kx * dt, e.ky * dt); const f = Math.exp(-dt * 8); e.kx *= f; e.ky *= f; if (Math.abs(e.kx) + Math.abs(e.ky) < 3) e.kx = e.ky = 0; }
      if (e.kind === 'p') this.stepPlayer(e, dt); else this.stepEnemy(e, dt);
      e.hist.unshift([e.x, e.y]); if (e.hist.length > 8) e.hist.pop();
    }
    this.stepProjs(dt); this.stepZones(dt);
  }
  stepStatus(e, dt) {
    for (const k in e.status) {
      const s = e.status[k], S = STATUS[k]; if (!s) continue; s.t -= dt; if (s.t <= 0) { delete e.status[k]; continue; }
      if (S.dps && e.type !== 'dummy') { const by = this.ents.get(s.by), run = S.exert && e.kind === 'p' && e.keys.sprint && e.moving ? 1.8 : 1; const big = e.kind === 'p' ? 1 : e.boss ? 2 : 1.6; s.acc = (s.acc || 0) + S.dps * s.n * dt * run * big; if (s.acc >= 1) { const n = Math.floor(s.acc); s.acc -= n; e.hp -= n; if (by?.kind === 'p' && e.kind === 'e') e.by.set(by.id, this.time); if (e.hp <= 0) { this.kill(e, by); return; } } }
    }
  }
  stepPlayer(p, dt) {
    p.buckets = Math.min(40, p.buckets + 20 * dt); p.safeT = Math.max(0, p.safeT - dt);
    if (p.dead) { p.inq.length = 0; p.deadT -= dt; if (p.deadT <= 0) { const h = SPAWN[p.prof.path === 'wrecker' ? 'yard' : p.prof.path === 'tideling' ? 'lip' : 'quay']; p.dead = false; p.x = h[0] * TS + 8; p.y = h[1] * TS + 8; for (const k in p.prof.parts) if (!p.prof.lost[k]) p.prof.parts[k] = Math.max(45, p.prof.parts[k]); this.derive(p); p.hp = p.d.maxhp * .6; p.br = p.d.maxbr * .5; p.st = p.d.maxst; p.gd = p.d.maxgd; p.safeT = 5; } return; }
    // One movement step per queued input keeps a client from moving faster than real time.
    const n = p.inq.length > 4 ? 2 : Math.min(1, p.inq.length); if (!n) p.moving = false;
    for (let i = 0; i < n; i++) {
      const m = p.inq.shift(), kb = m.b | 0, was = p.keys.block; p.ack = m.s; if (!(p.act && p.act.k !== 'cast')) p.aim = m.a + (p.status.dazed ? Math.sin(this.time * 3) * .6 : 0);
      p.keys = { block: !!(kb & 1), sprint: !!(kb & 2), mend: !!(kb & 4), still: !!(kb & 8) };
      if (p.keys.block && !was) { p.blockT = 0; p.blockSpam = p.blockGap < .45; } if (!p.keys.block && was) p.blockGap = 0;
      const l = Math.hypot(m.mx, m.my), k = l > 1 ? 1 / l : 1; p.moving = l > .1; if (p.moving && p.act?.k !== 'dodge') { const v = this.speed(p); moveBox(p, m.mx * k * v * dt, m.my * k * v * dt); }
    }
    p.blockT += dt; p.blockGap += dt; p.comboT -= dt;
    this.stepAct(p, dt); if (p.dead) return;
    // resources
    const sprint = p.keys.sprint && p.moving && !p.act; p.stT -= dt; if (sprint) { p.st -= 11 * dt; p.stT = .3; if (p.st <= 0) { p.st = 0; this.addStatus(p, 'exhausted', 2.5); } } else if (p.stT <= 0) p.st = Math.min(p.d.maxst * (1 + this.mod(p, 'stam')), p.st + (15 + p.prof.stats.stamina * .5) * Math.max(.15, 1 + (p.d.stamRegen || 0) + this.mod(p, 'stamRegen')) * dt * (this.isBlocking(p) ? .4 : 1));
    p.gdT -= dt; if (p.gdT <= 0 && !p.keys.block) p.gd = Math.min(p.d.maxgd, p.gd + 22 * dt);
    if (p.d.maxbr) {
      let r = (2.6 + p.prof.stats.reserves * .06) * Math.max(0, 1 + (p.d.brineRegen || 0) + this.mod(p, 'brineRegen')); if (this.time - (p.hitT || 0) > 6) r *= 1.8; if (this.reinfOn(p)) r -= 4.5 * (1 + (p.d.reinfCost || 0)) * p.d.effB; if (this.isStill(p)) r -= 7 * p.d.effB; p.br = clamp(p.br + r * dt, 0, p.d.maxbr); if (p.br <= 1) p.reinf = false;
      const noheal = p.prof.oath?.id === 'laststand';
      if (p.prof.path === 'tideling' && !noheal && p.br > p.d.maxbr * .2) this.regen(p, dt);
      if (p.keys.mend && p.d.mend && !p.act && p.stun <= 0 && p.br > 2 && !noheal) this.mend(p, dt); else p.mendT = 0;
    }
    if (this.time - (p.hitT || 0) > 10) this.passive(p, dt);
    const o = p.prof.oath; if (o?.t) { o.t -= dt; if (o.t <= 0) { p.prof.oath = null; this.derive(p); this.say(p, 'Your Oath is fulfilled.', 'good'); } }
    const rg = regionAt(p.x, p.y)?.id; if (rg !== p.region) { p.region = rg; if (rg) this.progress(p, 'reach', rg); }
  }
  mendWorst(p, n) { let b = null; const s = p.prof; for (const k in s.parts) if (!s.lost[k] && (!b || s.parts[k] < s.parts[b])) b = k; s.parts[b] = Math.min(100, s.parts[b] + n); this.derive(p); }
  passive(p, dt) { if (p.hp < this.maxhp(p) && !p.status.bleed && !p.status.venom && p.prof.oath?.id !== 'laststand') p.hp = Math.min(this.maxhp(p), p.hp + dt * (regionAt(p.x, p.y)?.safe ? 8 : 1.6)); }
  mendPartTick(p, amt, regrow, dt) {
    const s = p.prof; let w = null; for (const k in s.parts) if (!s.lost[k] && s.parts[k] < 100 && (!w || s.parts[k] < s.parts[w])) w = k;
    if (w) { const b = s.parts[w]; s.parts[w] = Math.min(100, b + amt); if ((b < 35 && s.parts[w] >= 35) || (b < 70 && s.parts[w] >= 70)) this.derive(p); }
    const l = LIMBS.find(k => s.lost[k]); if (l && regrow) { p.grow = (p.grow || 0) + dt; if (p.grow >= regrow) { p.grow = 0; delete s.lost[l]; delete s.pros[l]; s.parts[l] = 30; this.derive(p); this.say(p, `Your ${D.PARTS[l].toLowerCase()} grows back.`, 'good'); this.fx('levelup', p.x, p.y); } }
  }
  regen(p, dt) { const k = 1 + (p.d.regen || 0), s = p.prof, hurt = p.hp < this.maxhp(p), inj = Object.keys(s.parts).some(x => !s.lost[x] && s.parts[x] < 100), gone = p.d.regrow && LIMBS.some(x => s.lost[x]); if (!hurt && !inj && !gone) return; p.br -= 3.4 * dt; if (hurt) p.hp = Math.min(this.maxhp(p), p.hp + 2.2 * k * dt); this.mendPartTick(p, 1.4 * k * dt, gone ? 45 : 0, dt); }
  mend(p, dt) {
    p.mendT += dt; if (p.mendT < .8) return; p.br -= 13 * p.d.effB * dt; const am = (8 + p.prof.stats.control * .35) * dt; p.hp = Math.min(this.maxhp(p), p.hp + am); this.gain(p, 'calling', dt);
    if (p.d.mendPart) { delete p.status.bleed; delete p.status.fracture; if (p.mendT > 3) delete p.status.internal; this.mendPartTick(p, 9 * dt, p.d.mendLimb ? 9 : 0, dt); }
    if (p.d.mendOther) for (const q of this.players()) if (q !== p && !q.dead && dist(p, q) < 45 && !this.hostile(p, q)) { q.hp = Math.min(this.maxhp(q), q.hp + am * .8); if (p.d.mendPart) this.mendPartTick(q, 5 * dt, 0, dt); }
  }
  stepAct(p, dt) {
    const A = p.act; if (!A) return;
    if (A.k === 'dodge') { A.t += dt; moveBox(p, Math.cos(A.aim) * A.v * dt * (1.3 - A.t / A.dur * .7), Math.sin(A.aim) * A.v * dt * (1.3 - A.t / A.dur * .7)); if (A.t >= A.dur) p.act = null; return; }
    if (A.k === 'cast') { A.t += dt; if (A.t >= A.dur) { p.act = null; if (CAST[A.ab.k](this, p, A.ab, A.x, A.y) === false) { this.say(p, 'Nothing to act on.', 'bad'); return; } if (p.prof.trait === 'dry') { p.st = Math.max(0, p.st - A.cost); p.stT = .5; } else p.br = Math.max(0, p.br - A.cost); p.cds[A.key] = this.time + A.ab.cd; this.gain(p, 'calling', 3); } return; }
    if (A.k === 'rush') { A.t += dt; if (A.t < A.m.active) { moveBox(p, Math.cos(A.aim) * A.v * dt, Math.sin(A.aim) * A.v * dt); for (const e of this.foes(p)) if (dist(p, e) < 20 + e.rad) { if (!A.seen.has(e.id)) { A.seen.add(e.id); this.hit(p, e, A.h); } if (!e.boss) moveBox(e, Math.cos(A.aim) * A.v * dt * .9, Math.sin(A.aim) * A.v * dt * .9); } } else if (A.t > A.m.active + A.m.recover) p.act = null; return; }
    // melee
    const m = A.m, w = this.weaponOf(p), rate = (A.k === 'heavy' ? 1 : 1) + (p.d.lightSpd || 0) * (A.k === 'heavy' ? .5 : 1) + this.mod(p, 'lightSpd'); A.t += dt * Math.max(.4, rate);
    if (m.dash && A.t > m.startup * .5 && A.t < m.startup + m.active) moveBox(p, Math.cos(A.aim) * m.dash * dt, Math.sin(A.aim) * m.dash * dt);
    if (A.t >= m.startup && A.t < m.startup + m.active + dt) {
      const reach = m.reach * (1 + (p.d.reach || 0)); if (m.quake && !A.q) { A.q = 1; this.fx('quake', p.x + Math.cos(A.aim) * 20, p.y + Math.sin(A.aim) * 20); }
      for (const e of this.foes(p)) {
        if (A.seen.has(e.id)) continue; const h = e.hist[Math.round(p.lag / TICK)], pos = h ? { x: h[0], y: h[1], rad: e.rad } : e; // rewind target by the attacker's latency
        if (dist(p, pos) > reach + e.rad || !this.facing(p, pos, m.arc, A.aim)) continue; A.seen.add(e.id); this.strike(p, e, A, m, w);
      }
    }
    const end = m.startup + m.active + m.recover; if (A.buf && A.t > m.startup + m.active + m.recover * .45) { const b = A.buf; p.act = null; p.comboT = .3; this.action(p, { a: b }); return; }
    if (A.t >= end) { p.act = null; p.comboT = .35; }
  }
  strike(p, e, A, m, w) {
    const heavy = A.k === 'heavy'; let dmg = this.physDmg(p, m.dmg) * (heavy ? 1 + (p.d.heavyDmg || 0) : 1) * (A.last ? 1 + (p.d.finisher || 0) : 1) * (A.k === 'lunge' ? 1 + (p.d.lungeDmg || 0) : 1), wc = false;
    if (A.timed) { if (p.prof.trait === 'dry') dmg *= 1.2; else if (p.br >= 5) { const c = Math.min(.55, .14 + p.prof.stats.control * .006 + (p.d.whitecap || 0) + (p.status.crest ? .08 : 0)); if (this.rand() < c) wc = true; } }
    if (wc) { dmg *= 2.3; p.br -= 5; }
    const h = { dmg, kind: 'phys', key: heavy ? 'heavy' : A.k === 'lunge' ? 'lunge' : m.anim, part: m.part, stun: m.stun + (wc ? .4 : 0), kb: m.kb * (1 + (p.d.knock || 0)), guard: m.guard, unblock: m.unblock, heavy: heavy || wc, sever: (m.sever || 0) + (p.d.sever || 0) || undefined, back: (m.backstab || 1) + (p.d.backstab || 0) > 1 ? (m.backstab || 1) + (p.d.backstab || 0) : 0, wc };
    if (w.it && m !== D.KICK) { if (m.bleed) { h.st = ['bleed', 7]; h.stacks = m.bleed + (p.d.bleedHit || 0); } if (w.it.onhit) h.st2 = w.it.onhit; }
    if (p.d.rustHit) { h.st2 ? this.addStatus(e, 'rust', 8, 1, p) : h.st2 = ['rust', 8]; } if (p.d.fractureHit && heavy) this.addStatus(e, 'fracture', 8);
    const open = !!p.status.opening, r = this.hit(p, e, h); if (r > 0) {
      if (open) delete p.status.opening; this.gain(p, w.kind, heavy ? 2 : 1); if (w.it?.leech) this.heal(p, r * w.it.leech);
      if (wc) { this.fx('whitecap', e.x, e.y - 6); this.addStatus(p, 'crest', 12); p.prof.counts.whitecap++; this.progress(p, 'whitecap', 'any'); this.gain(p, 'calling', 8); p.dirty = true; }
      if (p.status.echo && !e.dead) this.hit(p, e, { dmg: r * .4, kind: 'call', key: 'echo', stun: .1, kb: 10 });
    }
  }

  // ---------------------------------------------------------------- enemy AI
  stepEnemy(e, dt) {
    const d = ENEMIES[e.type]; if (e.type === 'dummy') return;
    if (d.regen && e.hp < e.maxhp && !e.status.burn) e.hp = Math.min(e.maxhp, e.hp + d.regen * dt);
    e.blockT = Math.max(0, (e.blockT || 0) - dt); e.evT = Math.max(0, (e.evT || 0) - dt); e.gd = Math.min(e.maxgd, e.gd + 6 * dt); if (e.stun > 0) return;
    if (e.evT > 0) { moveBox(e, Math.cos(e.evA) * 190 * dt, Math.sin(e.evA) * 190 * dt); return; }
    const move = (a, v) => { if (e.status.root) return; const legs = e.parts ? LEGS.filter(l => e.lost[l]).length * .3 : 0; v *= Math.max(.15, 1 + this.mod(e, 'speed') - legs); e.mv = this.time; if (e.side > this.time) a += e.sideD * 1.4; if (moveBox(e, Math.cos(a) * v * dt, Math.sin(a) * v * dt) && !(e.side > this.time)) { e.side = this.time + .5; e.sideD = this.rand() < .5 ? 1 : -1; } };
    // target
    let t = e.tg && this.ents.get(e.tg); if (t && (!this.hostile(e, t) || dist(t, e.home) > (e.only ? 900 : 380) || (regionAt(t.x, t.y)?.safe && !e.only))) t = null;
    if (!t || (e.think = (e.think || 0) - dt) <= 0) { e.think = .4; let b = null, bd = 1e9; for (const f of this.foes(e)) { if (dist(f, e.home) > (e.only ? 900 : 360) || (regionAt(f.x, f.y)?.safe && !e.only)) continue; let q = dist(e, f), lim = d.aggro * (this.night ? 1.2 : 1) * (f.kind === 'p' ? 1 - (f.d.conceal || 0) : 1.6); if (e.by.has(f.id)) lim = 420; if (q > lim) continue; if (f.kind === 's') q *= .3; if (f.id === e.tg) q *= .75; if (q < bd) { bd = q; b = f; } } if (b && !t && d.boss && !e.woke) { e.woke = 1; const c = Math.max(0, this.players().filter(p => dist(p, e) < 400 && this.hostile(p, e)).length - 1); if (c && !e.only) { e.maxhp *= 1 + c * .55; e.hp = e.maxhp; } } t = b; }
    if (!t) { e.tg = null; e.act = null; const h = dist(e, e.home); if (h > 30) move(ang(e, e.home), d.spd); else { if (e.hp < e.maxhp) e.hp = Math.min(e.maxhp, e.hp + e.maxhp * .15 * dt); if (d.boss && e.woke && e.hp >= e.maxhp) { e.woke = 0; e.maxhp = e.hp = e.basehp; e.phase = 0; e.onced = null; e.mem = []; e.adapt = null; e.by.clear(); } if ((e.wander -= dt) < -1.5) { e.wander = this.rand() * 2; e.wa = this.rand() * 6.28; } if (e.wander > 0) { e.aim = e.wa; move(e.wa, d.spd * .35); } } return; }
    e.tg = t.id;
    // phases
    const ph = d.phases?.[e.phase], nx = d.phases?.[e.phase + 1]; if (nx && e.hp / e.maxhp <= nx.at) { e.phase++; e.act = null; e.cd = .8; e.gd = e.maxgd; e.stun = 0; e.mem = []; e.adapt = null; this.fx('phase', e.x, e.y); if (nx.say) this.fx('say', e.x, e.y, { i: e.id, m: nx.say }); if (nx.summon) for (let i = 0; i < nx.summon[1]; i++) { const a = i / nx.summon[1] * 6.28, x = e.x + Math.cos(a) * 45, y = e.y + Math.sin(a) * 45; if (!solidAt(x, y)) this.spawnEnemy(nx.summon[0], x, y).home = e.home; } return; }
    if (e.act) return this.stepAttack(e, d, t, dt);
    const D1 = dist(e, t), a = ang(e, t); e.aim = a; e.cd -= dt;
    // read the player's swing: roll once per swing for guard or evade
    const A = t.act; if (A?.m && A.t < A.m.startup && A.id !== e.seenAct && D1 < A.m.reach + 26 && Math.abs(wrap(ang(t, e) - A.aim)) < 1) { e.seenAct = A.id; const r = this.rand(), rep = Math.min(.25, e.mem.filter(k => k === e.mem.at(-1)).length * .03), ev = (d.evade || 0) + rep, bl = d.block || 0; if (r < ev) { e.evT = .22; e.evA = a + Math.PI + (this.rand() - .5) * 1.8; e.cd = Math.min(e.cd, .15); return; } if (r < ev + bl) { e.blockT = .55 + this.rand() * .4; } }
    if (e.blockT > 0) return;
    if (e.cd <= 0 && !e.status.stun) { const list = (ph?.atk || d.atk).filter(k => D1 <= k.rng + t.rad + 4 && !(k.once && e.onced) && !(k.sh === 'dash' && D1 < 34) && !(k.sh === 'slam' && k.rng > 100 && D1 < 26 && this.rand() < .6)); if (list.length) { const k = list[this.rand() * list.length | 0]; if (k.once) e.onced = 1; return this.beginAttack(e, k, t, k.combo || 1); } }
    const want = d.keep || (e.cd > .5 && d.boss ? 60 : 20); if (D1 > want + 8) move(a, d.spd * (d.boss && D1 > 120 ? 1.35 : 1)); else if (d.keep && D1 < want - 20) move(a + Math.PI, d.spd * .9); else if (e.cd > .2 && D1 > 18) { if (!(e.stT > this.time)) { e.stT = this.time + .8 + this.rand(); e.stD = this.rand() < .5 ? 1 : -1; } move(a + e.stD * Math.PI / 2, d.spd * .5); }
  }
  beginAttack(e, k, t, combo) {
    const blind = e.status.blind ? (this.rand() - .5) * 2 : 0, w = combo < (k.combo || 1) ? k.w * .6 : k.w, armless = e.parts && ARMS.every(a => e.lost[a]); e.aim = ang(e, t) + blind;
    const pts = []; if (k.sh === 'slam') for (let i = 0; i < (k.n || 1); i++) { const a = this.rand() * 6.28, r = i ? 30 + this.rand() * 50 : 0; pts.push([Math.round(t.x + Math.cos(a) * r), Math.round(t.y + Math.sin(a) * r)]); }
    e.act = { k: 'atk', A: k, t: 0, w, aim: e.aim, pts, combo, seen: new Set(), weak: armless ? .5 : e.parts && ARMS.some(a => e.lost[a]) ? .75 : 1 };
  }
  stepAttack(e, d, t, dt) {
    const q = e.act, k = q.A; q.t += dt; if (q.t < q.w) { if (q.t < q.w * .55 && k.sh !== 'slam') { q.aim += clamp(wrap(ang(e, t) - q.aim), -3 * dt, 3 * dt); e.aim = q.aim; } return; }
    const h = { dmg: k.dmg * e.dmgK * q.weak * (1 + this.mod(e, 'physDmg')), kind: k.sh === 'arc' || k.sh === 'dash' ? 'phys' : 'call', part: k.part, st: k.st, guard: k.guard, stun: .28, kb: 90, sever: k.sever, heavy: k.dmg >= 16, ranged: k.sh === 'slam' || k.sh === 'ring' };
    const on = f => { if (!q.seen.has(f.id)) { q.seen.add(f.id); this.hit(e, f, h); } }, live = () => e.act === q;
    if (q.t < q.w + k.a) {
      if (k.sh === 'arc') { for (const f of this.foes(e)) if (live() && dist(e, f) < k.rng + 8 + f.rad && this.facing(e, f, k.arc || 1.7, q.aim)) on(f); }
      else if (k.sh === 'dash') { moveBox(e, Math.cos(q.aim) * k.spd * dt, Math.sin(q.aim) * k.spd * dt); for (const f of this.foes(e)) if (live() && dist(e, f) < 10 + e.rad + f.rad) on(f); }
      else if (!q.fired) {
        q.fired = 1; if (k.sh === 'ring') { this.fx('nova', e.x, e.y, { r: k.r, c: 'slam' }); for (const f of this.foes(e)) if (dist(e, f) < k.r + f.rad * .5) on(f); }
        else if (k.sh === 'slam') for (const [x, y] of q.pts) { this.fx('quake', x, y, { r: k.r }); for (const f of this.foes(e)) if (Math.hypot(f.x - x, f.y - y) < k.r) on(f); }
        else if (k.sh === 'shot') { const c = k.n || 1; for (let i = 0; i < c; i++) this.shoot(e, q.aim + (c > 1 ? (i / (k.spr > 6 ? c : c - 1) - .5) * k.spr : 0), { kind: k.proj, v: k.v, life: (k.rng + 60) / k.v, h: { ...h, ranged: 1, kind: 'phys', kb: 40 } }); }
        else if (k.sh === 'high') this.raise(e, k.calling, true, e.lv * 3);
      }
      return;
    }
    if (q.combo > 1 && dist(e, t) < k.rng * 1.7 + 20) return this.beginAttack(e, k, t, q.combo - 1);
    if (q.t >= q.w + k.a + k.r) { e.act = null; e.cd = (d.boss ? .35 : .7) + this.rand() * (d.boss ? .5 : .9); }
  }

  // ---------------------------------------------------------------- snapshots
  animOf(e) {
    if (e.dead) return ['dead', 0]; if (e.stun > 0) return ['hurt', 0]; const A = e.act;
    if (e.kind === 'p') { if (A) { if (A.k === 'dodge') return ['dodge', A.t / A.dur]; if (A.k === 'cast') return ['cast', A.t / A.dur]; const m = A.m, w = m.startup, r = A.t < w ? A.t / w * .4 : A.t < w + m.active ? .4 + (A.t - w) / m.active * .2 : .6 + (A.t - w - m.active) / m.recover * .4; return [m.anim, Math.min(1, r)]; } if (p_mend(e)) return ['mend', 0]; if (this.isStill(e)) return ['still', 0]; if (this.isBlocking(e)) return ['block', 0]; return [e.moving ? e.keys.sprint && e.st > 0 ? 'run' : 'walk' : 'idle', 0]; }
    if (e.evT > 0) return ['dodge', .5]; if (e.blockT > 0) return ['block', 0];
    if (A) { const k = A.A, r = A.t < A.w ? A.t / A.w * .4 : A.t < A.w + k.a ? .5 : .6 + (A.t - A.w - k.a) / k.r * .4; return [({ arc: ENEMIES[e.type].weapon === 'spear' ? 'thrust' : e.weapon ? A.combo % 2 ? 'slash' : 'back' : A.combo % 2 ? 'haymaker' : 'hook', dash: 'thrust', slam: 'cast', ring: 'overhead', shot: 'cast', high: 'cast' })[k.sh], Math.min(1, r)]; }
    return [e.mv > this.time - .1 ? 'walk' : 'idle', 0];
  }
  snapshot(p) {
    const e = [], R = v => Math.round(v * 10) / 10, seen = o => Math.abs(o.x - p.x) < 400 && Math.abs(o.y - p.y) < 280;
    for (const o of this.ents.values()) {
      if (o !== p && (!seen(o) || (o.only && o.only !== p.id))) { p.known.delete(o.id); continue; } const [s, u] = this.animOf(o), q = { i: o.id, x: R(o.x), y: R(o.y), a: R(o.aim), s, u: Math.round(u * 100) / 100, h: Math.round(o.hp / (o.kind === 'n' ? 1 : this.maxhp(o)) * 1000) / 1000 };
      const st = Object.keys(o.status); if (st.length) q.st = st; if (o.kind === 'p' && this.reinfOn(o)) q.r = 1; if (o.kind !== 'n' && o !== p && this.hostile(p, o)) q.f = 1; if (o.adapt) q.ad = 1;
      if (o.kind === 'p' && o.act?.k === 'cast') q.c = o.act.key; if (o.act?.k === 'atk' && o.act.t < o.act.w) { const k = o.act.A; q.tg = [k.sh, k.r || k.rng, Math.round(o.act.t / o.act.w * 100) / 100, k.arc || 1.7]; if (o.act.pts.length) q.pt = o.act.pts; q.a = R(o.act.aim); }
      if (p.known.get(o.id) !== o.ver) { p.known.set(o.id, o.ver); q.n = { k: o.kind, n: o.name, art: o.art, lv: o.kind === 'p' ? o.prof.level : Math.round(o.lv), look: o.kind === 'p' ? o.prof.look : o.look, w: o.weapon, boss: o.boss ? ENEMIES[o.type].title || 'Examiner' : 0, npc: o.npc, type: o.type, lost: o.kind === 'p' ? Object.keys(o.prof.lost).filter(k => !o.prof.pros[k]) : Object.keys(o.lost || {}), pros: o.kind === 'p' ? Object.keys(o.prof.pros) : [], ...(o.kind === 'p' ? { path: o.prof.path, house: o.prof.house, cal: o.prof.calling, rank: o.prof.rank, crew: o.prof.crew, evo: Object.keys(o.prof.nodes).filter(n => n[0] === 't'), hat: o.prof.eq.coat } : {}) }; }
      e.push(q);
    }
    const cd = {}; for (const k in p.cds) { const l = p.cds[k] - this.time; if (l > 0) cd[k] = R(l); }
    const m = { t: 's', k: R(this.time), w: this.weather, ack: p.ack, id: p.id, me: { hp: R(p.hp), mhp: Math.round(this.maxhp(p)), st: R(p.st), mst: p.d.maxst, br: R(p.br), mbr: p.d.maxbr, gd: R(p.gd), mgd: p.d.maxgd, sp: R(this.speed(p)), x: p.x, y: p.y, pt: Object.values(p.prof.parts).map(Math.round), s: Object.entries(p.status).map(([k, s]) => [k, Math.round(s.t), s.n]), cd, dt: p.dead ? R(p.deadT) : 0, dg: p.act?.k === 'dodge' ? 1 : 0, cb: p.combo, war: p.war ? 1 : 0 }, e, p: this.projs.filter(seen).map(q => [q.id, q.kind, R(q.x), R(q.y), R(q.a)]), z: this.zones.filter(z => Math.abs(z.x - p.x) < 600 && Math.abs(z.y - p.y) < 450).map(z => [z.id, z.k, Math.round(z.x), Math.round(z.y), Math.round(z.r), R(z.a || 0), z.calling || 0, z.clash > 0 ? 1 : 0, z.owner === p.id ? 1 : 0, R(z.t)]), v: this.evs.filter(seen) };
    if (p.party) m.pa = this.players().filter(q => q.party === p.party && q !== p).map(q => ({ n: q.name, h: R(q.hp / this.maxhp(q)), x: Math.round(q.x), y: Math.round(q.y) }));
    if (p.dirty) { p.dirty = false; m.prof = { ...p.prof, know: Object.keys(ABILITIES).filter(k => this.knows(p, k)), d: p.d, reinf: p.reinf, crewInfo: this.crews[p.prof.crew] || null }; }
    if (p.out.length) { m.o = p.out; p.out = []; }
    return m;
  }
  endTick() { this.evs = []; }
}
const p_mend = p => p.keys.mend && p.mendT > 0;

// -------------------------------------------------------------------- menus, trade and social actions
const nearNpc = (w, p, k) => { const n = own(D.NPCS, k) && D.NPCS[k]; return n && Math.hypot(n.x * TS + 8 - p.x, n.y * TS + 8 - p.y) < 56 ? n : null; };
const byName = (w, s) => typeof s === 'string' && w.players().find(q => q.name.toLowerCase() === s.toLowerCase());
const nameOf = m => typeof m.n === 'string' ? m.n : '';
export function nodeState(s, id) { // shared with the client so the tree shows the same reasons the server enforces
  const nd = NODES[id], t = TREES[nd.tree], g = nd.gate, w = ITEMS[s.eq.weapon]?.w; if (s.nodes[id]) return { have: 1 }; const no = [];
  if (t.brine && s.trait === 'dry') no.push('Dryborn hold no Brine'); if (t.path && t.path !== s.path) no.push(`${D.PATHS[t.path].name} only`); if (t.house && t.house !== s.house) no.push(D.HOUSES[t.house].name + ' only'); if (t.calling && t.calling !== s.calling) no.push('Another Calling'); if (t.weapon && t.weapon !== w) no.push(`Equip a ${WEAPONS[t.weapon].name.toLowerCase()}`);
  if (s.path === 'tideling' && nd.tree === 'mend') no.push('Tidelings regenerate instead');
  for (const r of nd.req) if (!s.nodes[r]) no.push(`Learn ${NODES[r].name}`);
  for (const [k, v] of Object.entries(g)) { if (k === 'level') { if (s.level < v) no.push(`Level ${v}`); } else if (k === 'rank') { if (s.rank < v) no.push(`Rank: ${s.path ? D.PATHS[s.path].ranks[v] : 'choose a path'}`); } else if (k === 'trial') { if (!s.trial) no.push('Complete “Inward Tide” (Brannock)'); } else if (k === 'heir') { if (!s.heir) no.push('Be named heir (Registrar Pell)'); } else if (k === 'fed') { if ((s.mastery.fed || 0) < v) no.push(`Feed on ${v} foes (${s.mastery.fed || 0})`); } else if (D.masteryLevel(s.mastery[k]) < v) no.push(`${k[0].toUpperCase() + k.slice(1)} mastery ${v} (now ${D.masteryLevel(s.mastery[k])})`); }
  if (s.sp < nd.cost) no.push(`${nd.cost} skill point${nd.cost > 1 ? 's' : ''}`); return { no };
}
export function rankNeeds(s) { const r = D.RANK_REQ[s.rank]; if (!r) return null; const c = s.counts, rep = s.path ? s.rep[REP_OF[s.path]] : 0, L = [['Level', s.level, r.level], ['Quests and bounties', c.quests, r.quests]]; if (r.perfect) L.push(['Perfect guards or dodges', c.perfect, r.perfect]); if (r.whitecap && s.trait !== 'dry') L.push(['Whitecaps', c.whitecap, r.whitecap]); if (r.bosses) L.push(['Bosses defeated', c.bosses, r.bosses]); if (r.rep) L.push(['Reputation', rep, r.rep]); return L; }
const price = (p, i) => Math.round(ITEMS[i].price * (1 - clamp(p.prof.path ? p.prof.rep[REP_OF[p.prof.path]] : 0, 0, 100) * .002));

const UI = {
  chat(w, p, m) { const s = String(m.m ?? '').replace(/[\u0000-\u001f]/g, '').trim().slice(0, 160); if (!s) return; for (const q of w.players()) if (m.c === 'party' ? q.party && q.party === p.party : m.c === 'crew' ? q.prof.crew && q.prof.crew === p.prof.crew : true) q.out.push({ t: 'chat', n: p.name, m: s, c: m.c === 'party' || m.c === 'crew' ? m.c : 'all' }); if (!m.c || m.c === 'all') w.fx('say', p.x, p.y, { i: p.id, m: s.slice(0, 60) }); },
  stat(w, p, m) { const s = p.prof; if (!own(s.stats, m.k) || s.ap < 1 || s.stats[m.k] >= 60) return; s.ap--; s.stats[m.k]++; w.derive(p); },
  node(w, p, m) { if (!own(NODES, m.k)) return; const r = nodeState(p.prof, m.k); if (r.have || r.no.length) return w.say(p, r.no?.[0] ? `Needs: ${r.no[0]}` : 'Already learned.', 'bad'); const nd = NODES[m.k]; p.prof.sp -= nd.cost; p.prof.nodes[m.k] = 1; if (nd.gives && p.prof.bar.length < 5) p.prof.bar.push(nd.gives); w.say(p, `Learned ${nd.name}.`, 'gold'); w.derive(p); },
  respec(w, p) { if (!nearNpc(w, p, 'brannock')) return; const c = 60 * p.prof.level, s = p.prof; if (s.coin < c) return w.say(p, `Unlearning costs ${c} coin.`, 'bad'); s.coin -= c; for (const k in s.nodes) { s.sp += NODES[k].cost; } s.nodes = {}; for (const k in s.stats) { s.ap += s.stats[k] - 5; s.stats[k] = 5; } s.bar = s.calling ? [D.CALLINGS[s.calling].start] : []; p.reinf = false; w.derive(p); w.say(p, 'Points returned. Your Calling and path remain.', 'good'); },
  bar(w, p, m) { if (!Array.isArray(m.b)) return; const b = [...new Set(m.b.slice(0, 5))].filter(k => own(ABILITIES, k) && w.knows(p, k)); p.prof.bar = b; p.dirty = true; },
  equip(w, p, m) { const i = own(ITEMS, m.k) && ITEMS[m.k]; if (!i || !p.prof.inv[m.k] || !['weapon', 'coat', 'charm'].includes(i.type) || p.act) return; p.prof.eq[i.type] = p.prof.eq[i.type] === m.k ? null : m.k; p.combo = 0; w.derive(p); },
  use(w, p, m) {
    const i = own(ITEMS, m.k) && ITEMS[m.k]; if (!i || i.type !== 'use' || (p.itemT || 0) > w.time) return; if ((i.heal || i.part) && p.prof.oath?.id === 'laststand') return w.say(p, 'Your Oath forbids healing.', 'bad'); if (!w.take(p, m.k, 1)) return; p.itemT = w.time + 1.5;
    if (i.cure) w.cure(p, i.cure); if (i.heal) w.heal(p, i.heal * (1 + (p.d.itemHeal || 0))); if (i.brine) p.br = Math.min(p.d.maxbr, p.br + i.brine); if (i.buff) w.addStatus(p, ...i.buff); if (i.part) w.mendWorst(p, i.part * (1 + (p.d.itemHeal || 0))); w.fx('buff', p.x, p.y, { c: 'tonic' });
  },
  buy(w, p, m) { if (!nearNpc(w, p, m.at) || !D.SHOPS[m.at]?.includes(m.k)) return; const c = price(p, m.k); if (p.prof.coin < c) return w.say(p, 'Not enough coin.', 'bad'); p.prof.coin -= c; w.give(p, m.k, 1); },
  sell(w, p, m) { if (!nearNpc(w, p, m.at) || !own(D.SHOPS, m.at) || !own(ITEMS, m.k)) return; const all = ITEMS[m.k].type === 'mat' ? p.prof.inv[m.k] || 0 : 1; if (all < 1 || !w.take(p, m.k, all)) return; p.prof.coin += Math.max(1, Math.floor(ITEMS[m.k].price * .4)) * all; },
  craft(w, p, m) { if (!nearNpc(w, p, 'dobbs') || !own(D.RECIPES, m.k)) return; const r = D.RECIPES[m.k]; if (Object.entries(r).some(([k, n]) => (p.prof.inv[k] || 0) < n)) return w.say(p, 'Missing materials.', 'bad'); for (const [k, n] of Object.entries(r)) w.take(p, k, n); w.give(p, m.k, 1); w.xp(p, 10); },
  treat(w, p) { if (!nearNpc(w, p, 'nell')) return; const c = 10 + p.prof.level * 3; if (p.prof.coin < c) return w.say(p, `Nell charges ${c} coin.`, 'bad'); p.prof.coin -= c; for (const k in p.prof.parts) if (!p.prof.lost[k]) p.prof.parts[k] = 100; const k = p.status; for (const s in k) if (STATUS[s].bad && s !== 'oathbroken' && s !== 'burnout') delete k[s]; w.derive(p); p.hp = p.d.maxhp; w.say(p, 'Nell stitches, sets and scolds you.', 'good'); },
  prosthetic(w, p) { if (!nearNpc(w, p, 'nell')) return; const s = p.prof, l = LIMBS.find(k => s.lost[k] && !s.pros[k]); if (!l) return w.say(p, 'Nothing to replace.', 'bad'); if (s.coin < 60) return w.say(p, 'A limb costs 60 coin.', 'bad'); s.coin -= 60; s.pros[l] = 1; w.derive(p); w.say(p, `Fitted a prosthetic ${D.PARTS[l].toLowerCase()}. Slightly slower than the original.`, 'good'); },
  quest(w, p, m) { if (!own(QUESTS, m.k)) return; const q = QUESTS[m.k], s = p.prof; if (w.canTake(p, m.k) && nearNpc(w, p, q.giver)) { s.active[m.k] = q.obj.map(() => 0); p.dirty = true; w.say(p, `Accepted: ${q.name}`, 'quest'); if (m.k === 'p3' && s.path) w.progress(p, 'path', s.path); } else if (w.complete(p, m.k) && nearNpc(w, p, q.end)) w.finish(p, m.k); },
  talk(w, p, m) { if (nearNpc(w, p, m.k)) w.progress(p, 'talk', m.k); },
  path(w, p, m) { const s = p.prof; if (s.path || !own(D.PATHS, m.k) || !s.done.p2 || !nearNpc(w, p, D.PATHS[m.k].master)) return; s.path = m.k; w.rep(p, REP_OF[m.k], 15); w.derive(p); w.fx('levelup', p.x, p.y); w.say(p, `You are ${m.k === 'tideling' ? 'a Tideling. The water lets itself in' : `a ${D.PATHS[m.k].name}`}.`, 'gold'); if (s.active.p3) w.progress(p, 'path', m.k); },
  rankup(w, p) { const s = p.prof, P = D.PATHS[s.path]; if (!P || !nearNpc(w, p, P.master) || s.rank >= 4) return; const miss = rankNeeds(s).find(([, a, b]) => a < b); if (miss) return w.say(p, `Not yet. ${miss[0]}: ${miss[1]}/${miss[2]}.`, 'bad'); for (const e of w.ents.values()) if (e.only === p.id) return; const a = p.aim; let x = p.x, y = p.y; for (const [dx, dy] of [[50, 0], [-50, 0], [0, 50], [0, -50], [28, 0], [0, 28]]) if (!solidAt(p.x + dx, p.y + dy)) { x = p.x + dx; y = p.y + dy; break; } w.spawnEnemy(P.foe, x, y, { only: p.id, scale: s.rank }); w.say(p, 'The trial begins. Win.', 'gold'); },
  bounty(w, p) { if (!nearNpc(w, p, 'board')) return; const s = p.prof, b = s.bounty; if (b) { if (b.c < b.n) return w.say(p, 'Finish the notice you hold first.', 'bad'); s.coin += b.coin; s.counts.quests++; s.bounty = null; w.xp(p, b.xp); if (s.path) w.rep(p, REP_OF[s.path], 2); w.say(p, `Bounty paid: ${b.coin} coin.`, 'gold'); return; } const ok = D.BOUNTY.filter(k => ENEMIES[k].lv <= s.level + 2 && ENEMIES[k].lv >= Math.min(9, s.level - 7) && w.hostile({ kind: 'p', prof: s, id: p.id }, { kind: 'e', type: k })), t = ok[w.rand() * ok.length | 0]; if (!t) return; const n = ENEMIES[t].lv > 8 ? 3 : 6; s.bounty = { t, n, c: 0, coin: 15 + ENEMIES[t].lv * n * 2, xp: Math.round(ENEMIES[t].xp * n * .7) }; p.dirty = true; w.say(p, `Bounty: ${n} × ${ENEMIES[t].name}.`, 'quest'); },
  oath(w, p, m) { const s = p.prof; if (!own(D.OATHS, m.k) || s.oath || p.status.oathbroken) return; const o = D.OATHS[m.k]; if (!o.dur && !nearNpc(w, p, 'hermit')) return w.say(p, 'Lasting Oaths are sworn before the Hermit of Kelp.', 'bad'); if (o.dur && (p.oathT || 0) > w.time) return w.say(p, 'Too soon to swear that again.', 'bad'); if (o.dur) p.oathT = w.time + 300; s.oath = { id: m.k, t: o.dur || 0 }; w.derive(p); w.fx('buff', p.x, p.y, { c: 'crest' }); w.say(p, `Sworn: ${o.name}.`, 'gold'); },
  renounce(w, p) { if (!p.prof.oath) return; p.prof.oath = null; w.addStatus(p, 'oathbroken', 240); w.derive(p); w.say(p, 'You break your Oath. It breaks something back.', 'bad'); },
  interact(w, p, m) {
    const u = MAP.uses[m.i | 0]; if (!u || Math.hypot(u.x - p.x, u.y - p.y) > 34 || p.stun > 0) return; const s = p.prof, key = u.id;
    if (u.t.startsWith('n_')) { if ((s.used[key] || 0) > w.time) return; s.used[key] = w.time + 90; w.give(p, u.t.slice(2), 1 + (w.rand() * 3 | 0)); w.progress(p, 'use', u.t); w.xp(p, 3); return; }
    if (u.t === 'chest') { if (s.used[key]) return; s.used[key] = 1e12; w.give(p, 'relicbit', 1); s.coin += 80; w.say(p, 'A sealed sea-chest. +80 coin.', 'gold'); w.xp(p, 60); return; }
    if (s.used[key]) return; const wants = Object.entries(s.active).some(([id, a]) => QUESTS[id].obj.some((o, i) => o.k === 'use' && o.t === u.t && a[i] < o.n)); if (!wants) return; s.used[key] = u.t === 'trace' ? w.time + 20 : 1e12; if (u.t === 'lamp') w.fx('buff', u.x, u.y, { c: 'cocoon' }); if (u.t === 'trace') w.say(p, ['Salt lines, drawn by hand.', 'Boot prints, then dragging.', 'It smells of a kitchen.'][w.rand() * 3 | 0]); w.progress(p, 'use', u.t); p.dirty = true;
  },
  war(w, p) { if (p.prof.level < 5 || !p.prof.path) return w.say(p, 'Faction war opens at level 5, once you have a path.', 'bad'); if (p.war && w.time - (p.hitT || 0) < 20) return w.say(p, 'Not while fighting.', 'bad'); p.war = !p.war; w.say(p, p.war ? 'Faction war on: rivals with it on can attack you outside the Quay.' : 'Faction war off.'); p.dirty = true; },
  invite(w, p, m) { const q = byName(w, nameOf(m)); if (!q || q === p) return w.say(p, 'No such player here.', 'bad'); q.inv = { k: 'party', from: p.id, t: w.time + 30 }; q.out.push({ t: 'ask', k: 'party', n: p.name }); w.say(p, `Invited ${q.name}.`); },
  duel(w, p, m) { const q = byName(w, nameOf(m)); if (!q || q === p || dist(p, q) > 260 || p.duel || q.duel) return w.say(p, 'They are not close enough to duel.', 'bad'); q.inv = { k: 'duel', from: p.id, t: w.time + 30 }; q.out.push({ t: 'ask', k: 'duel', n: p.name }); w.say(p, `Challenged ${q.name}.`); },
  offer(w, p, m) { const q = byName(w, nameOf(m)), n = m.c | 0, c = m.p | 0; if (!q || q === p || dist(p, q) > 260 || !own(ITEMS, m.k) || n < 1 || c < 0 || c > 1e6 || (p.prof.inv[m.k] || 0) < n) return w.say(p, 'That offer cannot be made.', 'bad'); q.inv = { k: 'trade', from: p.id, t: w.time + 40, item: m.k, n, c }; q.out.push({ t: 'ask', k: 'trade', n: p.name, d: `${n} × ${ITEMS[m.k].name} for ${c} coin` }); w.say(p, `Offer sent to ${q.name}.`); },
  answer(w, p, m) {
    const v = p.inv; p.inv = null; if (!v || v.t < w.time || !m.y) return; const q = w.ents.get(v.from); if (!q) return;
    if (v.k === 'party') { const id = q.party || (q.party = 'p' + w.nid++); if (w.players().filter(x => x.party === id).length >= 5) return w.say(p, 'That party is full.', 'bad'); w.leaveParty(p); p.party = q.party || (q.party = id); w.players().filter(x => x.party === id).forEach(x => w.say(x, `${p.name} joined the party.`, 'good')); }
    if (v.k === 'duel') { if (p.duel || q.duel || dist(p, q) > 300 || q.dead) return; for (const [a, b] of [[p, q], [q, p]]) { a.duel = b.id; a.preDuel = { parts: { ...a.prof.parts }, lost: { ...a.prof.lost } }; a.hp = w.maxhp(a); a.safeT = 0; w.say(a, `Duel with ${b.name}. First to fall.`, 'gold'); } }
    if (v.k === 'trade') { // both sides re-checked and applied in the same tick, so nothing can be duplicated
      if ((q.prof.inv[v.item] || 0) < v.n || p.prof.coin < v.c) { w.say(p, 'The trade fell through.', 'bad'); return w.say(q, 'The trade fell through.', 'bad'); } w.take(q, v.item, v.n); p.prof.coin -= v.c; q.prof.coin += v.c; w.give(p, v.item, v.n); w.say(q, `${p.name} accepted. +${v.c} coin.`, 'good'); q.dirty = true; }
    if (v.k === 'crew') { const c = w.crews[v.crew]; if (!c || p.prof.crew || Object.keys(c.members).length >= 30) return; c.members[p.prof.name] = 'Hand'; p.prof.crew = v.crew; p.ver++; for (const x of w.players()) if (x.prof.crew === v.crew) { x.dirty = true; w.say(x, `${p.name} joined ${v.crew}.`, 'good'); } }
  },
  leave(w, p) { w.leaveParty(p); },
  crew(w, p, m) {
    const s = p.prof, c = own(w.crews, s.crew || '') ? w.crews[s.crew] : null, me = c?.members[s.name];
    if (m.a === 'new') { const n = cleanName(m.n); if (s.crew || n.length < 3 || own(w.crews, n) || n in {}) return w.say(p, 'That crew name is taken or too short.', 'bad'); if (s.coin < 200) return w.say(p, 'Founding a crew costs 200 coin.', 'bad'); s.coin -= 200; w.crews[n] = { members: { [s.name]: 'Captain' }, score: 0, kills: 0, path: s.path }; s.crew = n; w.say(p, `Founded ${n}.`, 'gold'); }
    else if (m.a === 'invite' && (me === 'Captain' || me === 'Mate')) { const q = byName(w, nameOf(m)); if (!q || q.prof.crew) return w.say(p, 'They cannot join.', 'bad'); q.inv = { k: 'crew', from: p.id, crew: s.crew, t: w.time + 40 }; q.out.push({ t: 'ask', k: 'crew', n: p.name, d: s.crew }); }
    else if (m.a === 'promote' && me === 'Captain' && own(c.members, m.n) && m.n !== s.name) c.members[m.n] = c.members[m.n] === 'Hand' ? 'Mate' : 'Hand';
    else if (m.a === 'leave' && c) { delete c.members[s.name]; const r = Object.keys(c.members); if (!r.length) delete w.crews[s.crew]; else if (me === 'Captain') c.members[r[0]] = 'Captain'; s.crew = null; }
    p.ver++; for (const x of w.players()) x.dirty = true;
  },
  inspect(w, p, m) { const q = byName(w, nameOf(m)); if (!q) return; const s = q.prof; p.out.push({ t: 'inspect', n: s.name, lv: s.level, path: s.path, rank: s.rank, calling: s.calling, trait: s.trait, house: s.house, eq: s.eq, elo: s.elo, crew: s.crew, stats: s.stats }); },
};
