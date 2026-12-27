# Architecture

```
src/engine/   rules and simulation; no DOM, no proper nouns
src/client/   rendering, input, interface, audio
src/packs/    content packs (data only) and shared generic items
src/pack.js   names the pack that ships
server/       static files, WebSocket, persistence
tools/        content validation, build, protected-term scan
licensed/     git-ignored; optional packs that need permission
```

## Simulation

`Sim` (`src/engine/sim.js`) advances at 30 ticks per second and sends each player a view of what is near them 15 times per second. Clients send intents, never results. Damage, drops, prices, unlocks, quest progress and positions are all decided by the simulation.

Solo mode runs the same class inside the page through `LocalNet`; the server runs it behind `SocketNet`'s protocol. A feature that works in one works in the other.

| File | Responsibility |
| --- | --- |
| `world.js` | Deterministic map generation from a pack's regions, routes and landmarks; collision; pathfinding |
| `rules.js` | Attributes, skill tree, statuses, movesets, traits, vows, power tiers |
| `combat.js` | Hit pipeline, guard and dodge, injuries, technique steps, projectiles, domains |
| `ai.js` | Enemies, allies, scheduled NPCs, civilians, who may hurt whom |
| `social.js` | Dialogue, quests, reputation, shops, crafting, training, parties, trade |
| `director.js` | Spawning, incidents, raids, nests, interactable objects |
| `legacy.js` | Downed state, permanent death, blood, relics, vessels, takeovers, vessel vows, finishers |
| `moves.js` | Flash step, blitz, grabs, throws, barrages, impaling, bloodied faces, disarming |
| `potential.js` | Birth ceilings, aptitudes, breakthroughs |
| `appearance.js` | Catalogue of character parts, randomiser, sanitiser |

The map is never sent over the network. Server and clients build it from the same pack.

## Characters

`client/anim.js` stores poses as 3D joint targets. `client/character.js` projects them for the facing direction and paints body, clothes, hair, weapon and injuries as layers. Because everything is attached to the skeleton, any combination works in every animation, including lost limbs and cursed body types. Hair (`client/hair.js`) is a list of tapered locks rooted on the skull.

## Adding content

A pack is a plain object; `src/packs/original/index.js` is the reference. Run `npm test` after a change: broken links to places, enemies, items or people are reported by name, and each path's story is played to the end.

A technique is data. Each skill lists steps the engine knows: `proj`, `beam`, `burst`, `cone`, `cmd`, `line`, `dash`, `plan`, `zone`, `blink`, `swap`, `shuffle`, `buff`, `heal`, `cost`, `toggle`, `summon`, `detonate`, `resonate`, `ratio`, `touch`, `absorb`, `release`, `condense`.

```js
{ id: 'taper', name: 'Taper', lv: 1, cost: 9, cd: 2.8, cast: 6, anim: 'cast',
  do: [{ k: 'proj', n: 3, spread: .7, spd: 230, r: 6, rng: 270, home: 3, dmg: .8, st: [['burn', 2]] }] }
```

Two flags change how a technique behaves. `ruinous: 1` on a technique makes it cost far more without the matching birth trait. `tame: { mob, hp }` on a skill locks it until the player defeats that creature alone.

Tests for a licensed pack live beside it, in `licensed/<pack>/tests` (run with `node --test licensed/<pack>/tests/*.test.js`), so protected names stay out of the public tree.

Quest steps are `goto`, `kill`, `boss`, `talk`, `find`, `survive`, `spar`, `collect`, `flash`, `nest`, `finish` and `choice`. A choice can set flags, change reputation or relationships, raise wanted level or grant a permanent perk. Mark a quest `fixed: 1` when its outcome cannot change, so the journal can say so.
