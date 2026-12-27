// Multiplayer host: static files, WebSocket sessions, and atomic saves with backups.
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import crypto from 'node:crypto'; import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws'; import { World, newProfile, repairProfile, TICK } from '../shared/world.js';
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

export class Store {
  constructor(dir) { this.dir = dir; fs.mkdirSync(dir, { recursive: true }); }
  file(id) { return path.join(this.dir, id + '.json'); }
  save(id, data) { const f = this.file(id), body = JSON.stringify(data), sum = crypto.createHash('sha256').update(body).digest('hex'), tmp = f + '.tmp'; fs.writeFileSync(tmp, sum + '\n' + body); if (this.read(f)) fs.copyFileSync(f, f + '.bak'); fs.renameSync(tmp, f); }
  read(f) { try { const s = fs.readFileSync(f, 'utf8'), i = s.indexOf('\n'), body = s.slice(i + 1); return crypto.createHash('sha256').update(body).digest('hex') === s.slice(0, i) ? JSON.parse(body) : null; } catch { return null; } }
  load(id) { return this.read(this.file(id)) || this.read(this.file(id) + '.bak'); }
}
export function serve({ port = 8080, dir = path.join(root, 'saves'), rand } = {}) {
  const store = new Store(dir), names = store.load('_names') || {}, world = new World({ crews: store.load('_crews') || {}, rand }), online = new Map(), lingering = new Map();
  const srv = http.createServer((q, r) => { const u = q.url.split('?')[0]; if (u !== '/' && u !== '/index.html') { r.writeHead(404).end(); return; } try { const h = fs.readFileSync(path.join(root, 'dist/index.html'), 'utf8').replace('<body>', '<body data-server="1">'); r.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(h); } catch { r.writeHead(500).end('Run "npm run build" first.'); } });
  const wss = new WebSocketServer({ server: srv, maxPayload: 4096 }), idOf = t => crypto.createHash('sha256').update(t).digest('hex').slice(0, 32), persist = s => { try { store.save(s.id, world.saveOf(s.p)); } catch (e) { console.error('save failed', e.message); } };
  wss.on('connection', ws => {
    let s = null, budget = 60; const tx = o => ws.readyState === 1 && ws.send(JSON.stringify(o)), refill = setInterval(() => { budget = Math.min(120, budget + 60); }, 1000); ws.on('pong', () => { if (s && ws.pingAt) s.p.lag = Math.min(.15, (s.p.lag * 3 + (performance.now() - ws.pingAt) / 1000) / 4); });
    ws.on('message', raw => {
      if (--budget < 0) { if (budget < -200) ws.close(1008, 'flood'); return; } let m; try { m = JSON.parse(raw); } catch { return; } if (!m || typeof m !== 'object') return;
      if (s) { try { world.handle(s.p.id, m); } catch (e) { console.error('message', m.t, e); } return; }
      if (m.t !== 'join' || typeof m.token !== 'string' || !/^[\w-]{20,64}$/.test(m.token)) return; const id = idOf(m.token), old = online.get(id); if (old) { persist(old); old.ws.s = null; old.ws.close(4001, 'Signed in elsewhere'); world.removePlayer(old.p.id); online.delete(id); }
      const lg = lingering.get(id); let p; if (lg) { clearTimeout(lg.timer); lingering.delete(id); p = lg.p; p.known.clear(); p.inq = []; p.ack = 0; p.dirty = true; }
      else { let prof = repairProfile(store.load(id)); if (!prof) { if (!m.create) return tx({ t: 'new' }); prof = newProfile(m.create); const k = prof.name.toLowerCase(); if (prof.name === 'Nameless' || prof.name.length < 2 || (Object.hasOwn(names, k) && names[k] !== id)) return tx({ t: 'err', m: 'That name is taken or too short.' }); names[k] = id; store.save('_names', names); } p = world.addPlayer(prof); }
      s = ws.s = { id, p, ws }; online.set(id, s); persist(s); tx({ t: 'joined' });
    });
    // A dropped connection keeps the character in the world briefly, so a reconnect resumes in place and logging out does not dodge a fight.
    ws.on('close', () => { clearInterval(refill); if (!ws.s || online.get(s?.id) !== s) return; online.delete(s.id); persist(s); const L = { p: s.p, timer: setTimeout(() => { persist(s); world.removePlayer(s.p.id); lingering.delete(s.id); }, 10000) }; lingering.set(s.id, L); }); ws.on('error', () => {});
  });
  let last = performance.now(), acc = 0, n = 0; const loop = setInterval(() => {
    const now = performance.now(); acc = Math.min(.25, acc + (now - last) / 1000); last = now; let did = false; while (acc >= TICK) { acc -= TICK; try { world.step(TICK); } catch (e) { console.error('step', e); } n++; did = true; }
    if (!did) return; for (const s of online.values()) if (s.ws.readyState === 1 && s.ws.bufferedAmount < 1e5) { s.ws.send(JSON.stringify(world.snapshot(s.p))); if (n % 30 === 0) { s.ws.pingAt = performance.now(); s.ws.ping(); } } world.endTick();
  }, 8), saver = setInterval(() => { online.forEach(persist); store.save('_crews', world.crews); }, 20000);
  const stop = () => { clearInterval(loop); clearInterval(saver); online.forEach(persist); lingering.forEach((l, id) => { clearTimeout(l.timer); persist({ id, p: l.p }); }); store.save('_crews', world.crews); wss.clients.forEach(c => c.terminate()); wss.close(); srv.close(); };
  return new Promise(ok => srv.listen(port, () => ok({ port: srv.address().port, world, stop, store })));
}
if (process.argv[1] === fileURLToPath(import.meta.url)) { const s = await serve({ port: +process.env.PORT || 8080, dir: process.env.SAVES || undefined }); console.log(`Saltgrave is listening on http://localhost:${s.port}`); for (const k of ['SIGINT', 'SIGTERM']) process.on(k, () => { s.stop(); process.exit(0); }); }
