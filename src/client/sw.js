// The part of the installed game that stays on the device. With a connection everything comes fresh from the server, so nobody ever plays an
// old version; without one, the last complete copy opens and solo still works. The server fills in the list and the version.
const BUILD = '__BUILD__', LIST = ['__LIST__'], NAME = 'game-' + BUILD, KEPT = new Set(LIST);
/* all of it or none of it: half a game is worse than an old one */
addEventListener('install', e => e.waitUntil((async () => { const c = await caches.open(NAME); for (let i = 0; i < LIST.length; i += 8) await Promise.all(LIST.slice(i, i + 8).map(async u => { const r = await fetch(u, { cache: 'no-cache' }); if (!r.ok) throw new Error(u); await c.put(u, r); })); await skipWaiting(); })()));
addEventListener('activate', e => e.waitUntil((async () => { for (const k of await caches.keys()) if (k.startsWith('game-') && k !== NAME) await caches.delete(k); await clients.claim(); })()));
addEventListener('fetch', e => {
  const u = new URL(e.request.url), at = decodeURIComponent(u.pathname); if (e.request.method !== 'GET' || u.origin !== location.origin || !KEPT.has(at)) return; const kept = () => caches.match(at);
  e.respondWith(fetch(e.request).then(async r => r.status >= 500 && await kept() || r, async err => { const r = await kept(); if (r) return r; throw err; }));
});
