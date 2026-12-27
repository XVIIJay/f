# Mortality and vessels

All of this lives in `src/engine/legacy.js`.

## Dying

- Below level 5, and in the arena, promotion exams, bouts and duels, defeat is a knockout.
- Otherwise zero health means **downed** for ten seconds. You can crawl, bandage yourself, or use reversal. An ally or companion can pull you up.
- Bosses, people and one curse in three will come to finish a downed player. The rest lose interest. Left alone, you get up; while bleeding heavily, you do not.
- Being finished, hit too often, or bleeding out **wipes** the character. It is removed from the account and listed in the memorial.
- Quitting while downed counts as dying. On a server, disconnecting mid-fight leaves the body standing for ten seconds.

## Blood and limbs

Losing a limb causes heavy bleeding that lasts until bandaged, treated, or closed with reversal. Low blood weakens, slows and eventually knocks out. One missing arm rules out two-handed weapons and domains and slows techniques. One missing leg rules out sprinting. A prosthetic softens this; only reversal (or a vow) grows the limb back.

## Open wounds

- **Bloodied face.** Hard blows to the head draw blood in three stages, shown on the character. Health loss depends on how far the attacker outclasses the defender in strength, level and defense. Bandages stop it; rest washes it off.
- **Run through.** A piercing blow against someone staggered or weaker leaves a hole through the chest and heavy bleeding. Bandages stop the bleeding. Only a medkit, a doctor or sustained reversal closes the hole.

## Relics

A character may become a relic at level 45, after 12 in-game days, at the sixth rank of their path or higher, if nobody else holds the place. They choose markings (30 designs), the form of the pieces and how many (5 to 20). A character who dies while eligible becomes one automatically.

There is one player relic per world at a time. Two older, non-player relics are always present as well, plus any the pack marks `always`, which return three in-game days after being destroyed. Pieces are scattered in dangerous regions and guarded.

## Vessels

Swallowing a piece makes you the vessel. More pieces make the passenger stronger. Spirits cannot be vessels, but carrying pieces empowers them.

| Vessel type | Who | Takeover |
| --- | --- | --- |
| Cage | About 40% of people, plus dense or zero-energy constitutions | Only through a vow |
| Open | Everyone else | Any time, with a cooldown, for up to five minutes |

Vows: One Minute (saved from death daily), Borrowed Strength (+20% damage), The Open Door (you call them out), Shared Flesh (wounds and limbs mended). Each gives the passenger a matching right.

The passenger sees through the vessel's eyes while online. The vessel is told when they fall asleep and when they wake. `H` swaps. During a takeover the passenger has complete control: their name, level, technique and stats in the vessel's flesh. If a passenger logs in while the vessel is offline, they wait and wake when the vessel returns.

**If the vessel dies, the passenger dies too, and the place opens for someone else.**

### Taking the body back

A needle sweeps across a bar. Stop it inside the mark five times before slipping three times. Each success makes the next faster, a stronger passenger makes all of them faster, and Control widens the mark. Failing locks you out for 25 seconds. The server judges every stop.

### Second life

Once per in-game day, a vessel who goes down may get up again instead of being wiped.

- **Passenger awake:** they are asked. If they accept, they hold the body for five minutes, then the vessel plays for it. If they decline, dying continues as normal.
- **Passenger asleep, or not a player:** the body goes berserk and attacks everyone, including friends, for five minutes. It takes reduced damage and keeps healing, but it can be killed. Then the vessel passes out for ten seconds, untouchable, and wakes hurt.

Dying during those five minutes kills both.

In solo play your own sealed characters serve as passengers for your later ones.
