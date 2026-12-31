// The address players should end up at, once there is one of our own. Browsers keep saves per address, so nobody is simply sent there:
// the old page packs up what this device holds, leaves it here for a moment, and the new page collects it with a code that works once.
import crypto from 'node:crypto';
/** Set this (or SITE_URL) to the full address, https:// included, only once that name is yours. Empty: nothing below does anything. */
export const HOME = '';
const LIFE = 120000, MOST = 40, SIZE = 3 << 20, ID = crypto.randomBytes(12).toString('hex');
const body = (q, max) => new Promise((ok, no) => { const L = []; let n = 0; q.on('data', d => { n += d.length; if (n > max) { no(new Error('too much')); q.destroy(); } else L.push(d); }); q.on('end', () => { try { ok(JSON.parse(Buffer.concat(L).toString())); } catch (e) { no(e); } }); q.on('error', no); });
export class Home {
  constructor(url = process.env.SITE_URL || HOME, { get = fetch, every = 60000 } = {}) { try { const u = new URL(url); this.url = u.protocol === 'https:' || u.hostname === '127.0.0.1' ? u.origin : ''; } catch { this.url = ''; } this.id = ID; this.up = false; this.get = get; this.box = new Map(); if (this.url) { this.look(); this.t = setInterval(() => this.look(), every); this.t.unref?.(); } }
  /** A name counts only while asking it for its status reaches this very process. Until then, and whenever it breaks, everybody stays where they are. */
  async look() { try { const r = await this.get(this.url + '/status', { signal: AbortSignal.timeout(8000) }), was = this.up; this.up = r.ok && (await r.json()).id === this.id; if (this.up !== was) console.log(this.up ? 'players are now sent to ' + this.url : this.url + ' reaches something else'); } catch { this.up = false; } return this.up; }
  get to() { return this.up ? this.url : undefined; }
  stop() { clearInterval(this.t); }
  sweep(now = Date.now()) { for (const [k, o] of this.box) if (o.till < now) this.box.delete(k); }
  /** POST /move with what a device holds: a code back. POST /moved with the code: what was left, once. `join` puts two players' characters together. */
  async serve(q, r, f, { busy, join }) {
    const say = (n, o) => { r.writeHead(n, { 'content-type': 'application/json', 'cache-control': 'no-store', connection: 'close' }); r.end(JSON.stringify(o)); }, ua = crypto.createHash('sha256').update(String(q.headers['user-agent'] || '')).digest('hex');
    if (q.method !== 'POST' || !this.up || busy()) return say(this.up ? 429 : 404, {}); this.sweep(); try {
      if (f === 'move') { if (this.box.size >= MOST) return say(503, {}); const m = await body(q, SIZE); if (!m || typeof m !== 'object') return say(400, {}); const code = crypto.randomBytes(24).toString('hex'); this.box.set(code, { ua, till: Date.now() + LIFE, m }); return say(200, { code }); }
      const m = await body(q, 4096), o = this.box.get(String(m?.code)); this.box.delete(String(m?.code)); if (!o || o.ua !== ua) return say(410, {}); const merged = typeof m.token === 'string' && typeof o.m.me?.token === 'string' && m.token !== o.m.me.token && join(o.m.me.token, m.token), kept = merged === null; return say(200, { ...o.m, me: merged || kept ? null : o.m.me, spare: kept ? o.m.me : undefined });
    } catch { if (!r.headersSent) say(400, {}); }
  }
}
