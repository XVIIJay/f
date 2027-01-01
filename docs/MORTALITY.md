# Mortality and vessels

All of this lives in `src/engine/legacy.js`.

## Dying

- Below level 5, and in the arena, promotion exams, bouts and duels, defeat is a knockout.
- Otherwise zero health means **downed** for ten seconds. You can crawl, bandage yourself, or use reversal. An ally or companion can pull you up.
- Bosses, people and one curse in three will come to finish a downed player. The rest lose interest. Left alone, you get up; while bleeding heavily, you do not.
- Being finished, hit too often, or bleeding out costs one of **three lives** (`Sim.prototype.livesAt`). The character wakes at their path's start with gear, levels and lost limbs unchanged; relics they were carrying drop.
- The third death **wipes** the character. It is removed from the account and listed in the memorial.
- Quitting while downed counts as dying. On a server, disconnecting mid-fight leaves the body standing for ten seconds.

## Blood and limbs

Losing a limb causes heavy bleeding that lasts until bandaged, treated, or closed with reversal. Low blood weakens, slows and eventually knocks out. One missing arm rules out two-handed weapons and domains and slows techniques. One missing leg rules out sprinting. A prosthetic softens this; only reversal (or a vow) grows the limb back.

## Injuries

Each body part is fine, injured, broken, lost or replaced. Bruises fade with rest. Injuries and breaks are permanent until somebody treats them: a healer in each path's starting ground, or an ally who can heal others. A splint, a surgery kit or your own healing arts turn a break into an injury and no better. Being knocked out does not reset them.

| Part | Injured | Broken |
| --- | --- | --- |
| Head | Techniques cost 15% more | 40% more, blurred sight, no domain |
| Ribs | Stamina returns 40% slower | 60% of stamina, heavy blows and dodges hurt you, 15% more damage taken |
| Arm | Blows from that side 20% weaker | Hangs limp. You fight with the other hand and cannot use two-handed weapons |
| Leg | 12% slower | No sprinting, no flash step, half a dodge |

## One life at a time

A new character can begin only when every living one has reached the level cap. Sealed characters do not count as living. Characters below the cap cannot be deleted, online or solo.

A sealed player who plays another character is asleep in their vessel until they return.

## Afflictions

Bleeding and poison stack to five, burning and rot to three. Dodging smothers flames. Being soaked puts fire out and makes shocks and freezing last longer. A heavy blow shatters somebody who is frozen.

## Open wounds

- **Bloodied face.** Hard blows to the head draw blood in three stages, shown on the character. Health loss depends on how far the attacker outclasses the defender in strength, level and defense. Bandages stop it; rest washes it off.
- **Run through.** A fully charged heavy that was not turned into a flash strike goes straight through a weaker opponent, leaving a hole through the chest and heavy bleeding.
- **Cuts.** Slashing techniques leave cuts on the body. A medkit, a doctor or sustained reversal closes them. After a few minutes untreated they set into scars, and scars are permanent. Bandages stop the bleeding. Only a medkit, a doctor or sustained reversal closes the hole.

## Relics

A character may become a relic. The conditions are in `SEAL` in `legacy.js` and are never sent to the client: players are meant to find out. They choose markings (30 designs), the form of the pieces and how many (5 to 20). A character who dies while eligible becomes one automatically.

There is one player relic per world at a time. Two older, non-player relics are always present as well, plus any the pack marks `always`, which return three in-game days after being destroyed. Pieces are scattered in dangerous regions and guarded.

## Vessels

Swallowing a piece makes you the vessel. Spirits cannot be vessels, but carrying pieces empowers them. `src/engine/vessel.js` has every number.

How much of somebody is inside decides everything they can do: strength (a quarter with one of twenty, two fifths with three, nearly all with fifteen), which moves they remember, how long they stay out, how far their grip can climb.

| Vessel | Who | How they are taken |
| --- | --- | --- |
| Ill-suited | About 4 in 10 | Easily. The first piece nearly kills them |
| Sound | About 5 in 10 | By wearing them down, once a quarter or more is inside |
| Perfect | About 1 in 8, plus dense constitutions | Not while awake |

For all of them: being knocked out opens the door for a few seconds, more pieces at once than the body has got used to throws it open, and a vow is a vow. The first piece always brings the passenger out for a moment.

Vows: One Minute (saved from death daily), Borrowed Strength (damage, by how much is inside), The Open Door (you call them out), Shared Flesh (wounds and limbs mended). Each gives the passenger a matching right.

The passenger sees through the vessel's eyes while online. The vessel is told when they fall asleep and when they wake. `H` swaps. During a takeover the passenger moves the same person around: the vessel's name, level, bag, jobs and wounds, with the passenger's strength and remembered moves on top (`src/engine/shared.js`). When the body has gone down or can barely stand, getting up is a short scene everybody nearby sees (`src/engine/arise.js`). If a passenger logs in while the vessel is offline, they wait and wake when the vessel returns.

**If the vessel dies, the passenger dies too, and the place opens for someone else.**

### Grip

`src/engine/mind.js`. A passenger's grip runs from 0 to 100. It rises slowly with pieces eaten, and faster while the vessel is hurt, bleeding, fighting or killing. Meditation lowers it. It is spent on intrusions: speaking through the vessel's skin, moving their arm, letting everyone nearby feel you, looking past them for strong targets. Lending strength is free and raises it. At 55 (45 for the ill-suited) the body can be taken; the higher the grip, the longer it lasts. How high it can climb depends on how much has been swallowed, and in a perfect vessel it never gets near enough.

### Waiting to be found

Only players can be vessels. Three pieces of every sealed player are always somewhere in the world, in dangerous areas or dungeons. Meanwhile the player has a room (`src/engine/inner.js`), can look out through a piece, and can call out once every five minutes, which tells everybody roughly where one is. The room stays when somebody swallows them, and both can meet in it. While a player holds the seat, the pack's `always` ancient withdraws; it returns when the seat is empty.

### Taking the body back

A needle sweeps across a bar. Stop it inside the mark often enough before slipping three times: once in a perfect vessel (up to three times when there is a great deal inside), three to five times in a sound one, five or six in an ill-suited one. Each success makes the next faster, a stronger passenger makes all of them faster, and Control widens the mark. Failing locks you out for 25 seconds. The server judges every stop.

### Second life

Once per in-game day, a vessel who goes down may get up again instead of being wiped.

- **Passenger awake:** they are asked. If they accept, they hold the body for five minutes, then the vessel plays for it. If they decline, dying continues as normal.
- **Passenger asleep, or not a player:** the body goes berserk and attacks everyone, including friends, for five minutes. It takes reduced damage and keeps healing, but it can be killed. Then the vessel passes out for ten seconds, untouchable, and wakes hurt.

Dying during those five minutes kills both.

In solo play your own sealed characters serve as passengers for your later ones.

## Ancient relics

`src/engine/relics.js`. Pieces are kept in a hidden count (`soul.hid`) and at most one ancient piece is in the world at a time. It surfaces every one to two hours of play, stays 45 minutes, and appears only in dangerous regions or the deep half of dungeons. The server never sends its location. A spirit that swallows one becomes a bearer (`ch.bearer`) instead of a vessel; the pieces return to the world on its final death.
