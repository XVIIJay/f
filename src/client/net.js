// Two transports, one protocol. Solo play runs the full authoritative simulation in the page.
import { Sim } from '../engine/sim.js';
import { TICK, mayBegin } from '../engine/rules.js';
const KEY = 'cursebound.v1.';
/** Who you are, written down in two places, so losing one does not lose you. */
const keep = { get(k) { let v = ''; try { v = localStorage.getItem(KEY + k) || ''; } catch {} if (!v) { try { v = document.cookie.match(new RegExp('(?:^|; )kt_' + k + '=([^;]+)'))?.[1] || ''; } catch {} if (v) try { localStorage.setItem(KEY + k, v); } catch {} } return v; }, set(k, v) { try { v ? localStorage.setItem(KEY + k, v) : localStorage.removeItem(KEY + k); } catch {} try { document.cookie = `kt_${k}=${v}; path=/; max-age=${v ? 34560000 : 0}; samesite=strict${location.protocol === 'https:' ? '; secure' : ''}`; } catch {} } };
export const settle = () => { try { navigator.storage?.persist?.().catch(() => {}); } catch {} };
export class LocalNet {
  constructor(pack, zones, on) { this.pack = pack; this.on = on; this.kind = 'solo'; const w = this.read('world') || {}; this.sim = new Sim(pack, { zones, time: w.time, orgs: w.orgs, souls: w.souls, graves: w.graves, soulN: w.soulN, sandbox: true, fallen: w.fallen, terrain: w.terrain }); this.sim.snapEvery = 1; this.sim.onWipe = c => this.write('chars', this.chars().filter(x => x.id !== c.id)); this.sim.onSeal = c => this.write('chars', this.chars().map(x => x.id === c.id ? c : x)); this.acc = 0; this.saveT = 0; }
  read(k) { try { return JSON.parse(localStorage.getItem(KEY + this.pack.id + '.' + k)); } catch { return this.mem?.[k] ?? null; } }
  write(k, v) { (this.mem ||= {})[k] = v; try { localStorage.setItem(KEY + this.pack.id + '.' + k, JSON.stringify(v)); } catch { /* storage blocked: progress lasts for this visit */ } }
  chars() { return (this.read('chars') || []).map(c => this.sim.souls[c.sealed] ? { ...this.sim.souls[c.sealed].ch, soulInfo: this.info(this.sim.souls[c.sealed]) } : c); }
  info(S) { return { eaten: S.eaten, total: S.total, host: S.hostName, left: S.loose.length + (S.hid || 0), vm: S.vm, vmC: S.vmC }; } graves() { return this.sim.graves; }
  create(o) { if (!mayBegin(this.chars())) return this.on({ t: 'err', s: 'One life at a time' }); const c = this.sim.newChar(o); this.write('chars', [...this.chars().filter(x => x.id !== c.id), c].slice(-6)); this.play(c.id); }
  remove(id) { this.write('chars', this.chars().filter(c => c.id !== id)); }
  play(id) { const c = this.chars().find(c => c.id === id); if (!c) return; if (c.sealed) return this.ride(this.sim.souls[c.sealed]); this.p = this.sim.join(c, m => this.on(m)); }
  /** Solo as the passenger: sit inside a stranger the simulation is playing. */
  ride(S) { if (!S) return; this.soul = S; S.local = 0; this.sim.joinGuest(S, m => this.on(m), p => { this.p = p; }); }
  stranger() { const S = this.soul; if (S && !S.host) this.sim.findStranger(S); }
  send(m) { if (this.p) this.sim.input(this.p, m, this.soul ? 'guest' : 'host'); }
  save() { if (this.p && !this.p.wiped) { const c = this.sim.save(this.p); this.p.mustSave = 0; this.write('chars', this.chars().map(x => x.id === c.id ? c : x)); } const s = this.sim; this.write('world', { time: s.time, orgs: s.orgs, souls: s.souls, graves: s.graves, soulN: s.soulN, fallen: s.fallen, terrain: s.terrainSave() }); s.soulsDirty = 0; }
  leave() { if (this.soul) { const S = this.soul; this.soul = null; this.p = null; this.sim.leaveGuest(S); S.local = 1; this.save(); return; } if (this.p) { if (!this.p.wiped) this.sim.leave(this.p); this.p = null; this.save(); } }
  update(dt) { if (!this.p) return; this.acc = Math.min(this.acc + dt, .15); while (this.acc >= 1 / TICK) { this.acc -= 1 / TICK; this.sim.step1(); if (!this.p || this.p.wiped) { if (this.soul && this.sim.souls[this.soul.id]) { if (this.p?.wiped) this.p = null; return; } this.soul = null; this.p = null; this.save(); return; } } if (this.p.mustSave || this.sim.soulsDirty) this.save(); if ((this.saveT += dt) > 8) { this.saveT = 0; this.save(); } }
}
export class SocketNet {
  constructor(url, on, ready, fail) { this.on = on; this.kind = 'online'; this.list = []; const w = this.ws = new WebSocket(url); w.onmessage = e => { const m = JSON.parse(e.data); if (m.t === 'chars') { this.list = m.list; this.mem = m.graves; ready?.(); ready = null; on(m); } else on(m); }; w.onclose = e => { on({ t: 'closed', code: e.code }); }; w.onerror = () => fail?.(); w.onopen = () => { w.send(JSON.stringify({ t: 'hello', token: keep.get('token'), pass: keep.get('pass') })); }; }
  chars() { return this.list; } graves() { return this.mem || []; } create(o) { this.raw({ t: 'create', o }); }  remove(id) { this.raw({ t: 'remove', id }); } play(id) { this.last = id; this.raw({ t: 'play', id }); } close() { this.ws.onclose = null; this.ws.close(); } key() { return keep.get('token'); } stranger() { this.raw({ t: 'stranger' }); } raw(m) { if (this.ws.readyState === 1) this.ws.send(JSON.stringify(m)); } send(m) { this.raw(m); } save() {} leave() { this.raw({ t: 'leave' }); } update() {}
  token(t) { if (t !== keep.get('token')) keep.set('pass', ''); keep.set('token', t); } pass(s) { keep.set('pass', s); }
}
