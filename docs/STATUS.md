# Status

## Working

- Continuous overworld with cities, campuses, forests, mountains, coast, contested land, interiors, dungeons and a multi-floor station
- Character creator for people and spirits, outfits, presets, randomiser
- Three paths with separate stories, ranks and promotion or evolution
- Real-time combat: chains with branching finishers, directional heavies, perfect guard, perfect dodge, counters, flash strikes, reinforcement
- Eight weapon movesets; regional injuries, limb loss, prosthetics, regrowth
- Techniques with their own skills and domains, domain clashes, simplified domains, amplification, reversal, vows, birth traits
- Skill tree of 90 shared nodes plus one branch per technique, capped at 78 points
- Scheduled NPCs with trust, gifts, instruction, sparring and companionship
- Branching quests, work boards, incidents, raids, nests, arena waves, rhythm training, gathering, crafting, shops
- Permanent death with a downed state, blood loss, and limb loss that cripples until treated
- Relics and vessels: sealed players live inside their host, sleep when offline, take over by consent or by force, and lose one piece when their host dies for good; only the last one dies with them
- Flash steps, speed blitzes, grabs, throws, barrages, charged heavies, impaling, bleeding faces and disarming, all scaled by relative strength and speed
- Holds that branch by direction into head smashes, face drags, suplexes, knees and wall rushes; chases after a launch; counters for every weapon type and playable technique
- Births decided entirely by spawn rates, with techniques that awaken later; physical moves and technique skills that need practice as well as points
- Injuries with real consequences and one shared display; stacking afflictions that react to each other
- Weather, seasons and wind, with simulated capes and scarves
- A public server: person check, chat channels, mute and report, admin commands, automatic updates with a warning and rollback, automatic reconnection
- Latent potential: birth ceilings, aptitudes and breakthroughs, separate from technique
- Second life for vessels: possession or a berserk body in place of a wipe, and a server-judged struggle to take it back
- Close-range forms for most techniques, permanent scars, presence and fear
- Scenery that cracks, opens, collapses and is rebuilt in real time, shared online and saved
- Training with ten generated exercises; quest-critical people who stay put; a trail to the next objective
- Finishers for every weapon type and technique; protected starting grounds for each path
- Shared-world server with accounts, parties, duels, open PvP outside safe places, trading and organisations

## Thin

- **Balance.** Checked with a bot (`tools/playtest.js`) across level brackets, every boss, and every story fight at its intended level. Player-versus-player, blitz chains between players, and full groups have not been measured. The late solo boss on the rogue path is the hardest story fight: the bot wins about half. Above level 30 the open world is the deadliest part of the game.
- **Endgame.** Raids, arena, territories and rank exams exist; there is no seasonal or guild-war structure on top.
- **Organisations.** Membership, bank and influence only. No ranks or shared halls.
- **Animation.** Two to six drawn poses per action, four facings. More in-between poses would smooth heavy attacks.
- **Music.** Generative and mood-based, not composed.

## Not built

- Email accounts. A copied sign-in key is the only way to move devices, and a lost key is a lost account
- A moderation dashboard: reports go to a log file, and admins act through chat commands
- Protection against software that reads the screen: training resists recorded and repeated input, not a bot that sees
- Horizontal scaling: one process holds one world
- Prediction of hits. Your own swing starts instantly, but damage waits for the server
- Localisation
