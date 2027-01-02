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
| `uniform.js` | Uniform cuts and who must wear them; tearing and mending clothes |
| `brawl.js` | Gut punches, footing and stagger, dazes and short knockouts |
| `aftermath.js` | Blood on hands, bodies and when they are cleared, spirits feeding, and the squads sent after them |
| `beasts.js` | Creatures with a kit of their own: moves, passives, adaptation, fighting back while pinned |
| `variants.js` | The second form of each technique, used with a modifier key |
| `builders.js` | Construction crews, staged rebuilding, and sites that cave in |
| `edge.js` | What particular weapons do that others of their kind cannot, driven by data on the item |
| `marks.js` | Face damage, bullet wounds, guns |
| `throat.js` | Choking, ground beatings, and the key prompts for getting out |
| `routes.js` | Follow-ups to a launch, including the ones that need a wall |
| `titles.js` | Server-wide titles and their history, saved with the world |
| `arts.js` | Fighting styles as data: 28 styles, one row per move, the moments that choose between them (`SLOTS`), what a landed move does beyond damage, and mastery. Poses are in `client/poses.js` |
| `ways.js` | Growth: daily and weekly lists, long roads, strangers' errands (`ASKS`), rest, party bonus and the experience rate |
| `streets.js` | Road grids, signals as a pure function of the clock, stop signs, crossings, and walking by pavement (`walkTo`, `stroll`) |
| `tidy.js` | Last pass over the map: street furniture off the carriageway and never drawn across it, parking bays, man-made things only near paths, buildings or camps |
| `flair.js` | Hit counts, second wind, unleashing, poses, energy natures, entrances and last blows. `client/drama.js` draws the overlays |
| `hurl.js` | Wound depth and bleeding, throwing weapons, blades left in people, walls and ground, and getting them back |
| `traffic.js` | Cars: lanes and junctions, who is driving, taking a car from somebody (`JACK`), damage, lifting and throwing |
| `roads.js` | The network cars drive on: lanes as edges, turns as curves, lights, stop signs, reserving a junction, level crossings, going round obstacles |
| `sparks.js` | Flash strikes: the odds, the pause before it lands, and what a technique turns into when it catches |
| `grades.js` | Assessments for the living: what each grade asks for, how it is marked, whose side a sorcerer is on, and what a body without energy cannot keep |
| `swim.js` | Water in the open world: getting in, floating, ducking under, climbing out, and what can still be done meanwhile |
| `pins.js` | Marks people put on their own map |
| `lives.js` | Lives that come back: `giveLife` is the only way one is returned, `waysBack` is the list people see |
| `lock.js` | Fixing on one opponent: who counts, and how far blows, shots, dashes and summons turn toward them |
| `gut.js` | Internal bleeding after a blow to the stomach: pain, coughing, being sick, holding it |
| `trains.js` | Timetables worked out from the clock alone, carriages as places of their own, boarding, passengers, open tracks |
| `threat.js` | Threat levels, the squads and named fighters sent in answer, and who can follow whom at speed |
| `relics.js` | Ancient relics: when and where a piece surfaces, its guards, and spirits that swallow one |
| `breach.js` | Going through walls indoors: holes, where they lead, and their repair. `leaveHole` marks the outside of the building; `zone.ways` lists the openings that lead back in |
| `brutal.js` | A finisher for every weapon: shared choreography plus what each one adds |
| `maxout.js` | Builds each technique's Maximum Output from its most direct attack |
| `evolve.js` | How a spirit's design grows with rank |
| `weather.js` | The sky as a pure function of world time, so server and clients agree; fronts of five spells that follow from one another; wind; `client/detail.js` adds seams, folds and hair light; `client/trees.js` draws the one tree every tree is, by season and weather; what weather does to sight and afflictions |
| `grapple.js` | Everything done while holding someone, chasing a launched target, recovering in the air, counters |
| `body.js` | What each injury does. The simulation, HUD and character sheet all read this one table |
| `horrors.js`, `client/horrors.js` | Four kinds of effect a technique can have that are more than damage: `soul`, `doom`, `ask` and `rain`, and how they look |
| `presence.js`, `fame.js` | What it does to people when somebody far above them arrives, and whoever holds the crown; named people who can be fought for real, what that is worth, and how they come back |
| `engage.js` | Being in combat: who with, when it ends, and what it takes from running, dashing, flying and leaving |
| `domains.js` | Closed rooms and the one kind without walls: who is caught, the wall, breaking and forcing it, two in one place, and how it ends. Everything that reaches for somebody asks which room it is in |
| `fright.js` | What ordinary people can see, feel and run from, and how it spreads |
| `hunt.js` | Notoriety, the walls of posters, taking one, the clock, the mark, and what it pays |
| `wheel.js` | The one that learns: what counts as the same thing, the clock, what each turn does, and how it fights |
| `fists.js` | Energy worn on the fists: the second blow, the moves it changes, dragging, and what a flash strike turns into |
| `mourn.js` | People who stay dead, the announcement, stones and last words, grief, and friends who come for whoever did it |
| `stature.js`, `standing.js` | How strong somebody with a name is once it gets serious; what kills are worth to your own side |
| `shared.js` | One body: the vessel's sheet with the passenger's strength and moves laid over it |
| `reason.js` | Explaining to hunters that it was the passenger, how often that works, and executions |
| `arise.js` | The moment a body that has given out gets up, seen by everybody near it |
| `turned.js` | Helpers who notice that it is not you any more, and the plea that it is you again |
| `vessel.js` | Kinds of vessel, power by pieces, fainting, overload, what comes back when |
| `inner.js` | Life in pieces: rooms, looking out, calling, visits; who can read markings; torn shirts |
| `mending.js` | Reversed energy: what is healed first, what it costs, limbs growing back, doctors who can do it |
| `vendetta.js` | Who comes for the killer of somebody everybody knew, and when it is settled |
| `heirs.js` | Who takes the place of somebody dead for good: when they come, who they are, what they say, and the one after them |
| `endings.js`, `client/endings.js` | How somebody is finished by the move that finished them: which ending (`ENDS`, a pack's `endings`), and how each is drawn from the picture of that body |
| `client/domains.js`, `client/scenes.js` | The ball, the cracks, the glass and the fade; and the inside of every domain, painted once |
| `client/fists.js`, `client/learn.js` | The flames and the late impact; the page that says what to learn next and how |
| `client/inner.js`, `client/rooms.js` | The room somebody in pieces waits in, and what the sixteen of them look like |
| `client/tatter.js` | Torn cloth and limbs on their way back |
| `client/hunt.js` | Posters, the wall they hang on, and the card |
| `client/matter.js` | Projectiles, streams and bursts that are made of something: blood, fire, water, wood, souls |
| `callouts.js` | Players sent after a player spirit on a rampage: who is asked, how they get there and back, what they are paid |
| `bearers.js` | The moves a spirit gets from the pieces it has swallowed. `kitOf(pack, c)` is everything somebody can call on |
| `client/meter.js` | Ping and FPS in the corner, off by default; the server answers `ping` with `pong` and does nothing else |
| `client/thumbs.js` | Playing on a phone: `plan()` works out where every button, bar and card goes for a screen size, `Thumbs` puts them there and handles pages, holding, zoom, vibration and full screen |
| `client/install.js`, `client/sw.js` | Putting the game on a device: the button and its steps, and the copy kept for a day without a connection. `server/app.js` supplies the manifest and the list of files; `tools/icon.js` draws the icons |
| `admin.js` | Every power of the control room, each checking its own input. Who may use them is decided in `server/panel.js`; `client/admin.js` only draws and asks |
| `party.js` | Parties: invitations, leader, seats kept for lost connections and restarts, and what members are told about each other |
| `wounds.js` | One list of everything wrong with somebody apart from broken parts, read by the character page and by doctors |
| `client/holds.js` | Poses for both halves of a grab: reaching, dragging in, holding, walking, choking, throwing, and being held; armed versions keep the weapon out of the way |
| `moves.js` | Flash step, blitz, grabs, throws, barrages, impaling, bloodied faces, disarming |
| `potential.js` | Birth ceilings, aptitudes, breakthroughs. Never sent to the client |
| `close.js` | Close-range forms of techniques, height, cuts and scars |
| `terrain.js` | Breakable scenery, craters, launching people into things, rebuilding in real time |
| `pressure.js` | Presence: freezing, kneeling, and shaking it off |
| `training.js` | Ten exercises, generated and judged by the server |
| `mind.js` | A passenger's grip and intrusions |
| `appearance.js` | Catalogue of character parts, randomiser, sanitiser |

The map is never sent over the network. Server and clients build it from the same pack.

## Characters

`client/anim.js` stores poses as 3D joint targets. `client/character.js` projects them for the facing direction and paints body, clothes, hair, weapon and injuries as layers. Because everything is attached to the skeleton, any combination works in every animation, including lost limbs and cursed body types. Hair (`client/hair.js`) is a list of tapered locks rooted on the skull.

Poses are eased into in-between frames when `anim.js` loads. Loose cloth (`client/cloth.js`) is not part of the sprite: each cape or scarf is a short simulated chain, filled as one sheet and drawn around the body.

## Online

| File | Does |
| --- | --- |
| `being.js` | One memory layout for everybody who walks, so loops over a crowd stay fast |
| `server/index.js` | The way in: starts the game in its own process with settings for a small machine |
| `server/game.js` | Files, sockets, accounts, chat history, moderation, the restart countdown |
| `server/gate.js` | The person check and per-address limits |
| `server/save.js` | Atomic saves, backups, recovery, signed passes |
| `server/back.js` | Undoing a wipe out of the hourly copies, for the people listed in `BACK` |
| `server/chat.js` | Word masking, link removal, pacing |
| `server/run.js` | Supervisor: follows a branch, tests a release, warns, swaps, rolls back |

The client reconnects on its own and reloads when the server's build differs from its own.

## Adding content

A pack is a plain object; `src/packs/original/index.js` is the reference. Run `npm test` after a change: broken links to places, enemies, items or people are reported by name, and each path's story is played to the end.

A technique is data. Each skill lists steps the engine knows: `proj`, `beam`, `burst`, `cone`, `cmd`, `line`, `dash`, `plan`, `zone`, `blink`, `swap`, `shuffle`, `buff`, `heal`, `cost`, `toggle`, `summon`, `detonate`, `resonate`, `ratio`, `touch`, `absorb`, `release`, `condense`.

```js
{ id: 'taper', name: 'Taper', lv: 1, cost: 9, cd: 2.8, cast: 6, anim: 'cast',
  do: [{ k: 'proj', n: 3, spread: .7, spd: 230, r: 6, rng: 270, home: 3, dmg: .8, st: [['burn', 2]] }] }
```

Two flags change how a technique behaves. `ruinous: 1` on a technique makes it cost far more without the matching birth trait. `tame: { mob, hp }` on a skill locks it until the player defeats that creature alone.

Tests for a licensed pack live beside it, in `licensed/<pack>/tests` (run with `node --test licensed/<pack>/tests/*.test.js`), so protected names stay out of the public tree.

`close: ['form', 'Name']` on a skill gives it a close-range form. Forms: `skyfall`, `flurry`, `crush`, `drag`, `pin`, `pointblank`, `switchup`, `juggle`. `scale: 1` on a step ties its size to the caster's output, and `scar` is the chance to leave a cut.

Anyone who gives or advances a quest is anchored to the first entry in their schedule and never leaves it.

### Drawn heads

`client/hair.js` holds every hairstyle. A style is a few masses per view: locks (`L`, a spine with a width that tapers), sheets (`C`, an outline) and buns (`O`). Nobody picks tones by hand: `onHead` lights the head as a whole, so neighbouring locks share one band of light, and `ramp(colour + '~')` gives hair seven steps of its own. Shapes are rasterised once per style, view and sway (`drawn`) and coloured when painted. `client/heads.js` paints what packs bring: masks, creatures, beards. A pack may export `heads` with its own, including entirely inhuman ones (`whole: 1`), and refer to them with `hd: 'name'` in an appearance. A pack head may name hair to go with it: `base` (a style number) or `hair` (parts, such as `{ hb: 18 }`). Spikes are `tuft`s: curved clumps with one lit and one shaded side, kept short by `tuft` itself; `loose` gives a crown three of them leaning one way. `tests/looks.test.js` limits how far any style may stand off the head. A style with `masked` changes to another while the eyes are covered. Face wear is drawn three ways in `character.js`: `facewear` (front and side), `roundTheSide` (the part that runs to the back of the head) and `tiedBehind`; `overNape` says whether hair covers what is worn at the neck.

Quest steps are `goto`, `kill`, `boss`, `talk`, `find`, `survive`, `spar`, `collect`, `flash`, `nest`, `finish` and `choice`. A choice can set flags, change reputation or relationships, raise wanted level or grant a permanent perk. Mark a quest `fixed: 1` when its outcome cannot change, so the journal can say so.

## Large maps

`buildOverworld` in `world.js` turns the pack's `world` into a map. Server and client build the same one, so it is never sent.

- `metro: 1` on a city region gives wide avenues and towers. `plan: { 'column,row': kind }` chooses what a block is: `towers`, `mixed`, `dept`, `big`, `plaza`, `park` or `lane`. A landmark with `in: 'region', cell: [column, row]` takes the street front of that block. `snap: 1` on other cities puts landmarks into the nearest block.
- Wild regions are filled from `SCENES`. Set `scenes` and `sceneGap` on a region to choose.
- `trains` lists lines and stops. Each stop is an interior with `gen: 'stop'`. The errand step `{ t: 'ride', to: 'stationId' }` is finished by getting off there.
- Interiors are enlarged by `GROW`; use `grow: 0` to keep the written size. `gen: 'mall'` builds shops around a hall.
- Raise `world.v` whenever a map changes shape. Saved wreckage is dropped and characters are moved to the same spot, multiplied by `world.grew`.
- `skyline.js` paints towers. They are large, so the view paints at most one new tower a frame.

## Keeping it fast

- **Simulation.** `Ents` (in `sim.js`) files every entity by square and refiles only what moved. Passers-by with nothing going on take the short turn in `passBy`; out of sight they take four steps at once. `wire(e)` works out what is sent about an entity once per tick, however many people are watching. `load` thins the crowd on a struggling machine.
- **Drawing.** `View.ahead` paints ground in slices (`paintChunk` is a generator) and buildings one at a time before they come into view. `art.left` limits how much new character art one frame may draw; past it the last picture is held.
- **Saving.** `Store.saveSoon` gathers and writes between ticks. `Store.save` is only for shutting down.

## Drawing ahead, and even movement

`client/studio.js` keeps a second thread (`client/artist.js`) busy with character frames, buildings and props. `spriteFor` asks for a missing frame and shows the previous one until it arrives; your own character is still drawn on the spot. `frameOf` and `propOf` return plain pixels and must never touch the page. Where a browser refuses the thread, or it stops answering, `studio.on` is false and everything is drawn on the main thread within the `art.left` budget. Keep the number of different pictures low: a new option in `spriteFor` multiplies with every frame, direction and person.

`shelf.n` in `client/props.js` goes up when pictures are dropped to save memory, so what was prepared once is prepared again.

Movement of others is timed by the sender's tick (`App.heard`), not by when a message arrives, with a margin that follows the latest arrivals of the last few seconds. A server that has fallen behind plays the missed ticks first and sends one update (`sim.behind`).

## What a body can still do

`engine/limbs.js` is the one table for it, shared by the rules, the sprites and the skill bar. `USE` lists what each pose takes, `limbsOf(skill)` what a technique takes, `artNeed` what a fighting move takes. `can(body, lost, need)` answers for a body: broken and missing limbs are out, prosthetics count, a technique can still be shaped through a broken arm if it needs only one, and spirits with spare arms never run out.

`sim.able` gates every action before it costs anything; `attack` falls back from the wanted blow to a plain one, to a kick, to the head. `animOf` passes every pose through `fitPose` last, so a scripted string can never move a limb that is gone. In the drawing, `leads(anim)` reads off the poses which arm does the work, and `drawCharacter` turns the pose over (`flipPose`) when that arm is out; `grip` says which hand holds the weapon.

## Towns, roads and who is on them

`world.js` plans a town as blocks inside a ring road: tall buildings in the middle, shops along the high street, homes round it, parks and car parks spaced out. Street furniture stands on the kerb by rule, never at random. `def.tracks` run the whole width of the map outside every town, and `def.links` are the paved roads between towns. `tests/streets.test.js` checks that no building stands in a street, that streets join, and that no rail runs through a town.

A car is always on an edge or on a junction curve of `z.roads` (`c.e`/`c.s` or `c.k`/`c.kd`), so it cannot leave its lane. It enters a junction only when nothing crosses it and there is room on the far side. People are kept off the road by `keepKerb`, which every civilian and calm resident passes through after moving; they cross on the paint.

## Flash strikes

Exact timing only sets `att.flash` up for `tryFlash`; `sparkOdds` decides whether it catches. A miss raises `e.sparkN`, which raises the next chance. `blackFlash` holds both people for `HOLD` ticks (`fx` `flash`), then lands (`flashgo`). `sparkCast` asks the same of a technique: always possible for the blessed trait, slightly for techniques marked `sparks`, and on an exact mark for anybody. `sparked(skill, name)` builds the one-off version from the skill's own steps, so a new technique needs nothing extra; a pack can name it in `sparks`. NPCs use `e.flashy`.

## Blows to the stomach

`rupture(e, n, src)` is the only way in. It ignores practice bouts and beasts and goes easy on new players. `tickBelly` runs the pain down and decides between a cough and being sick; `clutching` and `retching` choose the pose. `heal` settles it.

## Grades

`PARTS` lists the parts of each assessment by the grade somebody holds now. An assessment is an ordinary board quest with `exam: 1` and step kinds of its own (`xclear`, `xfree`, `xhold`, `xduel`), run by `tickExam`; whatever it spawns carries `askQ` and the number of its part in `askS`. `endExam` marks it, `failExam` is the only way to lose one. Rogues and spirits still use `startExam` as before. `gradeInfo` is what the client shows. `ownKind(character, mob)` answers whether a target is on the same side; anything that generates work has to ask it.

`sim.forget(character)` ends a character from outside the world: relics, titles, organisations and passengers are released first.

## Water

`shore(p)` runs before anything else a player does. `p.wade` is the way in or out (a pose and a path of its own), `p.sw` means afloat, and a negative `p.z` is how deep. `Zone.move` keeps anybody with `sw` inside water tiles; the client passes the same flag when it predicts. Being thrown, held, down or knocked out always ends on land. `View.char` clips the figure at the surface.

## Pictures and memory

Finished frames and props are plain bitmaps made by `picture()` in `client/pixel.js`, never a canvas each: thousands of canvases with drawing contexts made the browser pause for 50 to 100 ms at every clean-up, several times that on a phone. A canvas is only for something that is drawn on again. `fieldJob(b, keep)` reuses its arrays when given somewhere to keep them.

## Putting something right for one person

`AMENDS` in `server/save.js` is a short list of one-off repairs, applied at start-up, once each. People are listed by `whoIs(name)`, not by name.

## Locking on, and keeping up

The client chooses (`setLock`, `marks`) and sends `lk` with every input, plus `sf`, whoever it is merely pointing at. The server decides whether that counts (`lockOf`) and what it is worth (`LOCK`, with weaker numbers against players). `track` turns a wind-up until it lands, `bend` curves shots and dashes, `lead` aims ahead of somebody moving (`e.pvx`, `e.pvy`).

`flight(p)` tells a player's own screen how they are travelling when it is not their legs doing it; the client carries on along that path (`App.fl`) and closes the remaining difference, instead of drawing the last position it was told. The camera eases, but on a line (`View.line`) that never lets it trail by more than a little.
