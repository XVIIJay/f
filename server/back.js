// Bringing people back from before they were wiped, out of the hourly copies. Runs while the server starts, before the world exists, so that whoever is
// brought back is simply there, together with whoever lives in them.
const alive = c => c && !c.dead;
/** What the copies still know about people who are not there any more: everybody `want` says yes to, each from the newest copy that has them. */
export function lost(db, copies, want) {
  const here = new Set(Object.values(db.accounts).flatMap(a => a.chars || []).filter(alive).map(c => c.id)), L = new Map();
  for (const [i, load] of copies.entries()) { const d = load(); if (!d) continue; for (const [k, a] of Object.entries(d.accounts || {})) for (const c0 of a.chars || []) { const c = d.world?.souls?.[c0.sealed]?.ch || c0; if (!alive(c) || here.has(c.id) || !want(c)) continue; const q = L.get(c.id); if (q) q.in.push(i); else L.set(c.id, { id: c.id, key: k, name: c.name, lvl: c.lvl, at: db.gone?.[c.id] || 0, in: [i] }); } }
  return [...L.values()];
}
/** Put them back as they were in that copy. Those who were in the world together come from the same one, so that nothing between them is half true. */
export function bringBack(db, people, copies, say, now = Date.now()) {
  const out = [], W = db.world ||= {}; W.souls ||= {}; if (!people.length) return out; const one = people[0].in.find(i => people.every(p => p.in.includes(i))), from = people.map(p => [p, one ?? p.in[0]]), got = [];
  for (const [p, i] of from) { const d = copies[i](), a = d.accounts[p.key], c0 = a.chars.find(c => (d.world?.souls?.[c.sealed]?.ch || c).id === p.id), S = d.world?.souls?.[c0.sealed]; got.push({ d, key: p.key, c: S?.ch || c0, S }); }
  /* relics first: whoever carries one asks for it */ for (const { c, S } of got) { if (!S) { delete c.sealed; continue; } const other = Object.values(W.souls).find(s => s.kind === 'player' && !s.dead && s.id !== S.id); if (other) { /* somebody else holds that place by now: they come back as a person */ delete c.sealed; continue; } W.souls[S.id] = S; }
  for (const { d, key, c } of got) {
    const B = db.accounts[key] ||= { chars: [], made: now }; B.chars = B.chars.filter(x => x.id !== c.id); B.chars.push(c); c.owner = key; c.dead = 0; c.dying = 0; c.lives = Math.max(1, c.lives ?? 1); c.note = say; if (db.gone) delete db.gone[c.id]; if (c.org && !W.orgs?.[c.org]?.members?.[c.id]) c.org = null;
    if (c.soul) { const S = d.world?.souls?.[c.soul], cur = W.souls[c.soul], twin = Object.values(W.souls).find(s => s !== cur && s.kind === 'npc' && s.name === S?.name && !s.dead); let ok = false;
      if (S?.kind === 'player') ok = cur && (!cur.host || cur.host === c.id); else if (S) { if (cur) ok = cur.host === c.id || !cur.host; else ok = !twin?.host; if (ok && cur?.host !== c.id) { /* the one that took its place was never found by anybody */ if (twin) delete W.souls[twin.id]; W.souls[S.id] = S; if (W.fallen) delete W.fallen[S.name]; } }
      if (ok) { const N = W.souls[c.soul]; N.host = c.id; N.hostName = c.name; N.eaten = S.eaten; N.hid = S.hid; N.loose = S.loose; N.riseT = N.grip = 0; } else { c.soul = null; c.used = 0; } }
    let n = 0; W.graves = (W.graves || []).filter(g => !(g.cid === c.id || !g.cid && g.name === c.name && g.path === c.path && g.lvl >= c.lvl && !n++)); W.tombs = (W.tombs || []).filter(t => t.id !== 'p' + c.id); if (B.mourn && (B.mourn.cid === c.id || B.mourn.name === c.name)) delete B.mourn; out.push(c.id);
  }
  /* a relic whose carrier is not there is lying about somewhere */ const all = new Set(Object.values(db.accounts).flatMap(a => a.chars || []).filter(alive).map(c => c.id + ' ' + c.soul)); for (const { S } of got) if (S && W.souls[S.id] === S && S.host && !all.has(S.host + ' ' + S.id)) { S.host = S.hostName = S.vow = null; S.hid = (S.hid || 0) + (S.eaten || 0); S.eaten = 0; }
  return out;
}
/** Every wipe that has been asked to be undone. `L`: { id, who: [one or more spellings, as fingerprints], ... }. Each person is done once, and only for a wipe from before `before`:
 *  whatever happens to them afterwards is theirs again. */
export function undo(db, L, copies, print, now = Date.now()) {
  const did = db.amends ||= {}, out = []; const memo = new Map(), C = copies.map((f, i) => () => { if (!memo.has(i)) { let d = null; try { d = f(); } catch { /* a damaged copy is no copy */ } memo.set(i, d); } const d = memo.get(i); return d && structuredClone(d); });
  for (const A of L) { const open = A.who.filter((w, i) => !did[A.id + ':' + i]); if (!open.length || now > A.until) continue; const F = lost(db, C, c => open.some(w => w.includes(print(c.name)))).filter(p => p.at && p.at < A.before), pick = open.map(w => F.filter(p => w.includes(print(p.name))).sort((a, b) => b.lvl - a.lvl || b.at - a.at)[0]).filter(Boolean); if (!pick.length) continue; bringBack(db, pick, C, A.say, now); A.who.forEach((w, i) => { if (pick.some(p => w.includes(print(p.name)))) did[A.id + ':' + i] = now; }); out.push(`${A.id}: ${pick.length} of ${open.length}`); }
  return out;
}
