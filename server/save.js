// Keeping what people have made. Every write goes to a second file first; copies are kept by the hour and by the day; and a
// damaged file is set aside and replaced by the newest good copy, never by an empty world.
import zlib from 'node:zlib'; import fs from 'node:fs'; import path from 'node:path'; import crypto from 'node:crypto';
const read = f => { const d = JSON.parse(fs.readFileSync(f, 'utf8')); if (!d || typeof d.accounts !== 'object') throw new Error('not a save'); return d; };
export class Store {
  constructor(dir, id) { this.dir = dir; this.id = id; this.file = path.join(dir, id + '.json'); this.bak = path.join(dir, 'backups'); fs.mkdirSync(this.bak, { recursive: true }); }
  copies() { return fs.readdirSync(this.bak).filter(f => f.startsWith(this.id + '-') && f.endsWith('.json')).sort().reverse(); }
  /** The copies, newest first, each read when it is asked for. */
  files() { return this.copies().map(f => () => read(path.join(this.bak, f))); }
  load() { const had = fs.existsSync(this.file); if (had) try { return read(this.file); } catch (e) { fs.renameSync(this.file, this.file + '.damaged-' + Date.now()); console.error('save file was damaged and has been set aside:', e.message); } for (const f of this.copies()) try { const d = read(path.join(this.bak, f)); console.error('restored', f); return d; } catch { /* try the one before */ } return { accounts: {}, world: {} }; }
  save(db) { this.n = (this.n || 0) + 1; this.again = null; const s = JSON.stringify(db), tmp = this.file + '.tmp', fd = fs.openSync(tmp, 'w'); try { fs.writeSync(fd, s); fs.fsyncSync(fd); } finally { fs.closeSync(fd); } fs.renameSync(tmp, this.file); this.copy(); }
  /** The same without holding anybody up: gathered a few people at a time between two ticks of the world, written in the background. */
  async saveSoon(db) {
    if (this.busy) return this.again = db; this.busy = true; const n = this.n = (this.n || 0) + 1; try {
      const parts = [], rest = JSON.stringify({ ...db, accounts: undefined }); let t = performance.now(); for (const k of Object.keys(db.accounts)) { if (!db.accounts[k]) continue; parts.push(JSON.stringify(k) + ':' + JSON.stringify(db.accounts[k])); if (performance.now() - t > 4) { await new Promise(r => setImmediate(r)); t = performance.now(); } }
      const tmp = this.file + '.next', f = await fs.promises.open(tmp, 'w'); try { await f.writeFile('{"accounts":{' + parts.join(',') + '}' + (rest === '{}' ? '' : ',' + rest.slice(1, -1)) + '}'); await f.sync(); } finally { await f.close(); } if (this.n !== n) { fs.rmSync(tmp, { force: true }); return; } /* somebody saved outright in the meantime */ fs.renameSync(tmp, this.file); this.copy();
    } finally { this.busy = false; const a = this.again; this.again = null; if (a) this.saveSoon(a).catch(e => console.error('save failed', e.message)); }
  }
  copy() { const h = new Date().toISOString().slice(0, 13); if (h !== this.hour) { this.hour = h; fs.copyFileSync(this.file, path.join(this.bak, `${this.id}-${h}.json`)); this.thin(); } }
  /** The last 24 hourly copies, and one a day for 30 days before that. */
  thin() { const days = new Set(); this.copies().forEach((f, i) => { if (i < 24) return; const d = f.slice(this.id.length + 1, this.id.length + 11); if (days.has(d) || days.size >= 30) fs.rmSync(path.join(this.bak, f), { force: true }); else days.add(d); }); }
  /** False when saves sit on the same disk as the program, which many hosts wipe on restart. */
  lasting() { try { return fs.statSync(this.dir).dev !== fs.statSync('/').dev; } catch { return false; } }
}
/** A signed note saying "this device has already been checked", good even if the account list is lost. */
export function passes(dir, secret) { const f = path.join(dir, 'pass.key'); let k = secret; if (!k) { try { k = fs.readFileSync(f, 'utf8'); } catch { k = crypto.randomBytes(32).toString('hex'); fs.writeFileSync(f, k, { mode: 0o600 }); } } const sign = tk => crypto.createHmac('sha256', 'pass:' + k).update(tk).digest('base64url'); const seal = s => crypto.createHmac('sha256', 'copy:' + k).update(s).digest('base64url'), same = (a, b) => { a = Buffer.from(String(a)); b = Buffer.from(String(b)); return a.length === b.length && crypto.timingSafeEqual(a, b); };
  return { copy: o => { const d = zlib.deflateRawSync(JSON.stringify(o)).toString('base64url'); return d + '.' + seal(d); }, open: s => { try { const [d, g] = String(s).split('.'); if (!g || !same(seal(d), g)) return null; return JSON.parse(zlib.inflateRawSync(Buffer.from(d, 'base64url'), { maxOutputLength: 1 << 20 }).toString()); } catch { return null; } }, give: sign, ok: (tk, s) => { if (typeof s !== 'string' || typeof tk !== 'string') return false; const a = Buffer.from(sign(tk)), b = Buffer.from(s); return a.length === b.length && crypto.timingSafeEqual(a, b); } }; }
/** Until 0.23, closing the game while dying could end a character for good. This looks for everybody that happened to, finds them in the
 *  kept copies, and gives them back to whoever they belonged to. Runs once. */
export const WRONGED = /^(Abandoned while dying|Died of their wounds)$/;
export function rescue(store, db, max = 60) {
  if (db.rescued) return []; db.rescued = Date.now(); const G = (db.world?.graves || []).filter(g => WRONGED.test(g.cause || '')), out = []; if (!G.length) return out; const want = new Map(G.map(g => [g.name, g]));
  for (const f of store.copies().slice(0, max)) { if (!want.size) break; let d; try { d = read(path.join(store.bak, f)); } catch { continue; } for (const [k, a] of Object.entries(d.accounts)) for (const c of a.chars || []) { const g = want.get(c.name); if (!g || c.path !== g.path || c.dead || c.sealed || c.lvl > g.lvl || c.lvl < g.lvl - 6) continue; want.delete(c.name); const A = db.accounts[k] ||= { chars: [], made: Date.now() }; if (A.chars.length >= 6 || A.chars.some(x => x.id === c.id)) continue; if (db.gone) delete db.gone[c.id]; c.dying = 0; c.dead = 0; c.lives = Math.max(1, c.lives ?? 1); c.owner = k; c.fell = { by: 'closing the game at the wrong moment, which was our fault', k: 'left' }; A.chars.push(c); db.world.graves = db.world.graves.filter(x => x !== g); out.push(c.name); } }
  return out;
}
/** Every character belongs to exactly one key. Stamped when made, checked whenever it is used; anything ambiguous goes to whoever had it first. */
export function claim(accounts) { const seen = new Map(), out = []; const L = Object.entries(accounts); for (const [k, a] of L) for (const c of a.chars) if (c.owner === k) seen.set(c.id, k); for (const [k, a] of L) a.chars = a.chars.filter(c => { const o = seen.get(c.id); if (o && o !== k) { out.push(c.name); return false; } if (c.owner && c.owner !== k && accounts[c.owner]) { out.push(c.name); return false; } seen.set(c.id, k); c.owner = k; return true; }); return out; }
/** Things put right by hand for one person: who (their name, not written out here), what, and what they are told. Each is done once, wherever they
 *  are found, and tried again at every start until they are. Nothing else about them changes. */
export const AMENDS = [{ id: 'leg-1', who: '6bdf63603974c56570d2', limbs: ['legL', 'legR'], until: Date.UTC(2027, 1, 1), say: 'Your leg is back, and it is yours. Sorry about that.' }, { id: 'lives-1', who: '6bdf63603974c56570d2', lives: 3, heal: ['legL', 'legR'], until: Date.UTC(2027, 1, 1), say: 'All three of your lives are back.' }, { id: 'bond-1', who: 'a72634817c14dc1eda5e', with: '5c9fb5bef586b3410e3f', eaten: 1, until: Date.UTC(2027, 5, 1), say: 'Only one piece of whoever lives in you is really in there. The others are out in the world again.' }];
/** People to be brought back from before they were wiped (`back.js`), each with the spellings they were asked for by. */
export const BACK = [{ id: 'back-1', who: [['6bdf63603974c56570d2', '719ce579a08af379fee1'], ['a68f2b786f751641f888']], before: Date.UTC(2027, 0, 2, 6), until: Date.UTC(2027, 0, 16), say: 'You are back, exactly as you were shortly before it ended.' }];
export const whoIs = n => crypto.createHash('sha256').update('amends:' + String(n).trim().toLowerCase()).digest('hex').slice(0, 20);
/** Two people in one body, whichever of them is which. How much was swallowed is corrected; what that leaves over is lost in the world again. */
function bond(db, A, now, did, out) {
  const is = (n, w) => n && whoIs(n) === w, all = Object.values(db.accounts).flatMap(a => a.chars || []); for (const S of Object.values(db.world?.souls || {})) { if (S.dead || !S.host) continue; const c = all.find(c => c.id === S.host && !c.dead), H = [c?.name, S.hostName], G = [S.ch?.name, S.name], fit = (x, y) => H.some(n => is(n, x)) && G.some(n => is(n, y)); if (!c || !fit(A.who, A.with) && !fit(A.with, A.who)) continue; const left = Math.max(0, (S.eaten || 0) - A.eaten); if (left) { S.eaten = A.eaten; S.hid = (S.hid || 0) + left; S.grip = 0; c.used = A.eaten; c.note = c.note && c.note !== A.say ? c.note + ' ' + A.say : A.say; out.push(A.id); } did[A.id] = now; return; }
}
export function amend(db, L = AMENDS, now = Date.now(), store = null) {
  const did = db.amends ||= {}, out = [], put = (c, A, K) => { for (const k of K.filter(k => c.lost?.[k])) { delete c.lost[k]; if (c.body) c.body[k] = 100; } if (A.lives) c.lives = A.lives; c.note = c.note && c.note !== A.say ? c.note + ' ' + A.say : A.say; did[A.id] = now; out.push(A.id); };
  for (const A of L) {
    if (did[A.id] || now > A.until) continue; if (A.with) { bond(db, A, now, did, out); continue; } for (const a of Object.values(db.accounts)) for (const c of a.chars || []) { if (whoIs(c.name) !== A.who || c.dead) continue; const K = (A.limbs || []).filter(k => c.lost?.[k]); if (K.length || A.lives && (c.lives ?? 3) < A.lives) put(c, A, K); else did[A.id] = now; }
    /* gone for good in the meantime: the newest copy that still has them, and only if they died rather than being given up */ if (did[A.id] || !A.lives || !store) continue; const g = (db.world?.graves || []).find(g => whoIs(g.name) === A.who); if (!g) continue;
    find: for (const f of store.copies()) { let d; try { d = read(path.join(store.bak, f)); } catch { continue; } for (const [k, a] of Object.entries(d.accounts)) for (const c of a.chars || []) { if (whoIs(c.name) !== A.who || c.dead || c.sealed || c.path !== g.path) continue; const B = db.accounts[k] ||= { chars: [], made: now }; if (B.chars.some(x => x.id === c.id)) continue; if (db.gone) delete db.gone[c.id]; c.dying = 0; c.dead = 0; c.owner = k; put(c, A, A.heal || []); B.chars.push(c); db.world.graves = db.world.graves.filter(x => x !== g); if (B.mourn?.name === g.name) delete B.mourn; break find; } }
  } return out;
}
