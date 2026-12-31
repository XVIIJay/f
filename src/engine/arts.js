// Fighting styles. Each one answers the same questions differently: what do you do with a quick blow, a heavy one, running, out of
// a dodge, from behind a guard, right after reading an attack, against a wall, to somebody on the floor, or surrounded?
// A row is: level, moment, name | pose, wind-up, active, recovery, damage, reach, arc | what else it does.
import { MOVES, TICK } from './rules.js'; import { TS } from './world.js'; import { clamp, dist, angDiff } from './util.js'; import { needOf } from './limbs.js';
const AIM = (a, b) => Math.atan2(b.y - a.y, b.x - a.x);
/** The moments, what each is called, and how to get there. */
export const SLOTS = {
  l1: ['Quick blow 1', 'Light'], l2: ['Quick blow 2', 'Light ×2'], l3: ['Quick blow 3', 'Light ×3'], l4: ['Quick blow 4', 'Light ×4'], fl: ['Stepping in', 'Toward + Light'], bl: ['Giving ground', 'Away + Light'],
  hn: ['Heavy', 'Heavy'], hf: ['Driving heavy', 'Toward + Heavy'], hb: ['Turning heavy', 'Away + Heavy'], c1: ['Ender after one', 'Light, Heavy'], c2: ['Ender after two', 'Light ×2, Heavy'], c3: ['Ender after three', 'Light ×3, Heavy'],
  rl: ['Running light', 'Sprint + Light'], rh: ['Running heavy', 'Sprint + Heavy'], dl: ['Out of a dodge', 'Dodge, Light'], dh: ['Hard out of a dodge', 'Dodge, Heavy'], gl: ['From behind a guard', 'Guard, Light'], gh: ['Breaking out of a guard', 'Guard, Heavy'],
  pr: ['After a perfect guard', 'Perfect guard, Heavy'], pd: ['After a perfect dodge', 'Perfect dodge, Heavy'], wl: ['Against a wall', 'Heavy, their back to a wall'], dn: ['To the floor', 'Heavy, target knocked down'], sr: ['Surrounded', 'Heavy, three or more around you'],
};
const S = (id, name, cat, desc, rows, o = {}) => ({ id, name, cat, desc, rows, ...o });
const SRC = [
  S('street', 'Ring Hands', 'fist', 'Boxing and kicks. Straight lines, quick feet, bodies that remember the floor of a gym.', `
1 l1 Ramrod Jab|p1 3 2 5 .95 26 1.6|step:28
1 l2 Straight Right|p2 3 2 6 1.05 27 1.5|step:28
1 l3 Liver Hook|body 4 2 7 1.15 25 1.8|step:24 reg:torso wind:8
1 l4 Switch Kick|round 5 3 9 1.7 32 2.4|step:40 knock:90
1 fl Lead Overhand|over 5 3 7 1.35 30 1.5|step:90 reg:head
1 rl Superman Punch|over 5 4 8 1.6 32 1.6|step:210 leap:14 knock:80
1 dl Slip Hook|hookr 2 3 6 1.3 27 2.2|step:50 reg:head
2 bl Check Hook|hookl 3 2 7 1.1 28 2.6|step:-90 turn
2 hn Haymaker|hookr 10 3 13 2.7 32 2|step:70 knock:180 gb
2 c1 Rising Uppercut|p4 6 3 12 2 28 1.7|step:30 launch reg:head
3 hf Marching Cross|p2 8 4 12 2.3 33 1.4|step:200 knock:130 gb
3 dh Shovel Hook|body 5 3 11 2.2 28 1.8|step:60 st:slow/1.2 wind:18
4 hb Spinning Backfist|spinb 7 4 11 1.9 33 6.3|knock:110 reg:head
4 rh Running Knee|fknee 7 5 13 2.8 32 1.6|step:240 leap:22 knock:160
5 c2 Double Hammer Hook|hookl 7 7 12 1.4 30 2|step:40 reps:2 every:4 knock:80
5 gl Body Jab|body 2 2 5 .9 26 1.5|step:30 wind:14
6 gh Elbow Out|elbow 5 3 11 2 25 2.2|step:40 off:.2 knock:90
6 c3 High Roundhouse|round 7 3 13 2.9 34 2.6|step:60 knock:220 reg:head
7 pr Counter Straight|p2 4 3 12 3 32 1.3|step:120 knock:220 st:expose/2
8 wl Ropes and Corners|gatling 4 13 12 .62 30 1.7|reps:5 every:3 wall:1.5 step:30
9 dn Ground and Pound|dhammer 6 3 13 2.7 30 1.9|step:30 crater:22 down
10 sr Ring General|spinb 5 10 12 1.1 36 6.3|reps:3 every:4 knock:140 arm:.6`),
  S('low', 'Low Tide', 'fist', 'Spins, sweeps and flips that never stay on one line. You are hardest to hit while you are attacking.', `
1 l1 Skimming Kick|lowk 3 2 6 .95 29 2|step:24 reg:legs
1 l2 Turning Heel|hookk 4 2 6 1.05 30 2.4|step:24 reg:head
1 l3 Falling Leaf|cresc 4 3 7 1.15 30 2.2|step:28 turn
1 l4 Cartwheel Drop|cart 5 4 9 1.65 33 2.6|step:70 ifr:5 down
1 dl Shrimp Kick|slidek 2 4 7 1.25 32 1.8|step:60 ifr:4 reg:legs
1 rl Slide Through|slidek 3 6 9 1.4 30 1.8|step:260 cross ifr:6 reg:legs
2 fl Swirl Step|spink 5 3 7 1.35 34 1.6|step:80 ifr:3
2 hb Low Whirl|sweep 6 5 11 1.6 36 6.3|down ifr:4
3 bl Backflip Kick|handk 4 3 8 1.2 29 2|step:-150 ifr:7 launch
3 hn Rolling Thunder|cart 9 4 12 2.6 34 2.2|step:130 knock:120 down ifr:5
4 c1 Handstand Riser|handk 6 4 12 2.1 30 1.9|step:50 launch ifr:5
4 hf Tidal Spin|spink 8 4 12 2.4 36 1.7|step:210 knock:190 ifr:4
5 dh Undertow|trip 4 4 11 1.9 32 3.2|step:50 down st:slow/1.6
5 c2 Twin Heels|hookk 6 8 11 1.35 32 2.6|step:50 reps:2 every:4 reg:head
6 rh Somersault Axe|heeld 8 4 14 2.9 32 1.9|step:230 leap:30 down crater:18
6 gl Duck and Skim|trip 2 3 7 .95 30 2.6|reg:legs ifr:4
7 c3 Helicopter|handk 6 11 12 1 34 6.3|reps:3 every:4 knock:150 ifr:6
7 gh Rising Tide|cresc 5 3 11 2 31 2.4|launch ifr:4
8 pd Moon Over Water|cart 3 5 12 2.9 34 2.4|step:120 cross knock:160 ifr:8
8 sr Whirlpool|sweep 5 12 12 .95 42 6.3|reps:4 every:3 vac:70 down ifr:6
9 pr Reverse Current|spink 3 3 12 2.9 34 1.6|knock:260 turn ifr:4
10 dn Breaker|heeld 6 3 14 2.8 32 1.9|leap:26 crater:26 down`),
  S('power', 'Powerhouse', 'fist', 'Everything is a throw waiting to happen. Slow to start, and the floor does most of the work.', `
1 l1 Forearm Club|elbow 4 2 7 1.2 25 1.9|step:26
1 l2 Body Slug|body 4 2 8 1.3 26 1.8|step:26 wind:10
1 l3 Double Axe Handle|dhammer 6 3 10 1.9 29 1.9|step:36 down
1 fl Shoulder Charge|shoulder 5 4 9 1.5 27 1.7|step:150 knock:120 arm:.4
1 hf Freight Lariat|lariat 8 5 13 2.6 34 2.6|step:240 knock:210 down arm:.6 reg:head
2 rl Bull Rush|shoulder 4 7 11 1.6 28 1.8|step:270 carry:8 arm:.6
2 hn Pile Driver Fist|dhammer 12 3 15 3.2 31 1.9|step:50 crater:28 down gb
3 rh Running Dropkick|dropk 7 5 16 3.2 36 1.4|step:260 leap:18 knock:330
3 bl Catch and Shove|palm2 4 2 9 1.1 28 1.8|knock:260 st:slow/1
4 c1 Belly Throw|grab 6 3 13 1.4 28 1.7|toss:over
4 hb Giant Clearing|lariat 8 6 13 2.1 36 6.3|knock:210 arm:.5
5 c2 Brain Rattler|headb 7 3 13 2.5 25 1.5|step:50 reg:head st:daze/3
5 dh Tackle|shoulder 4 5 13 2 28 1.7|step:200 carry:10 down
6 gh Stiff Arm|palm 5 3 12 1.9 30 1.4|step:50 knock:240 gb arm:.4
6 gl Grip Check|yank 3 3 7 1 29 1.6|pull:140 off:.15
7 c3 Skyscraper|grab 8 3 16 1.8 28 1.7|toss:sky
8 wl Through the Wall|shoulder 7 5 15 3.2 30 1.6|step:280 carry:12 wall:1.4 smash:70
8 dn Elbow Drop|elbow 7 3 15 3 28 1.9|leap:34 crater:24
9 pr Rolling Backdrop|grab 3 3 15 2 30 1.8|toss:back crater:26
10 sr Human Club|grab 6 3 18 1.6 32 2|toss:swing`),
  S('soft', 'Borrowed Force', 'fist', 'Open hands and circles. Turns them round, takes what they are holding, and lets their own weight finish it.', `
1 l1 Wrist Tap|palm 3 2 5 .85 27 1.8|step:22 off:.03
1 l2 Turning Palm|parry2 3 2 6 .95 27 2|step:22 turn
1 l3 Threading Hand|spearh 3 2 6 1 30 1.3|step:30 wind:9
1 l4 Double Push|palm2 5 2 9 1.5 29 1.8|step:34 knock:170
1 gl Sticky Hands|parry2 2 5 6 .6 27 2|reps:2 every:3 wind:9 ifr:3
1 gh Cloud Hands|parry2 4 4 10 1.7 30 2.8|turn knock:80 off:.3
2 bl Yielding Step|palm 3 2 7 1 28 2|step:-110 pull:120 turn
2 c1 Elbow Lock|grab 5 3 12 1.8 27 1.8|reg:arms st:weak/4 off:.25
3 hn Tiger Mouth|palm2 9 3 12 2.4 30 1.7|step:80 knock:240 wind:26
3 dl Side Entry|parry2 2 3 7 1.2 28 2.2|step:70 cross turn
4 hf Splitting Palm|chop 7 3 12 2.2 31 1.4|step:170 gb wind:20
4 hb Great Wheel|whirl 6 6 11 1.6 36 6.3|knock:190 ifr:3
5 c2 Outward Throw|grab 6 3 13 1.6 28 1.8|toss:side turn
5 fl Shadowing Palm|palm 4 2 7 1.2 30 1.5|step:90 st:slow/.8
6 rl Passing Hand|parry2 3 4 8 1.3 28 2.2|step:240 cross
6 dh Kneeling Throw|grab 4 3 12 1.9 28 2|toss:over down
7 c3 Hundred Links|gatling 5 12 11 .58 29 1.7|reps:5 every:3 step:24 wind:5
7 rh Leaping Palm|palm 7 4 13 2.7 32 1.5|step:220 leap:18 knock:200 st:slow/1.5
8 pr Return to Sender|parry2 2 3 12 3.1 32 2.4|toss:side st:expose/3 off:.45
8 sr Empty Circle|whirl 5 9 13 1.1 42 6.3|reps:3 every:3 vac:60 knock:230
9 pd Behind the Curtain|chop 2 3 12 2.8 30 2.4|cross reg:head st:stun/.7
10 wl Heart Stop|palm 8 3 14 3.1 28 1.3|echo:1.6 st:stun/.6 wall:1.3`),
  S('high', 'High Line', 'fist', 'Kicks, and almost nothing else. Long, flying, and aimed at the head.', `
1 l1 Snap Kick|teep 3 2 6 .95 32 1.4|step:22
1 l2 Side Snap|sidek 4 2 6 1.05 34 1.4|step:22
1 l3 Hook Kick|hookk 4 2 7 1.15 33 2.2|step:28 reg:head
1 l4 Crescent Drop|axek 5 3 9 1.7 32 1.8|step:36 down
1 fl Push Kick|teep 4 3 7 1.2 34 1.3|step:80 knock:150
1 rl Flying Side Kick|dropk 5 5 10 1.7 36 1.4|step:260 leap:18 knock:150
2 hb Tornado Kick|round 7 5 11 1.9 38 6.3|knock:130 leap:8
2 hn Axe Kick|axek 10 3 13 2.7 33 1.8|step:60 down gb
3 bl Cut Kick|sidek 3 2 7 1.1 34 1.5|step:-60 knock:110
3 hf Spinning Back Kick|spink 8 3 13 2.6 38 1.3|step:150 knock:270 gb
4 c1 Rising Crescent|cresc 6 3 12 2 32 2|launch step:30
4 dl Snapping Roundhouse|round 2 3 7 1.35 33 2.4|step:50
5 c2 Triple Roundhouse|round 6 10 12 .95 34 2.3|reps:3 every:4 step:50
5 dh Reverse Hook|hookk 4 3 11 2.1 34 2.6|turn reg:head st:daze/2
6 gl Knee Check|knee 2 2 6 1 25 1.6|wind:10
6 gh Front Thrust|teep 5 3 12 1.9 35 1.3|knock:260
7 rh Meteor Heel|heeld 8 4 14 3 33 1.9|step:240 leap:34 down crater:22
7 c3 Scissor Flight|sciss 7 7 13 1.55 34 2|reps:2 every:4 leap:16 step:90 knock:180
8 pd Heel Overhead|axek 3 3 13 3 33 2|down st:expose/2 crater:16
8 pr Dragon Tail|spink 3 3 12 3 38 1.5|knock:320 reg:torso wind:30
9 sr Windmill|hookk 5 13 12 1 40 6.3|reps:4 every:3 knock:130
10 wl Nail to the Wall|sidek 7 3 14 3 36 1.3|wall:1.7 smash:50 st:slow/2`),
  S('eight', 'Eight Points', 'fist', 'Elbows, knees and the clinch. Nobody is better with no room at all.', `
1 l1 Short Elbow|elbow 3 2 6 1.05 23 2|step:28
1 l2 Return Elbow|backf 3 2 6 1.05 24 2.2|step:22 bleed
1 l3 Straight Knee|knee 4 2 7 1.3 24 1.6|step:34 wind:9
1 fl Spear Knee|knee 5 3 7 1.35 26 1.5|step:110 reg:torso
1 dl Rising Elbow|elbup 2 3 7 1.35 24 1.9|step:50 reg:head
1 hn Chopping Low Kick|lowk 8 3 11 2.2 32 2.2|reg:legs st:slow/2
2 c1 Clinch|grab 5 3 10 .9 27 1.7|hold
2 gl Hand Trap Elbow|elbow 2 3 6 1.1 24 2|off:.08
3 bl Slashing Elbow|elbow 3 2 7 1.15 25 2.4|step:-60 bleed reg:head
3 hf Flying Knee|fknee 7 5 13 2.7 30 1.6|step:240 leap:20 knock:170 reg:head
4 hb Spinning Elbow|spinb 6 4 11 2 28 6.3|reg:head bleed
4 rl Marching Knees|knee 3 9 9 .7 26 1.6|reps:3 every:3 step:170
5 c2 Double Elbow Drop|dhammer 7 3 13 2.6 27 1.8|down reg:head
5 dh Sky Elbow|elbup 5 3 12 2.2 26 1.8|launch
6 rh Climbing Knee|fknee 7 4 14 2.9 29 1.7|step:230 leap:30 launch
6 gh Shell Breaker|headb 4 3 11 2 24 1.6|gb st:daze/2
7 c3 Eight Limbs|gatling 5 14 13 .56 28 1.8|reps:6 every:2 step:30 bleed
8 wl Pinned Knees|knee 5 13 13 .85 26 1.6|reps:4 every:3 wall:1.5 wind:12
8 pr Temple Elbow|elbow 3 3 12 3 26 2|reg:head st:stun/.6 bleed
9 dn Stamp|stomp 6 3 12 2.5 27 1.9|crater:18 reg:legs
10 sr Crowded Room|elbow 4 13 12 .9 30 6.3|reps:5 every:2 bleed arm:.6`),
  S('quiet', 'Quiet Work', 'fist', 'Nerves, throats and joints. It does not look like much until somebody stops moving.', `
1 l1 Finger Dart|spearh 2 2 5 .8 29 1.2|step:26 wind:6
1 l2 Collar Chop|chop 2 2 5 .85 26 1.7|step:26
1 l3 Rib Spear|spearh 2 2 5 .95 30 1.2|step:32 reg:torso
1 l4 Throat Strike|chop 4 2 8 1.35 27 1.5|step:36 reg:head st:silence/1.4
1 dl Slip Behind|chop 2 3 7 1.2 29 2.4|cross step:60
1 fl Ghost Step|spearh 3 3 6 1.15 30 1.3|step:150 ifr:4
2 hn Nerve Cluster|spearh 7 2 11 2 30 1.2|step:70 st:paralyze/2.4
2 c1 Dead Arm|chop 5 2 11 1.8 28 1.6|reg:arms st:weak/5 off:.3
3 rl Vanishing Palm|palm 3 4 8 1.4 29 1.6|step:270 cross ifr:5
3 hb Fade|backf 5 3 10 1.5 30 6.3|step:-120 veil ifr:6
4 bl Smoke Step|chop 3 2 6 .95 28 1.8|step:-160 ifr:6
4 c2 Hamstring|lowk 6 2 12 2 30 1.8|reg:legs st:slow/3 bleed
5 hf Needle Rush|gatling 5 10 11 .6 30 1.4|reps:5 every:2 step:150 wind:6
5 dh Blind Side|elbow 3 3 11 2.2 27 2.4|cross reg:head turn
6 gl Wrist Pinch|parry2 2 2 5 .7 26 1.8|off:.14 st:weak/2
6 gh Eye Line|spearh 4 2 11 1.7 30 1.2|reg:head st:daze/3
7 c3 Seven Closed Doors|gatling 5 14 13 .55 30 1.5|reps:7 every:2 st:silence/1.6 cd:5
7 rh Falling Shadow|heeld 6 3 13 2.6 30 1.9|step:250 leap:28 cross down ifr:6
8 pd Last Breath|chop 2 2 13 3 28 2|reg:head st:stun/1 cross
9 pr Broken Lever|grab 3 3 13 2.4 28 1.8|reg:arms off:.6 st:weak/6
10 sr Nobody There|whirl 4 9 12 .9 36 6.3|reps:3 every:3 veil st:slow/2 ifr:9`),
  S('drum', 'Drumbeat', 'fist', 'The first impact is only the knock on the door. The second goes off inside.', `
1 l1 Skin Beat|palm 4 2 6 .85 27 1.7|step:24 echo:.25
1 l2 Rim Shot|palm2 4 2 6 .9 27 1.7|step:24 echo:.25
1 l3 Bass Hit|drum 5 3 9 1.4 28 1.9|step:30 echo:.5 knock:60
1 hn Heartbeat|drum 10 3 13 2 30 1.8|step:60 echo:1.4 wind:20
1 fl Rolling Beat|gatling 3 8 7 .5 28 1.6|reps:3 every:2 step:70 echo:.15
2 hf Marching Drum|drum 8 4 12 1.8 31 1.6|step:200 echo:1.1 gb
2 dl Offbeat|backf 2 3 7 1 28 2.2|echo:.4 step:40
3 c1 Upbeat|p4 6 3 12 1.5 28 1.7|launch echo:.8
3 hb Shockwave Clap|clap 7 3 12 1.7 44 6.3|knock:200 vac:-20 st:daze/1.5
4 rl Running Thunder|shoulder 4 5 10 1.4 28 1.8|step:240 echo:.7
4 gl Muffled Hit|palm 2 2 6 .7 26 1.6|echo:.45
5 c2 Double Bass|dhammer 7 8 13 1.1 31 1.9|reps:2 every:5 echo:.7 crater:20
5 dh Counterpoint|elbow 4 3 11 1.6 27 1.9|echo:1.1
6 rh Stage Dive|dstomp 8 4 15 2.2 32 6.3|step:230 leap:34 wave:3/.7 crater:26
6 gh Through the Shell|drum 6 3 12 1.5 29 1.6|echo:1.6 gb
7 c3 Crescendo|gatling 6 15 14 .45 30 1.7|reps:6 every:2 echo:.4 step:26 cd:4
8 wl Feedback|palm2 7 3 14 2 28 1.6|echo:2.2 wall:1.5 smash:60
9 pr Silence, Then|palm 3 2 14 1.6 29 1.5|echo:2.6 st:stun/.5
10 sr Earthquake Drummer|dhammer 7 3 16 1.8 46 6.3|wave:4/.9 crater:44 down cd:6`),
  S('short', 'No Distance', 'fist', 'Drags people into the punch, crushes them against it, and leaves holes in the street.', `
1 l1 Pull Jab|yank 3 2 6 .9 32 1.6|pull:90 step:20
1 l2 Compressed Hook|hookl 3 2 6 1.05 27 2|step:24
1 l3 Gravity Knee|knee 4 2 7 1.25 26 1.7|pull:80 step:30 wind:8
1 fl Snap Forward|p2 3 3 7 1.3 30 1.4|step:190 ifr:3
1 hf Red Line|palm 8 3 13 2.4 32 1.4|step:120 knock:340 smash:36
2 hn Inward Fist|over 10 3 13 2.6 34 1.7|vac:70 step:60 crater:20
2 dl Corner Turn|backf 2 3 7 1.25 28 2.2|cross ifr:4
3 bl Push Away|palm2 3 2 8 1 30 1.8|knock:300 step:-40
3 c1 Lift|p4 6 3 12 1.9 30 1.8|vac:50 launch
4 rl Blink Knee|fknee 3 4 9 1.6 29 1.6|step:330 ifr:5 knock:120
4 hb Outward Turn|spink 7 4 12 1.9 38 6.3|knock:280 smash:30
5 c2 Pin and Drag|grab 6 3 13 1.2 29 1.7|toss:drag
5 gl Close the Gap|yank 2 2 6 .8 36 1.4|pull:170
6 rh Face First|grab 6 4 14 1.6 30 1.7|step:260 toss:drag
6 gh Refusal|palm 5 2 12 1.8 32 6.3|knock:300 arm:.4
7 c3 Collapse|dhammer 8 4 14 2.9 36 6.3|vac:110 crater:38 down cd:3
7 dh Turnaround|sidek 3 3 12 2.3 34 1.5|cross knock:260
8 wl Flattened|palm 7 3 15 3 30 1.3|wall:1.8 smash:110 echo:.8
8 pd Already Behind You|spink 2 3 12 3 34 1.8|cross knock:320 ifr:8
9 dn Pressed Into the Road|dstomp 7 3 15 3 30 2.4|leap:30 crater:40 wave:2/.6
10 sr Clear the Station|palm2 6 4 16 2.2 58 6.3|knock:420 smash:90 vac:60 cd:7`),
  S('ruin', 'Groundbreaker', 'fist', 'Fights the place as much as the person. Nothing is left standing, and that is the plan.', `
1 l1 Stone Fist|p1 4 2 7 1.1 26 1.7|step:26 smash:14
1 l2 Brick Fist|p2 4 2 7 1.1 26 1.7|step:26 smash:14
1 l3 Stamp|stomp 5 3 10 1.6 28 2|wave:2/.3 crater:12
1 hn Faultline|dhammer 12 3 16 2.6 32 1.9|wave:6/.8 crater:24 down
1 fl Shoulder Through|shoulder 5 4 8 1.3 27 1.8|step:150 smash:40 arm:.3
2 hb Ring of Dust|dstomp 7 3 13 1.7 42 6.3|crater:34 knock:140 down
2 rl Ploughing Kick|slidek 4 6 10 1.5 30 1.8|step:260 smash:30 down
3 hf Rubble Driver|over 9 4 14 2.7 33 1.6|step:190 smash:60 knock:200 gb
3 dl Kicked-Up Stone|lowk 3 3 8 1.1 30 1.8|air:130/.9/rock
4 c1 Uplift|p4 7 3 13 1.9 30 1.9|launch wave:2/.6
4 gl Hard Forearm|elbow 3 2 7 1.1 24 1.9|arm:.4
5 c2 Twin Craters|dhammer 7 9 14 1.35 32 2|reps:2 every:5 crater:26
5 rh Falling Rock|dstomp 9 3 16 3 34 6.3|step:210 leap:44 crater:40 down
6 dh Pavement Flip|p4 5 3 13 1.8 32 2.2|wave:3/.7 launch
6 gh Bulldoze|shoulder 6 6 14 2.1 28 1.8|step:230 carry:10 smash:50 arm:.7
7 c3 Street Splitter|axek 9 3 16 2.6 34 1.8|wave:9/.9 crater:30 cd:4
8 wl Demolition|over 9 3 16 3.2 31 1.6|smash:160 wall:1.6 knock:300
8 dn Foundation|dhammer 8 3 16 3.1 31 2|crater:46 wave:3/.6
9 pr Aftershock|stomp 3 3 14 2.4 40 6.3|crater:40 echo:.9 down
10 sr Collapse the Block|dstomp 10 4 20 2.6 64 6.3|leap:40 crater:64 wave:5/1 smash:150 down cd:9`),
  S('drift', 'Loose Sleeves', 'fist', 'Staggering, late, and never where the last step promised. Rewards people who dodge for a living.', `
1 l1 Lazy Backhand|backf 4 2 5 .95 27 2.2|step:18 ifr:2
1 l2 Late Elbow|elbow 6 2 6 1.25 25 2|step:30
1 l3 Stumble Kick|lowk 3 3 7 1.1 31 2.2|step:50 ifr:3
1 l4 Wrong-Footed Fall|slidek 5 4 9 1.6 32 1.9|step:90 down ifr:4
1 dl Sway and Slap|palm 2 2 6 1.3 28 2|st:daze/1 ifr:3
1 bl Lean Away|hookk 3 3 6 1.1 32 2.4|step:-70 ifr:6
2 hn Spill|headb 9 3 11 2.4 27 1.7|step:110 reg:head st:daze/2
2 fl Tripping Forward|over 5 3 7 1.35 29 1.8|step:120 ifr:3
3 hb Pirouette|spinb 6 6 10 1.6 33 6.3|reps:2 every:3 ifr:5
3 dh Collapsing Heel|heeld 4 4 12 2.3 31 2|down ifr:6 leap:14
4 c1 Hiccup|duckup 6 3 11 2 28 1.9|launch ifr:5
4 rl Falling Tackle|lunge 4 5 10 1.5 27 1.8|step:240 down
5 hf Three Wrong Steps|spink 9 4 12 2.4 35 1.8|step:220 knock:190 ifr:7
6 c2 Leaning Tower|shoulder 8 4 12 2.3 28 1.8|step:90 carry:6
6 gl Elbow on the Bar|elbow 2 2 6 .9 24 2|wind:12
7 rh Tumble|cart 6 7 12 1.45 33 2.4|reps:2 every:4 step:220 ifr:8 knock:140
7 pd Was I There|backf 1 2 10 2.8 30 2.6|cross reg:head st:stun/.5 ifr:8
8 c3 Last Round|gatling 6 13 12 .62 30 2|reps:5 every:3 ifr:4 st:daze/2
9 pr Spilled Drink|trip 3 3 11 2.6 32 2.6|down st:slow/2 turn
10 sr Closing Time|whirl 5 14 12 .9 38 6.3|reps:5 every:3 ifr:12 knock:110`),
  S('iron', 'Iron Body', 'fist', 'Takes the hit to give one back. Skull, shins and forearms, all of them harder than yours.', `
1 l1 Iron Forearm|elbow 4 2 7 1.15 25 1.9|step:26 arm:.2
1 l2 Hammer Fist|chop 5 2 7 1.2 26 1.8|step:26
1 l3 Shin Bone|lowk 5 3 8 1.35 31 2|reg:legs st:slow/1
1 gl Shield Bash|shoulder 3 3 7 1.1 25 1.9|arm:.4 knock:90
1 hn Skull|headb 9 3 13 2.7 25 1.6|step:80 arm:.7 reg:head st:daze/2
2 fl Walk Through|palm 5 3 8 1.3 28 1.6|step:110 arm:.5
2 hf Battering Ram|headb 9 5 14 2.7 27 1.6|step:220 arm:.8 knock:230 gb
3 bl Dig In|body 5 2 8 1.3 26 1.8|arm:.6 wind:10
3 c1 Iron Knee|knee 6 3 12 2.2 25 1.7|wind:26 arm:.4
4 hb Clear Space|lariat 7 5 12 2 34 6.3|arm:.6 knock:190
4 rl Locomotive|shoulder 5 7 11 1.6 28 1.8|step:240 carry:9 arm:.9
5 gh Spite|headb 4 3 12 2.4 25 1.7|arm:.8 gb st:daze/3
5 c2 Anvil|dhammer 8 3 14 2.8 28 1.9|down arm:.6 crater:18
6 dl Shrug|shoulder 3 3 8 1.3 26 1.9|arm:.6
6 dh Body Press|shoulder 5 4 13 2.2 27 1.8|step:120 down arm:.6
7 rh Cannonball|dropk 8 5 16 3.1 33 1.7|step:250 leap:16 arm:1 knock:280
8 c3 Unmoved|gatling 7 13 14 .72 28 1.8|reps:5 every:3 arm:1.2
8 pr That All?|headb 3 3 13 3.2 26 1.8|arm:1 st:stun/.8 reg:head
9 wl Mortar and Pestle|headb 7 9 14 1.5 25 1.6|reps:3 every:4 wall:1.4 reg:head
10 sr Immovable|dhammer 7 3 15 2.2 44 6.3|arm:1.6 crater:36 knock:250`),
  S('claw', 'Talon', 'fist', 'Hands that were never meant for holding anything. Opens people up and does not stop at one cut.', `
1 l1 Rake|rake 3 2 6 .95 28 2.2|claw bleed step:28
1 l2 Return Rake|rakel 3 2 6 .95 28 2.2|claw bleed step:28
1 l3 Rend|rend 4 3 7 1.25 29 2|claw bleed step:34
1 l4 Tail Crack|spink 5 3 9 1.6 36 2|knock:110
1 fl Leaping Rake|rake 4 4 7 1.3 30 2|claw step:150 leap:8
1 hn Disembowel|rend 9 3 13 2.5 31 1.9|claw sev:.1 bleed step:80
2 hf Pounce|pounce 8 5 14 2.5 30 1.9|step:260 leap:22 down claw
2 dl Slip and Tear|rakel 2 3 7 1.25 29 2.4|claw cross
3 hb Ragged Circle|whirl 6 7 12 .95 36 6.3|claw reps:2 every:3 knock:80
3 rl Running Bite|lunge 4 4 10 1.6 27 1.7|step:250 bite
4 c1 Hook and Lift|p4 6 3 12 1.9 29 1.8|claw launch
4 bl Backward Slash|rake 3 2 7 1.05 30 2.4|claw step:-130 ifr:5
5 c2 Throat|lunge 7 3 13 2.2 27 1.6|bite reg:head st:silence/2
5 dh Hamstring Tear|rakel 4 3 12 1.9 30 2|claw reg:legs st:slow/3
6 rh Drop From Above|pounce 8 4 15 2.9 32 2.2|step:220 leap:40 down crater:24 claw
6 gh Burst Open|rend 5 3 12 2 32 6.3|claw knock:150
7 c3 Butchery|rend 6 16 14 .62 31 2|claw reps:7 every:2 step:30 cd:4
8 dn Feeding|lunge 5 11 13 .9 28 1.9|bite reps:3 every:4
9 pd Shadow on the Wall|rake 2 3 12 2.8 32 2.4|claw cross sev:.12 ifr:8
10 sr Slaughter|whirl 6 16 15 .85 46 6.3|claw reps:6 every:2 vac:40 cd:6`, { only: 'spirit' }),
  S('beast', 'Wrong Shape', 'fist', 'Arms that are too long, a mouth in the wrong place, weight that comes from nowhere.', `
1 l1 Long Arm|p2 4 2 7 1 46 1.1|step:10
1 l2 Longer Arm|p1 4 2 7 1.05 52 1|step:10
1 l3 Whipping Limb|spinb 5 3 9 1.4 44 2.8|knock:70
1 fl Reaching Hand|yank 5 3 8 1 58 .9|pull:200
1 hn Swollen Fist|over 12 4 15 3 40 2|step:50 crater:24 knock:180
2 rl Crawling Rush|lunge 4 6 10 1.6 29 1.8|step:290 ifr:4 bite
2 hb Thrashing|whirl 7 9 13 .95 44 6.3|reps:3 every:3 knock:120
3 hf Battering Limb|palm2 9 5 14 2.7 46 1.4|step:160 knock:300 smash:30
3 dl Out of Joint|backf 2 3 8 1.2 34 2.6|ifr:5 turn
4 bl Shed|headb 3 3 8 1 28 2|step:-190 ifr:9
4 c1 Eruption|p4 7 3 13 2 32 1.9|launch wave:2/.5
5 c2 Chew|lunge 7 12 14 .8 28 1.8|bite reps:4 every:3
5 dh Trapdoor|dstomp 5 3 13 2.2 34 6.3|down crater:26
6 rh Avalanche|dstomp 9 4 16 3 38 6.3|step:220 leap:46 crater:44 down
6 gh Bristle|whirl 5 5 13 1.6 38 6.3|knock:220 bleed arm:.6
7 c3 Many Hands|gatling 6 18 15 .5 46 1.8|reps:8 every:2 cd:4
8 wl Smear|palm 8 7 15 2.6 32 1.6|wall:1.6 carry:10 smash:80
9 pr Swallow the Blow|lunge 3 3 14 2.8 28 2|bite heal:.05 st:slow/2
10 sr Nightmare|rend 9 18 18 .9 62 6.3|reps:6 every:3 vac:70 st:fear/4 cd:9`, { only: 'spirit' }),
  // ---- steel
  S('draw', 'Drawn Once', 'blade', 'The sword goes back in its sheath after every thought. Speed is the whole argument.', `
1 l1 Opening Cut|iai 3 2 7 1.2 40 2.6|step:34
1 l2 Returning Cut|slash2 3 2 7 1.15 38 2.4|step:26
1 l3 Sheathing Thrust|sheath 4 3 8 1.45 46 .9|step:50
1 fl Flash Draw|iai 4 3 9 1.5 44 2|step:200
1 rl Passing Cut|iai 3 5 10 1.7 42 2.4|step:300 cross
2 hn Crescent|iai 10 3 14 2.9 50 3.2|step:60 sev:.12 air:150/.9/slash
2 dl Late Draw|iai 2 3 8 1.5 40 2.8|step:40
3 hb Drawn Circle|spins 6 4 13 2.1 46 6.3|knock:90 sev:.05
3 hf Shrinking Earth|iai 7 5 14 2.7 46 2|step:330 cross sev:.1
4 gl Scabbard Strike|pommel 2 2 7 1 28 1.8|st:daze/1 noedge
4 c1 Rising Moon|upsl 6 3 12 2.2 40 2|launch
5 gh Waiting Blade|iai 5 3 13 2.4 46 2.6|arm:.4 sev:.08
6 c2 Twin Moons|iai 6 9 14 1.5 46 3|reps:2 every:4 air:130/.6/slash
7 dh Unseen|iai 3 3 14 2.7 46 6.3|cross ifr:6 sev:.1
8 rh Horizon|iai 8 5 16 3.2 52 2.6|step:340 cross sev:.16 air:190/.8/slash
9 pr One Breath|iai 2 2 14 3.4 48 3|sev:.25 st:expose/2
10 c3 Ten Thousand Leaves|spins 7 17 16 .72 52 6.3|reps:7 every:2 bleed cd:6`),
  S('wide', 'Open Guard', 'blade', 'Broad, honest swordsmanship with a kick or a pommel in every gap.', `
1 l1 Diagonal|slash1 4 3 6 1.15 38 2.4|step:26
1 l2 Reverse Diagonal|slash2 4 3 6 1.15 38 2.4|step:26
1 l3 Boot|teep 4 3 7 1.1 31 1.4|noedge knock:130
1 l4 Falling Cut|axe 6 3 9 1.8 42 1.8|step:40 down
1 fl Crossing Cut|crossc 5 3 8 1.4 42 2|step:90
1 gl Hilt to the Face|pommel 2 2 7 1 28 1.6|noedge reg:head st:daze/1
2 hn Cleaving Fall|leaps 11 3 14 3.1 44 1.9|step:90 leap:18 gb sev:.12
2 bl Parting Cut|slash2 3 3 7 1.15 42 2.8|step:-120
3 hb Full Circle|spins 7 5 13 2.1 46 6.3|knock:110
3 c1 Up and Over|upsl 6 3 12 2.2 40 2|launch sev:.05
4 hf Lunge|thrust 8 5 13 2.6 52 .8|step:240 bleed
4 rl Low Pass|lowc 4 5 10 1.6 42 2.2|step:240 reg:legs st:slow/1.5
5 c2 Cross of Scars|crossc 7 8 13 1.55 44 2.4|reps:2 every:4 bleed sev:.06
6 dl Hook the Leg|trip 2 3 8 1.1 31 2.4|noedge down
6 rh Vaulting Cut|leaps 8 4 15 3 46 2|step:250 leap:32 sev:.12 down
7 gh Bind and Push|pommel 5 3 12 1.8 30 1.8|noedge knock:200 off:.35 gb
8 dn Pin|stabd 7 3 15 3 34 1.6|leap:16 bleed st:slow/3
9 pr Answering Cut|crossc 3 3 13 3.2 44 2.4|sev:.2 off:.2
10 sr Reaping Wheel|spins 6 14 15 1.05 50 6.3|reps:4 every:3 knock:120 sev:.05`),
  S('gale', 'Cutting Wind', 'blade', 'The edge arrives before the steel does. Built around cuts that leave the sword.', `
1 l1 Short Gust|slash1 4 2 7 1.05 38 2.4|step:20
1 l2 Second Gust|slash2 4 2 7 1.05 38 2.4|step:20
1 l3 Sent Cut|spins 6 2 9 1.2 40 2|air:170/.7/slash
1 fl Riding the Edge|crossc 5 4 8 1.35 42 2|step:140 ifr:3
1 hn Long Cut|leaps 12 2 15 2.2 44 1.8|air:260/1.5/slash scar:20
2 bl Backwind|slash2 3 2 8 1 40 2.6|step:-160 air:130/.6/slash
3 hb Eye of the Storm|spins 8 5 13 1.7 46 6.3|air:120/.6/slash fan:6
3 dl Crosswind|crossc 3 2 8 1.1 40 2.2|air:150/.7/slash
4 hf Downhill Gale|iai 8 5 14 2.4 46 2|step:260 air:200/.9/slash
4 c1 Updraft|upsl 6 3 12 1.9 40 2|launch vac:40
5 rl Tailwind|spins 4 5 10 1.5 44 2.6|step:280 ifr:4
6 c2 Paired Gusts|crossc 7 7 13 1.2 42 2.2|reps:2 every:4 air:180/.7/slash
7 rh Falling Sky|leaps 9 3 16 2.8 46 2|step:210 leap:36 wave:6/.7 scar:24
8 gh Parting the Rain|spins 5 3 13 1.8 48 6.3|knock:240 arm:.3
9 pr Stillness|iai 3 2 14 2.6 46 2.8|air:300/1.6/slash
10 c3 Thousand-Mile Wind|spins 8 16 17 .7 48 3|reps:6 every:2 air:220/.45/slash cd:7`),
  S('dance', 'Knife Dance', 'short', 'In, out, and round the back. Light feet and too many cuts to count.', `
1 l1 Nick|slash1 2 2 4 .8 27 2.2|step:28 bleed
1 l2 Cross Nick|slash2 2 2 4 .8 27 2.2|step:28 bleed
1 l3 Hip Turn|spins 2 3 5 .95 29 3|step:30 bleed
1 l4 Heel|hookk 4 2 6 1.2 31 2.2|noedge reg:head
1 fl Dart|thrust 2 3 5 1.05 34 1|step:200
1 dl Step Round|rounds 2 3 6 1.25 28 2.6|cross bleed
2 hn Kidney|thrust 6 3 10 2.1 31 1.1|step:70 st:slow/1.5 bleed
2 bl Trailing Edge|slash2 2 2 6 .95 30 2.8|step:-170 ifr:4 bleed
3 hb Ribbon|spins 5 9 10 .85 32 6.3|reps:3 every:3 bleed
4 rl Zigzag|crossc 2 7 8 .8 30 2.4|reps:2 every:3 step:300 bleed
4 hf Needlepoint|thrust 5 5 10 2.1 34 .9|step:300 bleed
5 c1 Heart Line|upsl 4 3 11 2 29 1.8|launch bleed
6 c2 Quilt|rounds 5 11 11 .62 30 2.2|reps:5 every:2 bleed
7 dh Throat Line|slash1 2 2 11 2.4 28 2|cross reg:head st:silence/1.6 bleed
8 rh Swallow Dive|leaps 6 4 12 2.6 31 2|step:280 leap:26 cross bleed
9 pd Encore|rounds 2 11 12 .8 30 2.6|reps:5 every:2 cross ifr:8 bleed
10 c3 Curtain Call|spins 5 19 13 .55 36 6.3|reps:9 every:2 bleed ifr:6 cd:5`),
  S('hidden', 'Hidden Hand', 'short', 'Reverse grips, joints and backs. One good cut, and gone.', `
1 l1 Reverse Slash|revst 3 2 5 .95 27 2.4|step:24 bleed
1 l2 Elbow Behind It|elbow 2 2 5 .85 24 2|noedge
1 l3 Ice Pick|stabd 4 2 7 1.35 28 1.5|step:36 bleed
1 fl Off-Line Stab|thrust 3 3 6 1.15 32 1.1|step:130 ifr:4
1 dl From Behind|thrust 2 2 8 1.6 30 1.4|cross bleed
2 hn Deep Cut|stabd 7 3 11 2.4 29 1.5|bleed st:weak/3
2 hb Vanish|spins 4 3 10 1.4 32 6.3|veil step:-140 ifr:7
3 bl Behind the Back|revst 2 2 7 1.1 29 6.3|step:60 bleed
4 c1 Cut the Strings|lowc 5 2 11 1.8 30 2|reg:arms off:.4 st:weak/5
4 hf Between the Ribs|thrust 5 4 11 2.3 33 .9|step:220 reg:torso bleed wind:20
5 rl Hamstring Pass|lowc 3 5 9 1.4 31 2.4|step:270 cross reg:legs st:slow/2.5
6 c2 Twist|thrust 6 6 13 1.4 30 1|reps:2 every:4 bleed st:paralyze/1.4
7 dh Shadow Stitch|stabd 3 2 13 2.7 29 1.8|cross st:slow/3 ifr:7
8 rh Drop the Roof|stabd 7 3 14 3 31 1.8|step:240 leap:36 bleed veil
9 pr Turned Wrist|revst 2 2 12 3 29 2.6|off:.7 bleed
10 c3 Nobody Saw|thrust 4 3 15 3.6 32 1.4|cross veil bleed st:stun/.6 cd:6`),
  S('circle', 'Turning Shaft', 'polearm', 'Both ends of the weapon, and all of the space around you.', `
1 l1 Long Thrust|thrust 5 3 6 1.15 56 .8|step:20
1 l2 Butt Strike|butt 4 2 7 1.05 36 2.2|noedge step:26
1 l3 Overhead Turn|spins 6 4 8 1.4 54 3|step:20
1 fl Vault Kick|vault 6 5 9 1.5 40 1.6|noedge step:190 leap:16 knock:150
1 hb Great Circle|spins 8 6 13 2 60 6.3|knock:150
1 gl Twirl|twirl 2 7 7 .5 34 6.3|reps:3 every:2 noedge ifr:3
2 hn Overhead Fall|leaps 13 3 15 3 58 1.6|gb crater:18
2 bl Reaping Hook|reap 4 3 8 1.1 56 1.6|pull:180 step:-40
3 dl Low Sweep|lowc 3 4 8 1.3 54 2.6|down reg:legs
3 hf Javelin Step|thrust 8 5 14 2.7 66 .7|step:230 knock:90
4 c1 Scoop|upsl 7 3 13 2 54 1.9|launch
4 rl Running Sweep|lowc 5 6 11 1.6 56 2.8|step:210 down
5 gh Bar Across the Chest|butt 5 3 12 1.8 36 2.4|noedge knock:260 gb
6 c2 Double Turn|spins 7 10 14 1.35 58 6.3|reps:2 every:5 knock:90
7 rh Pole Vault Fall|leaps 10 4 16 3.1 56 2|step:230 leap:44 down crater:26
8 pr Turn It Aside|reap 3 3 13 2.8 56 2|off:.6 pull:140 turn
9 sr Empty Field|spins 7 16 16 1.05 64 6.3|reps:5 every:3 knock:150 cd:5
10 c3 Wheel of the Year|twirl 7 20 17 .6 56 6.3|reps:9 every:2 vac:60 cd:6`),
  S('pierce', 'Long Point', 'polearm', 'Keeps them at the end of the blade and keeps them there.', `
1 l1 Probe|thrust 4 2 6 1 60 .6|step:16
1 l2 Second Probe|thrust 4 2 6 1.05 62 .6|step:16
1 l3 Low Line|lowc 4 3 7 1.15 56 1.4|reg:legs st:slow/1
1 l4 Drive|thrust 6 4 10 1.8 68 .7|step:60 knock:120 bleed
1 fl Snake Step|thrust 5 4 8 1.35 64 .7|step:150 ifr:3
1 hn Skewer|thrust 11 4 15 2.8 72 .6|step:80 bleed wind:14
2 bl Measured Retreat|thrust 4 3 7 1.05 64 .8|step:-150 knock:60
2 hb Wide Warning|spins 8 5 13 1.8 60 6.3|knock:170
3 hf Impaling Rush|thrust 9 7 15 2.8 64 .8|step:270 carry:8 bleed
4 c1 Hoist|upsl 7 3 14 2.1 56 1.4|launch bleed
4 rl Lancer|thrust 4 7 11 1.8 62 .8|step:300 bleed
5 c2 Five Points|thrust 6 12 13 .72 62 .9|reps:5 every:2 bleed
6 dl Short Grip|stabd 3 3 8 1.3 36 1.6|step:40 bleed
6 gh Set the Butt|butt 4 3 12 1.9 40 1.8|arm:.6 knock:220 noedge
7 rh Falling Spear|stabd 9 3 16 3.2 50 1.6|step:200 leap:46 crater:20 bleed
8 wl Pinned|thrust 8 3 16 3.2 64 .7|wall:1.7 st:slow/4 bleed
9 pr Straight Through|thrust 3 3 14 3.3 70 .6|bleed sev:.1
10 c3 Rain of Points|thrust 6 23 17 .5 66 1.2|reps:11 every:2 bleed cd:6`),
  S('fell', 'Felling Stroke', 'great', 'One swing decides it. Everything else is a way of getting to swing.', `
1 l1 Wide Fell|slash1 8 4 9 1.9 50 2.8|step:26 knock:60
1 l2 Return Fell|slash2 8 4 9 1.95 50 2.8|step:26 knock:60
1 l3 Flat of the Blade|butt 6 3 10 1.5 42 2.4|noedge knock:180 st:daze/1
1 fl Shoulder In|shoulder 5 4 9 1.3 28 1.8|noedge step:140 arm:.4
1 hn Falling Tree|leaps 17 4 18 4.3 52 1.8|crater:26 gb sev:.2 down
2 hb Clear Cut|spins 12 6 16 3 56 6.3|knock:190 sev:.08
3 rl Dragging Edge|lowc 7 6 12 2.4 52 2.4|step:200 reg:legs scar:20
3 dl Hilt Shove|pommel 3 3 9 1.2 30 1.9|noedge knock:150
4 hf Long Fall|leaps 14 5 18 3.8 54 1.8|step:230 leap:20 sev:.12 crater:20
5 c1 Lift and Split|upsl 10 4 16 3 50 2|launch sev:.1
5 gh Behind the Slab|butt 6 3 13 2 40 2.2|noedge arm:.8 knock:260 gb
6 rh Meteor|leaps 13 4 20 4.6 54 2|step:220 leap:48 crater:44 down
7 c2 Split the Road|axe 13 3 19 3.6 54 1.6|wave:8/.9 sev:.15 cd:4
8 dn Headsman|axe 12 3 19 4.2 48 1.6|sev:.35 crater:20
9 pr Last Word|spins 6 5 18 4 56 3.4|sev:.3 knock:300
10 sr Clearing|spins 10 17 20 1.7 62 6.3|reps:4 every:4 sev:.08 knock:180 cd:8`),
  S('whirl', 'Runaway Weight', 'great', 'Never stop the swing. Each one feeds the next.', `
1 l1 Start It|slash1 7 4 7 1.7 48 3|step:34
1 l2 Let It Go|spins 5 4 7 1.75 50 6.3|step:34
1 l3 Follow It|slash2 5 4 9 1.9 50 3|step:44 knock:80
1 fl Pulled Along|spins 6 6 9 1.8 50 3.4|step:180
1 hn Round Again|spins 13 11 17 1.75 54 6.3|reps:2 every:5 knock:130
2 hf Tumbling Weight|spins 11 10 17 1.55 54 6.3|reps:2 every:4 step:220
3 dl Sling Kick|round 3 3 9 1.4 34 2.4|noedge knock:120
3 hb Counterspin|spins 9 5 15 2.7 54 6.3|knock:240 ifr:4
4 rl Runaway|spins 5 9 12 1.35 50 6.3|reps:2 every:4 step:250
5 c1 Upswing|upsl 9 4 15 2.8 50 2|launch
6 c2 Third Time Round|spins 9 14 18 1.4 56 6.3|reps:3 every:4 step:90 sev:.06
7 rh Hammer Throw|spins 10 5 19 4 56 6.3|step:260 knock:380 smash:60
8 gh Swing Through It|spins 7 5 15 2.8 52 6.3|arm:1 knock:220
9 pd Borrowed Momentum|spins 3 9 15 1.9 54 6.3|reps:2 every:4 cross ifr:6
10 c3 Can't Stop|spins 9 28 22 1.05 60 6.3|reps:7 every:4 vac:50 arm:1 cd:9`),
  S('mason', 'Mason', 'blunt', 'Break the guard, break the arm, break the floor. In that order.', `
1 l1 Chip|slash1 5 3 7 1.4 36 2.2|step:26 knock:40
1 l2 Tap|butt 4 2 7 1.15 32 2|step:24 wind:8
1 l3 Drop|axe 7 3 9 1.85 38 1.8|step:30 down
1 hn Quarry|axe 14 4 16 3.6 40 2|crater:30 gb
1 fl Doorknock|pommel 4 3 8 1.3 32 1.6|step:110 gb
2 hb Swing Wide|spins 9 5 14 2.3 42 6.3|knock:160
3 c1 Kneecap|lowc 6 3 13 2.2 38 2|reg:legs st:slow/3 down
3 rl Running Swing|slash1 5 5 11 1.9 40 2.6|step:220 knock:200
4 hf Pile Driver|leaps 11 4 16 3.3 40 1.8|step:200 leap:18 crater:26 gb
5 dl Elbow and Handle|pommel 2 2 8 1.2 28 1.9|st:daze/1.5
5 c2 Cracked Ribs|slash2 7 3 14 2.8 38 2.2|reg:torso wind:34 knock:160
6 rh Wrecking Fall|leaps 11 4 18 3.9 42 2|step:210 leap:42 crater:44 down smash:60
7 gh Load-Bearing|butt 6 3 14 2.2 34 2|arm:1 knock:260
8 wl Through the Bricks|axe 11 3 17 3.9 40 1.8|wall:1.6 smash:160
9 dn Flatten|axe 10 3 18 3.8 38 1.8|crater:46 wave:3/.6
10 c3 Condemned|axe 12 14 20 1.9 42 2|reps:3 every:5 wave:4/.6 smash:90 cd:7`),
  S('bell', 'Ringing Bell', 'blunt', 'Hits the head, the ears and the balance. They will not remember the second half of the fight.', `
1 l1 First Toll|slash1 5 2 7 1.3 36 2.2|step:28
1 l2 Second Toll|slash2 5 2 7 1.3 36 2.2|step:28
1 l3 Low Note|lowc 5 3 8 1.45 37 2|reg:legs
1 fl Chime|upsl 5 3 8 1.4 36 1.8|step:100 reg:head
1 hn Dead Ringer|slash1 12 3 15 3.2 40 2.2|reg:head st:daze/4 knock:140
2 hb Echo|spins 8 9 14 1.35 42 6.3|reps:2 every:4 st:daze/1.5
3 hf Clapper|butt 9 4 14 2.8 38 1.6|step:210 knock:250 st:daze/2
4 c1 High Note|upsl 7 3 13 2.5 38 1.9|launch reg:head
4 dl Muted|butt 2 2 8 1.1 32 2|wind:16
5 rl Peal|spins 5 7 11 1.2 40 6.3|reps:2 every:3 step:220
6 c2 Concussion|slash2 8 3 14 2.9 38 2|reg:head st:stun/.8 cd:4
7 gh Overtone|spins 6 3 14 2 46 6.3|st:slow/2 knock:180
8 rh Belfry|leaps 10 4 17 3.6 42 2|step:210 leap:40 st:daze/4 crater:26
9 pr Silence After|slash1 3 3 14 3.4 40 2.4|reg:head st:stun/1
10 sr All the Bells|spins 8 18 18 1.15 48 6.3|reps:5 every:3 st:daze/3 cd:7`),
  S('orbit', 'Orbit', 'chain', 'The weight never stops moving. Step inside the circle and it is already coming back.', `
1 l1 Outer Ring|slash1 4 4 6 1.05 64 2.2|step:10
1 l2 Inner Ring|slash2 4 4 6 1.05 56 2.4|step:10
1 l3 Full Orbit|spins 5 6 8 1.3 62 6.3|knock:70
1 fl Thrown Weight|axe 5 4 9 1.4 84 .6|knock:110
1 hn Reel In|slash1 9 5 13 2.2 88 .9|pull:260
2 bl Come Here|reap 4 4 8 1 80 1|pull:200 step:-60
2 hb Meteor Ring|spins 8 9 14 1.35 70 6.3|reps:2 every:4 knock:140
3 hf Falling Star|axe 9 4 14 2.6 78 1.2|step:120 crater:26 down
4 dl Ankle Loop|lowc 3 4 9 1.2 66 2.4|down reg:legs
4 rl Slingshot|spins 5 6 11 1.6 62 3|step:260
5 c1 Moonrise|upsl 7 4 13 2 64 1.8|launch
6 gh Closed Circle|spins 5 12 13 .8 58 6.3|reps:4 every:3 knock:90 arm:.4
7 c2 Bound|slash1 7 5 14 2 76 1.4|st:slow/3 pull:180 off:.25
8 rh Comet|axe 10 4 17 3.4 78 1.6|step:200 leap:26 crater:40 smash:60
9 pr Tangle|reap 3 4 14 2.6 74 1.8|off:.7 pull:260 st:slow/2
10 c3 Planetarium|spins 8 24 19 .8 76 6.3|reps:8 every:3 vac:80 cd:8`),
  S('volley', 'Moving Target', 'ranged', 'Shoots from places a bow should not work: mid-roll, too close, and behind.', `
1 fl Point Blank|butt 4 3 8 1.2 30 2|noshot knock:160
1 bl Kick Clear|teep 3 3 7 1 32 1.5|noshot step:-140 knock:190
1 dl Rolling Shot|cast 3 1 7 1.1 230 .3|shot:460
2 hb Leaping Volley|cast2 6 2 10 .8 220 .3|shot:420 multi:3 back:260 leap:16
3 rl Running Shot|cast 3 1 6 1.05 240 .3|shot:480 step:200
4 hf Fan of Five|cast2 11 2 12 .72 210 .3|shot:420 multi:5
5 c1 Heavy Draw|cast2 16 2 13 3 320 .3|shot:620 pierce:4 knock:160
6 c2 Pinning Shot|cast2 12 2 12 2 260 .3|shot:540 st:slow/3
8 c3 Falling Rain|raise 14 2 16 1.4 240 .3|shot:520 multi:7 cd:5`),
  S('close', 'Close Quarters', 'gun', 'What to do when they are already inside the barrel.', `
1 fl Pistol Whip|pommel 4 3 7 1.3 28 1.8|noshot reg:head st:daze/1.5
1 bl Kick and Create Space|teep 3 3 7 1 32 1.5|noshot step:-160 knock:200
1 dl Knee Off|knee 2 2 7 1.2 25 1.6|noshot wind:14
2 rl Sliding Trip|slidek 4 6 9 1.4 30 1.8|noshot step:260 down
3 hb Elbow Turn|spinb 6 4 11 1.8 29 6.3|noshot knock:140
4 c1 Under the Chin|elbup 6 3 12 2 25 1.7|noshot launch
6 rh Flying Boot|dropk 7 5 14 2.8 34 1.4|noshot step:250 leap:16 knock:260`),
];
/** Turn `down bleed knock:90 st:slow/2` into something the engine can use. */
const parse = s => { const o = {}; for (const t of (s || '').trim().split(/\s+/)) { if (!t) continue; const [k, v] = t.split(':'); if (k === 'st') { const [a, b] = v.split('/'); (o.st ||= []).push([a, +b]); } else if (k === 'wave') { const [n, d] = v.split('/'); o.wave = [+n, +d]; } else if (k === 'air') { const [r, d, sh] = v.split('/'); o.air = [+r, +d, sh]; } else o[k] = v === undefined ? 1 : isNaN(+v) ? v : +v; } if (o.sev) { o.sever = o.sev; delete o.sev; } return o; };
const LEG = /^(knee|fknee|teep|sidek|round|lowk|hookk|spink|axek|cresc|heeld|cart|handk|dropk|sciss|slidek|trip|dstomp|stomp|sweep|p3)$/;
export const STYLES = {}, ARTS = {};
/** What a move takes from a body: kicks need legs, grips and throws need a hand on top of whatever the pose says. */
export const artNeed = a => { const n = a.m.leg && !needOf(a.m.anim).includes('f') ? needOf(a.m.anim) + 'f' : needOf(a.m.anim); return (a.m.toss || a.m.hold) && !n.includes('h') ? 'h' + n : n; };
for (const s of SRC) { const L = []; for (const line of s.rows.trim().split('\n')) { const [head, move, extra] = line.split('|'), [, lv, slot, name] = head.match(/^(\d+) (\w+) (.+)$/), [anim, w, a, r, dmg, range, arc] = move.trim().split(' '), x = parse(extra), long = x.reps ? (x.reps - 1) * x.every + 1 : 0, id = s.id + '.' + slot; const A = { id, style: s.id, slot, name: name.trim(), lv: +lv, m: { anim, w: +w, a: Math.max(+a, long), r: +r, dmg: +dmg, range: +range, arc: +arc, ...x, art: id, ...(s.cat !== 'fist' && x.noedge ? { type: 'blunt' } : {}), ...(x.claw ? { type: 'slash' } : {}), ...(LEG.test(anim) ? { leg: 1 } : {}) } }; ARTS[id] = A; L.push(A); } STYLES[s.id] = { id: s.id, name: s.name, cat: s.cat, desc: s.desc, only: s.only, arts: L }; }
export const STYLE_CAP = 10, ART_COUNT = Object.keys(ARTS).length;
/** Landed blows needed to go from this level to the next. */
export const styleNeed = l => Math.round(24 * l ** 1.45);
export const styleLv = xp => { let l = 1, n = xp || 0; while (l < STYLE_CAP && n >= styleNeed(l)) { n -= styleNeed(l); l++; } return { l, n, need: l < STYLE_CAP ? styleNeed(l) : 0 }; };
export const stylesFor = (path, cat) => Object.values(STYLES).filter(s => s.cat === cat && (!s.only || s.only === path));
const FIRST = { fist: { spirit: 'claw', '': 'street' }, blade: 'wide', short: 'dance', polearm: 'circle', great: 'fell', blunt: 'mason', chain: 'orbit', ranged: 'volley', gun: 'close' };
export const firstStyle = (path, cat) => typeof FIRST[cat] === 'object' ? FIRST[cat][path] || FIRST[cat][''] : FIRST[cat];
/** Every move somebody could put in this moment, theirs or not yet. */
export const choices = (path, cat, slot) => stylesFor(path, cat).flatMap(s => s.arts.filter(a => a.slot === slot));
const WORDS = [['launch', 'launches'], ['down', 'knocks down'], ['gb', 'breaks guards'], ['bleed', 'opens wounds'], ['sever', 'can take a limb'], ['pull', 'drags them in'], ['vac', m => m.vac > 0 ? 'pulls everyone in' : 'pushes everyone out'], ['cross', 'ends behind them'], ['turn', 'spins them round'], ['carry', 'carries them with you'], ['toss', m => ({ over: 'throws', sky: 'throws straight up', back: 'throws behind you', side: 'throws aside', swing: 'swings them into others', drag: 'drags them by the face' })[m.toss]], ['hold', 'takes hold'], ['ifr', 'hard to hit during it'], ['arm', 'cannot be stopped'], ['echo', 'hits again from inside'], ['wave', 'splits the ground'], ['crater', 'breaks the ground'], ['smash', 'breaks scenery'], ['air', 'sends the blow onward'], ['off', 'can disarm'], ['wall', 'worse against a wall'], ['wind', 'takes their breath'], ['veil', 'hides you'], ['leap', 'leaps'], ['bite', 'feeds you']], REGION = { head: 'aims for the head', torso: 'aims for the ribs', legs: 'aims for the legs', arms: 'aims for the arms' }, ST = { slow: 'slows', daze: 'dazes', stun: 'stuns', silence: 'silences techniques', weak: 'weakens', expose: 'exposes', paralyze: 'numbs', fear: 'terrifies' };
export const describeArt = a => { const m = a.m, L = []; if (m.reps) L.push(`${m.reps} hits`); if (m.arc > 6) L.push('all around'); for (const [k, w] of WORDS) if (m[k]) L.push(typeof w === 'function' ? w(m) : w); if (m.reg) L.push(REGION[m.reg]); for (const [s] of m.st || []) if (ST[s]) L.push(ST[s]); if ((m.knock || 0) >= 180) L.push('sends them flying'); if ((m.step || 0) >= 200) L.push('covers ground'); else if (m.step < 0) L.push('steps back'); const s = L.slice(0, 5).join(', '); return s ? s[0].toUpperCase() + s.slice(1) + '.' : 'Quick and clean.'; };

export const arts = {
  /** What somebody has practised, and what they have put where. */
  loadOf(c, cat) { if (!c.load) return null; const L = c.load[cat]; return L !== undefined ? L : FIRST[cat] ? { style: firstStyle(c.path, cat), s: {} } : null; },
  styleXp(c, id) { return (c.sty ||= {})[id] || 0; },
  /** The style somebody who is not a player fights in. Named people can be given one; everybody else has one from birth. */
  styleOf(e) { if (e.styl !== undefined) return e.styl; const cat = e.wcat || 'fist', sp = !!e.app?.curse, L = stylesFor(sp ? 'spirit' : '', cat).filter(s => sp && cat === 'fist' ? s.only : !s.only), own = this.pack.styles?.[e.def?.id || e.mob?.id]; if (e.app?.fauna || e.mob?.kit || e.owner || e.overwhelm || e.kind === 'c' || !L.length) return e.styl = null; return e.styl = own && STYLES[own]?.cat === cat ? own : L[(e.id * 7) % L.length].id; },
  known(c, a) { return a && (!STYLES[a.style].only || STYLES[a.style].only === c.path) && a.lv <= styleLv(this.styleXp(c, a.style)).l; },
  /** The move for a moment: the one you chose, or the best your style has for it. */
  artIn(c, cat, slot) { const L = this.loadOf(c, cat); if (!L) return null; const o = L.s?.[slot]; if (o === 'none') return null; if (o && ARTS[o] && this.known(c, ARTS[o]) && ARTS[o].slot === slot) return ARTS[o]; const a = ARTS[(L.style || '') + '.' + slot]; return a && this.known(c, a) ? a : null; },
  /** What is going on around somebody at the moment they swing. */
  moments(e, kind, dir, n) {
    const T = this.tick, H = kind === 'H', L = []; if (H) {
      let near = null, nd = 46, around = 0; this.near(e.zone, e.x, e.y, 74, o => { if (!this.canHurt(e, o) || o.dead) return; around++; const d = dist(e, o); if (d < nd) { nd = d; near = o; } }); if (e.counterT > T) L.push('pr'); if (e.pdT > T - 34) L.push('pd'); if (near && (near.downT > 0 || near.st?.ko > 0) && !near.down) L.push('dn'); if (near && !(e.dodgedT > T - 9) && this.walled(e, near)) L.push('wl'); if (e.dodgedT > T - 9) L.push('dh'); if (e.guardAt > T - 9) L.push('gh'); if (e.runFor > 9) L.push('rh'); if (around >= 3 && dir !== 'f') L.push('sr'); L.push(dir === 'f' ? 'hf' : dir === 'b' ? 'hb' : n >= 3 ? 'c3' : n === 2 ? 'c2' : n === 1 ? 'c1' : 'hn'); if (n > 0 && dir) L.push(n >= 3 ? 'c3' : 'c' + n);
    } else { if (e.dodgedT > T - 9) L.push('dl'); if (e.guardAt > T - 9) L.push('gl'); if (e.runFor > 9) L.push('rl'); if (dir === 'f' && n === 0) L.push('fl'); if (dir === 'b' && n === 0) L.push('bl'); L.push('l' + (n % 4 + 1)); }
    return L;
  },
  walled(e, t) { const a = AIM(e, t), z = this.zones[t.zone]; for (const d of [16, 28]) { const b = z.b(Math.floor((t.x + Math.cos(a) * d) / TS), Math.floor((t.y + Math.sin(a) * d) / TS)); if (b === 1 || b === 2) return true; } return false; },
  /** Pick a move, or null to swing the plain way. */
  artFor(e, kind, dir, n, cat) {
    const fits = a => a && !((e.artCd?.[a.id] || 0) > this.tick) && this.able(e, artNeed(a)) && !(a.m.shot && e.weapon?.gun);
    if (e.kind === 'p') { const c = e.ch; if (!c.load || e.hostCh) return null; for (const s of this.moments(e, kind, dir, n)) { const a = this.artIn(c, cat, s); if (fits(a)) return a; if (/^(l\d|h[nfb]|c\d)$/.test(s)) return null; } return null; }
    if (e.lvl < 5 || Math.random() > (e.boss || e.def ? .72 : .5)) return null; const id = this.styleOf(e); if (!id || STYLES[id].cat !== cat) return null; const top = clamp(Math.round(e.lvl / 5), 1, 10), H = kind === 'H', T = this.moments(e, kind, dir, n), pool = STYLES[id].arts.filter(a => a.lv <= top && fits(a) && (H ? /^(h|c|r?h|dh|gh|pr|pd|wl|dn|sr)/.test(a.slot) && a.slot !== 'hb' || T.includes(a.slot) : /^(l|fl|dl|gl)/.test(a.slot)) && (!/^(wl|dn|sr|pr|pd)$/.test(a.slot) || T.includes(a.slot))); return pool[Math.random() * pool.length | 0] || null;
  },
  /** The first instant of a move. */
  artStart(e, a) {
    const m = a.m; if (m.ifr) e.ifr = Math.max(e.ifr || 0, a.w + Math.round(m.ifr / 2)); if (m.arm) this.addStatus(e, 'armor', a.w / TICK + m.arm); if (m.leap) { a.close = 'air'; e.zTo = m.leap; } if (m.cd) (e.artCd ||= {})[m.art] = this.tick + m.cd * TICK;
    if (m.vac) { const n = Math.max(2, a.w - 2); this.fx(e, { e: 'gather', x: e.x, y: e.y - 10, r: m.range + 20, c: '#cfd8ff', t: n }); for (let i = 1; i <= n; i++) this.later(i, () => { if (e.act !== a) return; this.near(e.zone, e.x, e.y, m.range + 60, o => { if (o === e || !this.canHurt(e, o) || o.boss && i % 3) return; const d = dist(e, o); if (d > 18 && d < m.range + 60) this.zones[o.zone].move(o, (e.x - o.x) / d * m.vac / n * (o.boss ? .5 : 1), (e.y - o.y) / d * m.vac / n * (o.boss ? .5 : 1)); }); }); }
  },
  /** The instant it would land, whether or not anybody is there. */
  artLand(e, a) {
    const m = a.m, X = Math.cos(a.ang), Y = Math.sin(a.ang), k = e.phys || 8, pow = .55 + (e.tier || 1) * .16; if (m.leap) { e.zTo = 0; e.vz = 9; a.close = 0; } if (m.veil) { this.addStatus(e, 'veil', 1.6); this.fx(e, { e: 'poof', x: e.x, y: e.y }); }
    const px = e.x + X * Math.min(26, m.range * .6), py = e.y + Y * Math.min(20, m.range * .5);
    if (m.crater) { const r = m.crater * (.85 + pow * .25); this.fx({ zone: e.zone, x: px, y: py }, { e: 'burst', x: px, y: py, r, c: '#d8d0c0', s: 'quake' }); this.scarGround(e.zone, px, py, clamp(r * .42, 7, 30)); this.smash(e.zone, px, py, m.crater * pow, r * .7, a.ang); if (r > 24) this.near(e.zone, px, py, r + 8, o => { if (!a.hits.has(o.id) && this.canHurt(e, o) && Math.hypot(o.x - px, o.y - py) < r) this.hit(e, o, { dmg: m.dmg * .35, phys: 1, type: 'blunt', ox: px, oy: py, knock: 70 }); }); }
    if (m.smash) this.smash(e.zone, e.x + X * m.range * .8, e.y + Y * m.range * .7, m.smash * pow, 16 + m.smash * .12, a.ang);
    if (m.scar) this.scarGround(e.zone, px, py, m.scar, 'cut', a.ang);
    if (m.wave) { const [n, d] = m.wave; for (let i = 1; i <= n; i++) this.later(i * 2, () => { const x = e.x + X * (18 + i * 21), y = e.y + Y * (14 + i * 17), z = this.zones[e.zone]; if (a.stop) return; if (z.solid(x, y)) a.stop = 1; this.fx({ zone: e.zone, x, y }, { e: 'burst', x, y, r: 17 + i, c: '#c8b8a0', s: 'quake' }); this.scarGround(e.zone, x, y, 9 + i * .5, i % 2 ? 'crater' : 'cut', a.ang); this.smash(e.zone, x, y, 14 * pow, 13, a.ang); this.area(e, x, y, 19, { dmg: d, phys: 1, type: 'blunt', knock: 90, down: d >= .8 ? 1 : 0 }); }); }
    if (m.air) { const [r, d, s] = m.air, n = m.fan || 1; if (!e.maxCe || e.ce >= 3) { if (e.maxCe) e.ce -= 3; for (let i = 0; i < n; i++) this.shoot(e, a.ang + (n > 1 ? i / n * 6.283 : 0), { spd: s === 'rock' ? 420 : 560, r: s === 'rock' ? 6 : 13, rng: r, dmg: d, pierce: s === 'rock' ? 0 : 3, knock: 60, phys: 1, shape: s === 'rock' ? 'orb' : 'slash', c: s === 'rock' ? '#a89880' : '#e6f0ff', scar: s === 'rock' ? 0 : .1 }); } }
    this.fx(e, { e: 'art', id: e.id, x: e.x, y: e.y, a: a.ang, r: m.range, k: m.leg ? 'kick' : m.claw ? 'claw' : m.bite ? 'bite' : /palm|drum|clap/.test(m.anim) ? 'palm' : m.arc > 6 ? 'spin' : a.cat === 'fist' ? 'fist' : 'edge', h: a.kind === 'H' ? 1 : 0, l: m.leap ? 1 : 0, s: Math.abs(m.step || 0) > 180 ? 1 : 0 });
  },
  /** What a landed blow does beyond hurting. */
  artHit(e, o, a, got) {
    const m = a.m, X = Math.cos(a.ang), Y = Math.sin(a.ang), last = !m.reps || a.rep === m.reps, live = () => !o.dead && !o.down && !o.gone && o.zone === e.zone && !o.finBy; if (e.kind === 'p') this.practise(e, m.art, o, a);
    if (!(got > 0) || !live()) return; const z = this.zones[e.zone], r = this.ratio(e, o, 'str'), soft = !o.boss && !o.overwhelm && !(o.root < .5);
    if (m.wind && o.stm !== undefined) { o.stm = Math.max(0, o.stm - m.wind); o.stWait = 24; } if (m.off && last && Math.random() < m.off * clamp(r, .5, 1.6)) this.disarm(o, e); if (m.heal) this.heal(e, e.maxHp * m.heal); if (m.bite) { this.fx(o, { e: 'bite', x: o.x, y: o.y - 16, a: a.ang, c: '#c8203a' }); this.heal(e, Math.min(got * .25, e.maxHp * .03), true); } if (m.claw) this.fx(o, { e: 'claw', x: o.x, y: o.y - 14, a: a.ang, r: 30 });
    if (m.turn && soft) { o.guard = false; o.face = a.ang; this.setDir(o, a.ang); }
    if (m.echo) this.later(8, () => { if (!live()) return; this.fx(o, { e: 'burst', x: o.x, y: o.y - 14, r: 16 + m.echo * 9, c: '#bfe6ff' }); this.hit(e, o, { dmg: m.echo, phys: 1, type: 'blunt', knock: 40 + m.echo * 40, unseen: 1 }); });
    if (m.wall && this.walled(e, o)) { this.fx(o, { e: 'slam', x: o.x, y: o.y - 10, a: a.ang, p: 60, id: o.id }, 600); this.smash(o.zone, o.x + X * 20, o.y + Y * 18, 30 * (.6 + (e.tier || 1) * .2), 15, a.ang); this.hit(e, o, { dmg: m.dmg * (m.wall - 1), phys: 1, type: 'blunt', unseen: 1 }); }
    if (m.cross && last) this.later(1, () => { const x = o.x + X * 22, y = o.y + Y * 18; if (e.dead || e.stagger > 0 || z.solid(x, y) || !live()) return; this.fx(e, { e: 'trail', id: e.id, x: e.x, y: e.y, c: '#ffffff' }); e.x = x; e.y = y; e.warp = (e.warp || 0) + 1; e.face = AIM(e, o); this.setDir(e, e.face); });
    if (m.carry && soft && last) { for (let i = 1; i <= m.carry; i++) this.later(i, () => { if (!live() || e.dead || a.carried || e.act !== a && i > 3) return; const x0 = e.x, y0 = e.y; z.move(e, X * 9, Y * 9); const moved = Math.hypot(e.x - x0, e.y - y0); o.x = e.x + X * 15; o.y = e.y + Y * 11; if (z.solid(o.x, o.y)) { o.x = e.x; o.y = e.y; } o.stagger = Math.max(o.stagger || 0, 10); if (moved < 4) { a.carried = 1; this.fx(o, { e: 'slam', x: o.x, y: o.y - 10, a: a.ang, p: 90, id: o.id }, 700); this.smash(o.zone, o.x + X * 22, o.y + Y * 20, 44 * (.6 + (e.tier || 1) * .2), 18, a.ang); this.hit(e, o, { dmg: 1.2, phys: 1, type: 'blunt', heavy: 1, unseen: 1 }); } }); }
    if (m.hold && soft && !o.heldBy && !e.hold && !o.cmbBy) this.later(1, () => { if (live() && !e.hold && !o.heldBy && !o.guard) { e.act = null; this.seize(e, o); } });
    if (m.toss && last && soft && !o.cmbBy && !o.heldBy) this.tossed(e, o, a, m.toss, r);
    if (m.launch && last && !o.thrown && !m.toss) { o.zTo = 0; }
  },
  /** Hands on, the ordinary way. */
  seize(e, t) { e.hold = { id: t.id, t: Math.round(clamp(40 * this.ratio(e, t, 'str'), 20, 70)), n: 0, at: this.tick }; e.guard = false; t.heldBy = e.id; t.act = null; t.guard = false; t.stagger = 6; this.fx(e, { e: 'grab', id: e.id, tid: t.id, x: t.x, y: t.y }); },
  /** Throws that are part of a blow rather than something you stop to do. */
  tossed(e, t, a, how, r) {
    const z = this.zones[e.zone], put = (x, y) => { if (!z.solid(x, y)) { t.x = x; t.y = y; t.warp = (t.warp || 0) + 1; } }, ang = a.ang, X = Math.cos(ang), Y = Math.sin(ang), ok = () => !t.dead && !t.down && t.zone === e.zone && !e.dead; t.stagger = Math.max(t.stagger || 0, 22); t.act = null; this.count(e, 'tossed');
    if (how === 'sky') { t.zTo = 0; this.launch(e, t, ang, 90, .4); t.z = 8; t.vz = -Math.min(17, 11 + r * 3); this.later(20, () => { if (!ok()) return; this.fx(t, { e: 'crash', x: t.x, y: t.y, r: 26 + 8 * r }, 600); this.scarGround(t.zone, t.x, t.y, clamp(10 + 4 * r, 10, 24)); this.smash(t.zone, t.x, t.y, 22 * r, 20); this.hit(e, t, { dmg: 2, phys: 1, type: 'blunt', heavy: 1, down: 1, unseen: 1 }); }); return; }
    if (how === 'over' || how === 'back') { const back = ang + Math.PI; this.later(3, () => { if (!ok()) return; put(e.x + Math.cos(back) * 24, e.y + Math.sin(back) * 19); if (e.act) e.act.anim = 'slam'; e.face = back; this.setDir(e, back); this.fx(t, { e: 'crash', x: t.x, y: t.y, r: 20 + 8 * r }, 600); this.scarGround(t.zone, t.x, t.y, clamp(8 + 4 * r, 8, 22)); this.hit(e, t, { dmg: how === 'back' ? 1.8 : 1.3, phys: 1, type: 'blunt', heavy: 1, down: 1, unseen: 1 }); if (how === 'over' && ok()) this.launch(e, t, back, clamp(190 * r, 120, 420), .7); }); return; }
    if (how === 'side') { const s = ang + (e.id % 2 ? 1.5 : -1.5); this.launch(e, t, s, clamp(300 * r, 200, 700), 1); return; }
    if (how === 'drag') { for (let i = 1; i <= 9; i++) this.later(i, () => { if (!ok() || a.ends) return; const x = e.x, y = e.y; z.move(e, X * 11, Y * 11); if (Math.hypot(e.x - x, e.y - y) < 4) a.ends = 1; put(e.x + X * 15, e.y + Y * 11); t.stagger = 10; this.fx(t, { e: 'scrape', x: t.x, y: t.y, a: ang, c: '#8a1424', w: a.ends }); if (i % 3 === 0) { this.scarGround(t.zone, t.x, t.y, 12, 'cut', ang); this.hit(e, t, { dmg: .35, phys: 1, type: 'blunt', region: 'head', unseen: 1 }); } if (i === 9 || a.ends) { this.smash(t.zone, t.x + X * 18, t.y + Y * 16, 40 * r, 18, ang); if (ok()) this.launch(e, t, ang, clamp(240 * r, 160, 620), 1); } }); return; }
    if (how === 'swing') { for (let i = 0; i < 8; i++) this.later(1 + i * 2, () => { if (!ok()) return; const q = ang + i * .85, x = e.x + Math.cos(q) * 26, y = e.y + Math.sin(q) * 20; put(x, y); t.stagger = 10; e.face = q; this.setDir(e, q); this.fx(e, { e: 'swing', id: e.id, a: q, r: 34, arc: 1.4, h: 1, w: 'fist' }); this.near(e.zone, x, y, 26, o => { if (o !== t && o !== e && !(o.swungT > this.tick) && this.canHurt(e, o)) { o.swungT = this.tick + 14; this.hit(e, o, { dmg: 1.5, phys: 1, type: 'blunt', knock: 240, ox: e.x, oy: e.y }); this.hurt(t, t.maxHp * .012, e, { phys: 1 }); } }); if (i === 7) this.launch(e, t, q, clamp(340 * r, 220, 800), 1.1); }); }
  },
  /** Doing it is how you learn it. Beating on somebody far beneath you teaches very little. */
  practise(p, id, o, a) {
    const s = ARTS[id]?.style, c = p.ch; if (!s || p.hostCh || a.taught === o.id && (a.m.reps || 1) > 1) return; a.taught = o.id; const k = o.ob ? .15 : o.kind === 'c' ? 0 : o.spar || p.spar ? .8 : clamp(1 - (p.lvl - (o.lvl || 1) - 6) / 16, .1, 1); if (!k) return; const was = styleLv(this.styleXp(c, s)).l; c.sty[s] = Math.round(((c.sty[s] || 0) + (a.kind === 'H' ? 1.6 : 1) * k) * 100) / 100; const now = styleLv(c.sty[s]).l; if (now <= was) return;
    const N = STYLES[s], got = N.arts.filter(q => q.lv === now); this.toast(p, `${N.name} ${now}. ${got.length ? 'New: ' + got.map(q => q.name).join(', ') + '.' : ''}`, 'good'); this.gainXp(p, 40 + p.lvl * 14); if (now === 5) c.ap += 1; if (now === 10) { this.gain(p, { sp: 1 }); c.ap += 2; } this.fx(p, { e: 'buff', id: p.id, c: '#ffd98a' }); this.sheetDirty(p);
  },
  /** Choosing a style, or one move for one moment. */
  artCmd(p, m) {
    const c = p.ch; if (p.hostCh) return; const st = STYLES[m.style], cat = st?.cat; if (m.a === 'style') { if (m.style === 'plain') { (c.load ||= {})[WCAT(m.cat)] = null; } else if (st && (!st.only || st.only === c.path)) (c.load ||= {})[cat] = { style: st.id, s: {} }; else return; }
    else if (m.a === 'slot' && SLOTS[m.slot]) { const k = WCAT(m.cat), L = (c.load ||= {})[k] ||= { ...(this.loadOf(c, k) || { style: '' }), s: {} }; if (!m.id) delete L.s[m.slot]; else if (m.id === 'none') L.s[m.slot] = 'none'; else { const A = Object.hasOwn(ARTS, m.id) && ARTS[m.id]; if (!A || A.slot !== m.slot || STYLES[A.style].cat !== k || !this.known(c, A)) return this.toast(p, 'You do not know that yet', 'bad'); L.s[m.slot] = A.id; } }
    this.sheetDirty(p);
  },
};
const WCAT = k => MOVES[k] ? k : 'fist'; void angDiff;
