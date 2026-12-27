# Saltgrave

An original 2D pixel-art action RPG. The sea walked out of a port city nine years ago, and some of it never got the message.

One authoritative simulation (`shared/world.js`) runs both in a Node server for multiplayer and inside the browser for solo play.

```
npm install
npm run build       # writes dist/index.html, a single file you can open directly for solo play
npm start           # multiplayer at http://localhost:8080 (PORT and SAVES can be set)
npm test
node scripts/balance.js 20 marrow   # scripted fighters against one boss
```

| Path | What it holds |
| --- | --- |
| `shared/data.js` | All content: stats, weapons, abilities, skill trees, items, enemies, quests |
| `shared/map.js` | Deterministic world map, collision and movement |
| `shared/world.js` | Combat, injuries, AI, progression, quests, social rules, snapshots |
| `shared/abilities.js` | Behaviour of each Calling ability and High Water |
| `client/` | Sprites, renderer, input and prediction, interface, sound |
| `server/index.js` | HTTP, WebSocket sessions, reconnects, checksummed saves with backups |

Design notes are in `docs/DESIGN.md`. What is and is not finished is in `docs/CHECKLIST.md`.
Controls are listed in the in-game Help tab.
