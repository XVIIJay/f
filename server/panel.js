// Who may use the powers in src/engine/admin.js. It is opened by typing a command into the chat box that only its owner knows. That command
// is never written down here, in the client, in a log or in a message: it lives in the host's settings (ADMIN_COMMAND), or, for the ones
// handed out to others, as a keyed fingerprint in the data directory. Whatever starts with a slash goes to this file and never to the chat.
import crypto from 'node:crypto'; import fs from 'node:fs'; import path from 'node:path';
export const HELP = 'Commands: /w world, /n nearby, /p party, /invite name, /leave (your party), /who';
const BUILTIN = /^(w|world|n|near|p|party|who|invite|leave|admin|kick|ban|unban|announce|restart)$/, LEAST = 6;
const norm = s => String(s ?? '').normalize('NFKC').trim().replace(/^\/+\s*/, '').replace(/\s+/g, ' ').toLowerCase();
/** Long enough not to be guessed or typed by accident, and not something the chat already understands. */
export const fit = s => { const t = norm(s); return t.length >= LEAST && t.length <= 80 && !BUILTIN.test(t.split(' ')[0]); };
export class Panel {
  constructor({ dir, db, sim, env = process.env.ADMIN_COMMAND || '', adminKey = '', limits, live, quiet }) {
    this.dir = dir; this.db = db; this.sim = sim; this.L = limits; this.live = live; this.adminKey = adminKey.length >= 12 ? adminKey : ''; const f = path.join(dir, 'panel.key'); try { this.key = fs.readFileSync(f); } catch { /* first start */ } if (!(this.key?.length >= 32)) { this.key = crypto.randomBytes(32); fs.writeFileSync(f, this.key, { mode: 0o600 }); }
    this.main = fit(env) ? this.mark(norm(env)) : null; if (env && !this.main && !quiet) console.warn('ADMIN_COMMAND is ignored: use at least six characters, and do not begin with a word the chat already knows.'); db.codes = Array.isArray(db.codes) ? db.codes : []; db.keepers = Array.isArray(db.keepers) ? db.keepers : []; this.log = [];
  }
  mark(t) { return crypto.createHmac('sha256', this.key).update(t).digest('hex'); }
  same(a, b) { return !!a && !!b && a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b)); }
  /** What this text opens, if anything. Every candidate is compared, whichever one it is. */
  match(text) { const raw = String(text ?? '').trim(), h = this.mark(norm(raw)); let hit = this.same(h, this.main) ? { boss: 1, id: 0, n: 'Owner' } : null; for (const c of this.db.codes) if (this.same(h, c.h) && !hit) hit = { boss: 0, id: c.id, n: c.n }; const k = /^\/admin\s+(\S+)$/.exec(raw)?.[1]; if (this.adminKey && k && this.same(this.mark(k), this.mark(this.adminKey))) hit = { boss: 1, id: 0, n: 'Owner' }; return hit; }
  /** For the chat: would saying this out loud give something away? */
  secret(text) { return /^\s*[/\\]/.test(text) || !!this.match(text); }
  /** The command itself. A wrong one is answered exactly like any other line the chat does not understand. */
  open(s, text, send) {
    const no = () => send({ t: 'chat', k: 'sys', s: HELP }); if (typeof text !== 'string' || text.length > 200 || this.L.over(s.ip, 'ses', 8, 600000)) return no(); const hit = this.match(text); if (!hit) { this.L.hit(s.ip, 'ses', 8, 600000); return no(); }
    s.adm = hit; if (hit.boss && !this.db.keepers.includes(s.key)) this.db.keepers.push(s.key); if (hit.id) { const c = this.db.codes.find(c => c.id === hit.id); c.used = Date.now(); c.by = s.p?.name || c.by; } this.note(s, 'opened the panel'); send({ t: 'panel', boss: hit.boss, me: s.p ? (s.p.hostCh || s.p.ch).id : null });
  }
  allowed(s) { return !!s.adm && (s.adm.boss || this.db.codes.some(c => c.id === s.adm.id)); }
  note(s, did, to) { const e = { at: Date.now(), by: s.soul?.name || s.p?.name || '?', as: s.adm?.n || '', did, to }; this.log.push(e); if (this.log.length > 200) this.log.shift(); fs.appendFile(path.join(this.dir, 'admin.log'), JSON.stringify(e) + '\n', () => {}); }
  find(id) { for (const [key, a] of Object.entries(this.db.accounts)) for (const c of a.chars) if (c.id === id) { const p = [...this.sim.players.values()].find(p => !p.bot && (p.hostCh || p.ch).id === id); return { c, key, p: p || null }; } return null; }
  /** Somebody who was given a command cannot turn it on whoever gave it. */
  reach(s, id) { const f = this.find(String(id)); if (!f) throw new Error('Nobody like that any more'); if (!s.adm.boss && this.db.keepers.includes(f.key) && f.key !== s.key) throw new Error('That one is out of your reach'); return f; }
  handle(s, m, send, tools) {
    if (!this.allowed(s)) { if (s.adm) { s.adm = null; send({ t: 'panel', off: 1 }); } return; } const say = (ok, r, o) => send({ t: 'adm', q: 'did', ok, r, ...o }), taken = n => Object.values(this.db.accounts).some(a => a.chars.some(c => c.name.toLowerCase() === n.toLowerCase())), sim = this.sim, see = id => { const f = this.find(id); if (f) send({ t: 'adm', q: 'see', c: sim.dossier(f.c, f.p), id, mine: f.key === s.key ? 1 : 0 }); };
    try {
      if (m.q === 'list') { const t = String(m.s || '').toLowerCase().slice(0, 30), L = []; for (const [key, a] of Object.entries(this.db.accounts)) for (const c of a.chars) { if (c.dead || c.sealed || t && !c.name.toLowerCase().includes(t)) continue; const p = [...sim.players.values()].find(p => !p.bot && (p.hostCh || p.ch).id === c.id); L.push({ id: c.id, n: c.name, l: c.lvl, p: c.path, on: p ? 1 : 0, me: key === s.key ? 1 : 0, at: c.seenAt || 0, app: c.app }); } L.sort((a, b) => b.on - a.on || b.me - a.me || b.at - a.at); return send({ t: 'adm', q: 'list', L: L.slice(0, 60), of: L.length }); }
      if (m.q === 'see') { this.reach(s, m.id); return see(String(m.id)); }
      if (m.q === 'do') { const inPieces = m.op === 'enter' || m.op === 'seal'; if (inPieces && s.soul) throw new Error('You are in pieces already. Feed them to somebody instead'); { const S = m.op === 'feed' && typeof m.v === 'string' && Object.hasOwn(sim.souls, m.v) && sim.souls[m.v]; if (S && S.kind === 'player') this.reach(s, S.ch.id); } const f = this.reach(s, m.id), was = s.p, r = sim.wield1(f.c, f.p, String(m.op), m.v, { k: m.k, taken, me: s.p }); this.note(s, r, f.c.name); tools.saved(f.key); if (inPieces) { const S = s.soul = sim.souls[was.ch.sealed]; s.p = null; sim.joinGuest(S, send, p => { s.p = p; }); } say(1, r); return f.c.sealed ? undefined : see(f.c.id); }
      if (m.q === 'undo') { const f = this.reach(s, m.id), r = sim.undo1(f.c, f.p); this.note(s, r, f.c.name); tools.saved(f.key); say(1, r); return see(f.c.id); }
      if (m.q === 'world') { const r = sim.worldDo(String(m.op), m.v, { n: m.n, lvl: m.lvl, elite: m.elite, me: s.p }); this.note(s, r); return say(1, r); }
      if (m.q === 'server') {
        const v = String(m.v ?? '').slice(0, 200); if (m.op === 'announce') { if (!v.trim()) throw new Error('Say something'); tools.announce(v.trim()); this.note(s, 'announced'); return say(1, 'Everybody has read it'); } if (m.op === 'restart') { if (!s.adm.boss) throw new Error('Only the owner can do that'); tools.restart(); this.note(s, 'restarted the server'); return say(1, 'Restarting in a minute'); }
        if (m.op === 'log') return send({ t: 'adm', q: 'log', L: this.log.slice(-60).reverse(), bans: tools.bans().length }); if (m.op === 'unban') { const f = this.find(v); if (!f || !tools.unban(f.key)) throw new Error('Not banned'); this.note(s, 'unbanned', f.c.name); say(1, `${f.c.name} may come back`); return; }
        const f = this.reach(s, v); if (f.key === s.key) throw new Error('That is you'); if (m.op === 'kick') { if (!tools.kick(f.key)) throw new Error('They are not here'); this.note(s, 'kicked', f.c.name); return say(1, `${f.c.name} was sent out`); } if (m.op === 'ban') { tools.ban(f.key); this.note(s, 'banned', f.c.name); return say(1, `${f.c.name} is banned`); } if (m.op === 'hush') { if (!f.p) throw new Error('They are not here'); f.p.hushT = Date.now() + 600000; this.note(s, 'muted', f.c.name); return say(1, `${f.c.name} cannot speak for ten minutes`); } throw new Error('No such power');
      }
      if (m.q === 'codes') {
        if (!s.adm.boss) throw new Error('Only the owner can do that'); const C = this.db.codes; if (m.op === 'add') { if (C.length >= 20) throw new Error('Twenty is enough'); if (!fit(m.v)) throw new Error('At least six characters, and not a word the chat already uses'); const h = this.mark(norm(m.v)); if (h === this.main || C.some(c => c.h === h)) throw new Error('That one exists'); C.push({ id: crypto.randomBytes(6).toString('hex'), n: String(m.n || 'Somebody').replace(/[<>\u0000-\u001f]/g, '').trim().slice(0, 24) || 'Somebody', h, at: Date.now() }); this.note(s, 'made a command'); tools.saved(); say(1, 'It works from now on. Write it down: it cannot be shown again'); }
        if (m.op === 'del') { const i = C.findIndex(c => c.id === m.id); if (i < 0) throw new Error('It is gone already'); const [c] = C.splice(i, 1); for (const o of this.live.values()) if (o.adm?.id === c.id) { o.adm = null; o.tell?.({ t: 'panel', off: 1 }); } this.note(s, `took back the command for ${c.n}`); tools.saved(); say(1, `${c.n}'s command does nothing any more`); } return send({ t: 'adm', q: 'codes', L: C.map(({ h, ...c }) => (void h, c)) });
      }
    } catch (e) { if (!(e instanceof Error) || e.constructor !== Error) console.error('panel', m.q, m.op, e); say(0, e.constructor === Error ? e.message : 'That did not work'); }
  }
}
