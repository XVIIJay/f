# Design

**World.** Saltgrave is a port whose sea left. What it forgot still walks the seabed. A few people can use **Brine**, the memory the water left in them. Everything here is original: names, story, art, map, sound and code.

**Art rules.** 16px tiles, 56px character canvas, one-pixel dark outline, three tones per material. Characters are posed from one skeleton in eight directions, so clothes, weapons, prosthetics, lost limbs and evolution appear in every animation. Colours come from the subject: wet stone, tarred wood, kelp, rust, lamplight. Effects are pixels and rings, never blurs.

**Combat.** Every move is data: startup, active, recovery, damage, reach, arc, cost, stun, knockback, threatened body part. Dodges cancel recovery but never startup. Perfect guards need fresh timing; raising guard twice within 0.45s forfeits the window. A *Whitecap* needs a second press as the blow lands and then succeeds only by chance (14% to 55%).

**Injuries.** Six regions. Below 70 is injured, below 35 is severe. A limb is lost only if it is already severe and a heavy or severing blow lands on it. Recovery: splints, surgery, prosthetics, Ebb Mending, Tideling regeneration.

**Identity.** A Calling follows from two answers at creation, not a roll, so there is nothing to re-roll for. Path, Calling and birth restriction are permanent; points can be returned.

**High Water.** Changes the ground, the rules and the light inside its edge. Each Calling has its own. It is answered by Still Water, by being Dryborn, by leaving, or by raising your own: a clash compares refinement, not level.

**Networking.** 30 ticks a second. Clients send inputs; the server owns every result. Own movement is predicted and reconciled, melee targets are rewound by the attacker's measured latency (at most 150ms), one movement step is consumed per tick, actions are rate limited. Dropped players stay in the world for ten seconds and resume in place.

**Adding content.** A skill, item, enemy, quest or recipe is a row in `shared/data.js`. An ability needs a row plus, only if its behaviour is new, a handler in `shared/abilities.js`. The content test fails on broken references and on bonuses the simulation never reads.
