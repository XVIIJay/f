// Two transports, one protocol. Solo play runs the full authoritative simulation in the page.
import { Sim } from '../engine/sim.js';
import { TICK } from '../engine/rules.js';
const KEY = 'cursebound.v1.';
export class LocalNet {
  constructor(pack, zones, on) { this.pack = pack; this.on = on; this.kind = 'solo'; const w = this.read('world') || {}; this.sim = new Sim(pack, { zones, time: w.time, orgs: w.orgs, souls: w.souls, graves: w.graves, soulN: w.soulN, sandbox: true, fallen: w.fallen }); this.sim.onWipe = c => this.write('chars', this.chars().filter(x => x.id !== c.id)); this.sim.onSeal = c => this.write('chars', this.chars().map(x => x.id === c.id ? c : x)); this.acc = 0; this.saveT = 0; }
  read(k) { try { return JSON.parse(localStorage.getItem(KEY + this.pack.id + '.' + k)); } catch { return this.mem?.[k] ?? null; } }
  write(k, v) { (this.mem ||= {})[k] = v; try { localStorage.setItem(KEY + this.pack.id + '.' + k, JSON.stringify(v)); } catch { /* storage blocked: progress lasts for this visit */ } }
  chars() { return (this.read('chars') || []).map(c => this.sim.souls[c.sealed] ? { ...this.sim.souls[c.sealed].ch, soulInfo: this.info(this.sim.souls[c.sealed]) } : c); }
  info(S) { return { eaten: S.eaten, total: S.total, host: S.hostName, left: S.loose.length, vm: S.vm, vmC: S.vmC }; } graves() { return this.sim.graves; }
  fate(path) { this.f = this.sim.rollFate(path); this.on({ t: 'fate', ...this.f }); }
  create(o) { const c = this.sim.newChar(o, o.fate ? this.f : null); this.write('chars', [...this.chars().filter(x => x.id !== c.id), c].slice(-6)); this.play(c.id); }
  remove(id) { this.write('chars', this.chars().filter(c => c.id !== id)); }
  play(id) { const c = this.chars().find(c => c.id === id); if (!c || c.sealed) return; this.p = this.sim.join(c, m => this.on(m)); }
  send(m) { if (this.p) this.sim.input(this.p, m); }
  save() { if (this.p && !this.p.wiped) { const c = this.sim.save(this.p); this.p.mustSave = 0; this.write('chars', this.chars().map(x => x.id === c.id ? c : x)); } const s = this.sim; this.write('world', { time: s.time, orgs: s.orgs, souls: s.souls, graves: s.graves, soulN: s.soulN, fallen: s.fallen }); s.soulsDirty = 0; }
  leave() { if (this.p) { if (!this.p.wiped) this.sim.leave(this.p); this.p = null; this.save(); } }
  update(dt) { if (!this.p) return; this.acc = Math.min(this.acc + dt, .15); while (this.acc >= 1 / TICK) { this.acc -= 1 / TICK; this.sim.step1(); if (!this.p || this.p.wiped) { this.p = null; this.save(); return; } } if (this.p.mustSave || this.sim.soulsDirty) this.save(); if ((this.saveT += dt) > 8) { this.saveT = 0; this.save(); } }
}
export class SocketNet {
  constructor(url, on, ready, fail) { this.on = on; this.kind = 'online'; this.list = []; const w = this.ws = new WebSocket(url); w.onmessage = e => { const m = JSON.parse(e.data); if (m.t === 'chars') { this.list = m.list; this.mem = m.graves; ready?.(); ready = null; on(m); } else on(m); }; w.onclose = () => { on({ t: 'closed' }); }; w.onerror = () => fail?.(); w.onopen = () => { let t; try { t = localStorage.getItem(KEY + 'token'); } catch {} w.send(JSON.stringify({ t: 'hello', token: t })); }; }
  chars() { return this.list; } graves() { return this.mem || []; } fate(path) { this.raw({ t: 'fate', path }); } create(o) { this.raw({ t: 'create', o }); } remove(id) { this.raw({ t: 'remove', id }); } play(id) { this.raw({ t: 'play', id }); } raw(m) { if (this.ws.readyState === 1) this.ws.send(JSON.stringify(m)); } send(m) { this.raw(m); } save() {} leave() { this.raw({ t: 'leave' }); } update() {}
  token(t) { try { localStorage.setItem(KEY + 'token', t); } catch {} }
}
