// Keeping what people have made. Every write goes to a second file first; copies are kept by the hour and by the day; and a
// damaged file is set aside and replaced by the newest good copy, never by an empty world.
import fs from 'node:fs'; import path from 'node:path'; import crypto from 'node:crypto';
const read = f => { const d = JSON.parse(fs.readFileSync(f, 'utf8')); if (!d || typeof d.accounts !== 'object') throw new Error('not a save'); return d; };
export class Store {
  constructor(dir, id) { this.dir = dir; this.id = id; this.file = path.join(dir, id + '.json'); this.bak = path.join(dir, 'backups'); fs.mkdirSync(this.bak, { recursive: true }); }
  copies() { return fs.readdirSync(this.bak).filter(f => f.startsWith(this.id + '-') && f.endsWith('.json')).sort().reverse(); }
  load() { const had = fs.existsSync(this.file); if (had) try { return read(this.file); } catch (e) { fs.renameSync(this.file, this.file + '.damaged-' + Date.now()); console.error('save file was damaged and has been set aside:', e.message); } for (const f of this.copies()) try { const d = read(path.join(this.bak, f)); console.error('restored', f); return d; } catch { /* try the one before */ } return { accounts: {}, world: {} }; }
  save(db) { const s = JSON.stringify(db), tmp = this.file + '.tmp', fd = fs.openSync(tmp, 'w'); try { fs.writeSync(fd, s); fs.fsyncSync(fd); } finally { fs.closeSync(fd); } fs.renameSync(tmp, this.file); const h = new Date().toISOString().slice(0, 13); if (h !== this.hour) { this.hour = h; fs.copyFileSync(this.file, path.join(this.bak, `${this.id}-${h}.json`)); this.thin(); } }
  /** The last 24 hourly copies, and one a day for 30 days before that. */
  thin() { const days = new Set(); this.copies().forEach((f, i) => { if (i < 24) return; const d = f.slice(this.id.length + 1, this.id.length + 11); if (days.has(d) || days.size >= 30) fs.rmSync(path.join(this.bak, f), { force: true }); else days.add(d); }); }
  /** False when saves sit on the same disk as the program, which many hosts wipe on restart. */
  lasting() { try { return fs.statSync(this.dir).dev !== fs.statSync('/').dev; } catch { return false; } }
}
/** A signed note saying "this device has already been checked", good even if the account list is lost. */
export function passes(dir, secret) { const f = path.join(dir, 'pass.key'); let k = secret; if (!k) { try { k = fs.readFileSync(f, 'utf8'); } catch { k = crypto.randomBytes(32).toString('hex'); fs.writeFileSync(f, k, { mode: 0o600 }); } } const sign = tk => crypto.createHmac('sha256', 'pass:' + k).update(tk).digest('base64url'); return { give: sign, ok: (tk, s) => { if (typeof s !== 'string' || typeof tk !== 'string') return false; const a = Buffer.from(sign(tk)), b = Buffer.from(s); return a.length === b.length && crypto.timingSafeEqual(a, b); } }; }
