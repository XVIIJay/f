// All game content. The simulation reads these tables; adding content rarely needs engine changes.

export const PARTS = { head: 'Head', torso: 'Torso', larm: 'Left arm', rarm: 'Right arm', lleg: 'Left leg', rleg: 'Right leg' };

export const STATS = {
  might: ['Might', 'Physical and weapon damage.'],
  durability: ['Durability', 'Health, damage resistance and guard strength.'],
  agility: ['Agility', 'Movement speed and dodge distance (diminishing).'],
  stamina: ['Stamina', 'Pool for attacks, dodges and sprinting, and how fast it returns.'],
  reserves: ['Reserves', 'Size of your Brine pool.'],
  output: ['Output', 'Strength of Calling abilities. Does not lower their cost.'],
  control: ['Control', 'Whitecap chance, status duration, High Water refinement.'],
  efficiency: ['Efficiency', 'Lowers the Brine cost of everything. Adds no damage.'],
};

// ---- Appearance. key: [label, how many options, group]. Every number is a choice the sprite shader draws.
export const LOOK = {
  skin: ['Skin', 12, 'Body'], build: ['Build', 4, 'Body'], eyes: ['Eye colour', 10, 'Body'], eyeshape: ['Eyes', 4, 'Body', ['Open', 'Soft', 'Narrow', 'Sharp']], brows: ['Brows', 4, 'Body', ['Level', 'Heavy', 'Raised', 'None']], scar: ['Marks', 8, 'Body', ['None', 'Eye scar', 'Cheek scar', 'Freckles', 'Beauty mark', 'Cheek ink', 'Brow ink', 'Pale patch']], beard: ['Facial hair', 5, 'Body', ['None', 'Stubble', 'Goatee', 'Full beard', 'Moustache']],
  hair: ['Style', 14, 'Hair', ['Shaved', 'Crop', 'Tousled', 'Side part', 'Curtains', 'Heavy fringe', 'Slicked', 'Afro', 'Mohawk', 'Curls', 'Locs', 'Swept up', 'Bowl', 'Long sweep']], back: ['Back', 8, 'Hair', ['None', 'Nape', 'Bob', 'Long', 'Ponytail', 'Twin tails', 'Bun', 'Braid']], hairc: ['Colour', 16, 'Hair'], streak: ['Streak', 17, 'Hair'],
  top: ['Outerwear', 10, 'Clothes', ['Hoodie', 'Blazer', 'Long coat', 'Bomber', 'Track jacket', 'Raincoat', 'T-shirt', 'Vest top', 'Knit jumper', 'Gilet']], coat: ['Outer colour', 16, 'Clothes'], shirt: ['Shirt colour', 16, 'Clothes'], pants: ['Legs', 5, 'Clothes', ['Slim', 'Wide', 'Shorts', 'Skirt', 'Cargo']], legs: ['Leg colour', 16, 'Clothes'], shoes: ['Shoes', 16, 'Clothes'],
  hat: ['Head', 6, 'Extras', ['Nothing', 'Cap', 'Beanie', 'Bucket hat', 'Hood up', 'Hard hat']], hatc: ['Head colour', 16, 'Extras'], face: ['Face', 8, 'Extras', ['Nothing', 'Glasses', 'Dark glasses', 'Face mask', 'Eyepatch', 'Plaster', 'Earrings', 'Headphones']], neck: ['Worn', 7, 'Extras', ['Nothing', 'Scarf', 'Satchel', 'Backpack', 'Chain', 'Tie', 'Gloves']], neckc: ['Worn colour', 16, 'Extras'],
};

// ---- The Houses: old families whose blood learned to hold Brine. fx applies always; the h_ trees hold their inherited arts.
export const HOUSES = {
  none: { name: 'Unhoused', crest: '#a9bdb8', desc: 'No name to live up to. Learn faster, and start with an extra skill point.', fx: { learn: .1 }, favours: [] },
  vance: { name: 'House Vance', crest: '#ffd25a', desc: 'They own the power grid, and so the night. Proud, generous, listening to your calls.', fx: { callDmg: .06 }, favours: ['lantern', 'bell'], art: 'circuit' },
  marrow: { name: 'House Marrow', crest: '#e05a5a', desc: 'Salvage money, a ruined name and a daughter who took to the Yard with a sword.', fx: { physDmg: .06 }, favours: ['anchor', 'rust'], art: 'boarding' },
  arkwright: { name: 'House Arkwright', crest: '#7ae0c0', desc: 'Surgeons to every side of every feud. They remember who owes them a kidney.', fx: { hp: .07, stamRegen: .06 }, favours: ['glass', 'lantern'], art: 'suture' },
  halloran: { name: 'House Halloran', crest: '#7aa8ff', desc: 'Built the sea wall. Still standing on it, long after there was any sea.', fx: { guardMax: .15 }, favours: ['anchor', 'bell'], art: 'seawall' },
  thorne: { name: 'House Thorne', crest: '#c890ff', desc: 'Examiners and duellists. Children are graded at breakfast.', fx: { lightSpd: .05 }, favours: ['chart', 'glass'], art: 'ninecuts' },
};

// ---- Attack chains. Times in seconds, distances in pixels. part = body region the blow threatens.
const m = (startup, active, recover, dmg, reach, arc, cost, stun, kb, part, x = {}) => ({ startup, active, recover, dmg, reach, arc, cost, stun, kb, part, ...x });
export const WEAPONS = {
  fists: { name: 'Bare hands', hands: 0, chain: [
      m(.08, .07, .14, 7, 24, 1.5, 4, .22, 40, 'torso', { anim: 'jab' }), m(.08, .07, .15, 7, 24, 1.5, 4, .22, 40, 'arm', { anim: 'cross' }),
      m(.10, .08, .18, 9, 25, 1.9, 5, .26, 50, 'head', { anim: 'hook' }), m(.14, .09, .28, 14, 28, 1.7, 7, .4, 190, 'leg', { anim: 'kick' })],
    heavy: m(.28, .1, .32, 22, 28, 1.6, 14, .5, 220, 'torso', { anim: 'haymaker', guard: 30 }),
    lunge: m(.12, .14, .3, 13, 28, 1.4, 10, .35, 150, 'leg', { anim: 'kick', dash: 230 }) },
  knife: { name: 'Knife', hands: 1, chain: [
      m(.05, .06, .10, 6, 22, 1.4, 3, .16, 20, 'arm', { anim: 'jab', bleed: 1 }), m(.05, .06, .10, 6, 22, 1.4, 3, .16, 20, 'arm', { anim: 'cross', bleed: 1 }),
      m(.05, .06, .11, 6, 22, 1.4, 3, .16, 20, 'leg', { anim: 'jab', bleed: 1 }), m(.09, .07, .2, 12, 24, 1.3, 6, .3, 60, 'torso', { anim: 'thrust', bleed: 2 })],
    heavy: m(.18, .08, .26, 17, 26, 1.1, 11, .3, 60, 'arm', { anim: 'thrust', bleed: 3, backstab: 1.8 }),
    lunge: m(.08, .16, .22, 11, 22, 1.3, 8, .25, 40, 'leg', { anim: 'thrust', dash: 290, bleed: 1 }) },
  blade: { name: 'Cutlass', hands: 1, chain: [
      m(.11, .08, .16, 11, 33, 2.2, 5, .24, 50, 'arm', { anim: 'slash' }), m(.10, .08, .17, 11, 33, 2.2, 5, .24, 50, 'torso', { anim: 'back' }),
      m(.16, .09, .30, 18, 36, 2.6, 8, .4, 170, 'leg', { anim: 'slash', bleed: 1 })],
    heavy: m(.32, .1, .34, 28, 36, 2.0, 15, .5, 190, 'arm', { anim: 'overhead', bleed: 2, sever: 1.5, guard: 24 }),
    lunge: m(.14, .14, .28, 16, 34, 1.2, 10, .3, 120, 'torso', { anim: 'thrust', dash: 230 }) },
  spear: { name: 'Boat spear', hands: 2, chain: [
      m(.14, .08, .18, 12, 48, .55, 5, .24, 60, 'torso', { anim: 'thrust' }), m(.13, .08, .18, 12, 48, .55, 5, .24, 60, 'leg', { anim: 'thrust' }),
      m(.20, .12, .32, 16, 44, 3.4, 9, .4, 200, 'leg', { anim: 'spin' })],
    heavy: m(.36, .1, .34, 27, 60, .4, 15, .45, 240, 'torso', { anim: 'thrust', guard: 28, bleed: 1 }),
    lunge: m(.16, .16, .32, 18, 50, .5, 11, .35, 160, 'torso', { anim: 'thrust', dash: 250 }) },
  hammer: { name: 'Shipwright maul', hands: 2, chain: [
      m(.22, .09, .24, 18, 32, 2.0, 9, .36, 130, 'arm', { anim: 'slash', guard: 18 }), m(.26, .1, .38, 25, 34, 2.2, 11, .5, 230, 'leg', { anim: 'overhead', guard: 26 })],
    heavy: m(.5, .12, .46, 42, 38, 6.3, 22, .7, 280, 'torso', { anim: 'overhead', guard: 60, quake: 1 }),
    lunge: m(.24, .16, .42, 26, 34, 1.8, 15, .5, 240, 'head', { anim: 'overhead', dash: 170, guard: 30 }) },
};
export const KICK = m(.12, .08, .24, 8, 25, 1.5, 6, .28, 120, 'leg', { anim: 'kick' }); // the only option with no working arms
export const GRAPPLE = m(.16, .08, .36, 16, 20, 1.2, 14, .8, 90, 'torso', { anim: 'grab', unblock: 1 });
export const RIPOSTE = m(.06, .08, .2, 26, 32, 1.6, 6, .7, 200, 'torso', { anim: 'haymaker', guard: 50 });

// ---- Status effects. mods are additive onto derived stats while active.
export const STATUS = {
  bleed: { name: 'Bleeding', color: '#c2413b', dps: 1.1, stack: 6, bad: 1, exert: 1, tip: 'Worsens while you sprint, dodge or attack. Use a bandage.' },
  venom: { name: 'Wither venom', color: '#8aa83a', dps: 2.2, stack: 4, bad: 1, tip: 'Steady health loss. Antidote cures it.' },
  lockjaw: { name: 'Lockjaw toxin', color: '#b0a040', stack: 3, bad: 1, mods: { speed: -.1, stamRegen: -.25 }, tip: 'Slows you and chokes stamina recovery. Antidote cures it.' },
  brinebite: { name: 'Brinebite', color: '#5a7fd0', stack: 3, bad: 1, mods: { brineRegen: -.33, cost: .12 }, tip: 'Brine toxin: abilities cost more and Brine barely returns.' },
  burn: { name: 'Burning', color: '#e08a3a', dps: 3, stack: 3, bad: 1, tip: 'Dodge-roll to smother the flames.' },
  fracture: { name: 'Fracture', color: '#d9d2b8', bad: 1, mods: { lightSpd: -.12, resist: -.08 }, tip: 'Slower attacks, weaker defence. Splint it.' },
  exhausted: { name: 'Exhausted', color: '#8c8c8c', bad: 1, mods: { speed: -.18, stamRegen: -.3 }, tip: 'You emptied your stamina.' },
  stun: { name: 'Stunned', color: '#f0e08a', bad: 1, tip: 'Cannot act.' },
  root: { name: 'Rooted', color: '#7a6a4a', bad: 1, tip: 'Cannot move or dodge; can still fight.' },
  blind: { name: 'Blinded', color: '#ffffff', bad: 1, mods: { physDmg: -.2 }, tip: 'Sight reduced to a few steps.' },
  dazed: { name: 'Disoriented', color: '#c090d0', bad: 1, tip: 'Your aim wanders.' },
  internal: { name: 'Internal damage', color: '#93384f', bad: 1, mods: { hp: -.15, stam: -.15 }, tip: 'Lowered maximums until treated.' },
  interference: { name: 'Interference', color: '#4f4f86', bad: 1, tip: 'Callings are silenced.' },
  burnout: { name: 'Burnout', color: '#6a4f86', bad: 1, tip: 'Your Calling is spent after High Water.' },
  rust: { name: 'Rusted', color: '#b4622d', stack: 5, bad: 1, mods: { resist: -.05, guardMax: -.06 }, tip: 'Each layer weakens defence and guard.' },
  heavy: { name: 'Dead weight', color: '#59636e', bad: 1, mods: { speed: -.4 }, tip: 'Dragged down.' },
  oathbroken: { name: 'Oathbroken', color: '#a02020', bad: 1, mods: { physDmg: -.25, callDmg: -.25, resist: -.15 }, tip: 'The price of a broken Oath.' },
  crest: { name: 'Cresting', color: '#e8fff6', mods: { physDmg: .2, callDmg: .2, brineRegen: .8, cost: -.15 }, tip: 'You struck a Whitecap. Everything flows.' },
  moor: { name: 'Moored', color: '#6f8696', mods: { resist: .35, speed: -.35, stagRes: 1 }, tip: 'Immovable.' },
  mirror: { name: 'Mirror coat', color: '#a9dfe6', tip: 'Reflects part of each blow.' },
  cocoon: { name: 'Cocoon', color: '#f2cf7a', mods: { resist: .5 }, tip: 'A shell of folded wings.' },
  echo: { name: 'Echo', color: '#9fb8e8', tip: 'Your next strikes land twice.' },
  tonic: { name: 'Tonic', color: '#7ac08a', mods: { stamRegen: .5 }, tip: 'Stamina returns faster.' },
  opening: { name: 'Opening', color: '#ffe9a8', mods: { counterDmg: .35 }, tip: 'Perfect defence. Strike now.' },
};

// ---- Callings: the innate power each character awakens to. k = behaviour handler in shared/abilities.js
const a = (name, k, cost, cd, cast, desc, x = {}) => ({ name, k, cost, cd, cast, desc, ...x });
export const ABILITIES = {
  hook: a('Drag Hook', 'hook', 14, 4, .18, 'Throw a barbed anchor. The first target is hauled to you.', { dmg: 12, reach: 170 }),
  deadweight: a('Dead Weight', 'nova', 20, 8, .3, 'Everything near you grows impossibly heavy.', { dmg: 10, r: 70, guard: 35, status: ['heavy', 4], fx: 'weight' }),
  moor: a('Moor', 'buff', 18, 16, .1, 'Become immovable: 35% less damage, no stagger, slow steps.', { buff: 'moor', dur: 6 }),
  keelhaul: a('Keelhaul', 'rush', 30, 12, .22, 'Charge, dragging everyone you strike along the seabed.', { dmg: 30, dist: 150, drag: 1, status: ['bleed', 8] }),
  shards: a('Shard Fan', 'fan', 12, 3, .14, 'A fan of glass slivers that open bleeding cuts.', { dmg: 6, n: 4, spread: .5, status: ['bleed', 6], proj: 'shard' }),
  pane: a('Pane', 'pane', 16, 7, .12, 'Raise a standing pane that stops shots. Shatter detonates it.', { dur: 9 }),
  mirror: a('Mirror Coat', 'buff', 22, 15, .1, 'Reflect 40% of melee damage for a while.', { buff: 'mirror', dur: 6 }),
  shatter: a('Shatter', 'shatter', 26, 9, .25, 'Break every pane, and every sliver lodged in bleeding foes nearby.', { dmg: 20, r: 60 }),
  pin: a('Pin', 'pin', 8, 1.2, .08, 'Pin a point on the map. You can hold three.', {}),
  fold: a('Fold', 'fold', 16, 3, .06, 'Fold the chart: step to the pin nearest your aim.', {}),
  lines: a('Crossing Lines', 'lines', 24, 8, .25, 'Cut along every line drawn between your pins.', { dmg: 26 }),
  redraw: a('Redraw', 'redraw', 28, 12, .25, 'Nearby foes are redrawn at your closest pin.', { dmg: 12, r: 110 }),
  toll: a('Toll', 'toll', 15, 4, .15, 'Hang a bell at your aim. It rings after a breath, then again.', { dmg: 14, r: 48 }),
  dampen: a('Dampen', 'nova', 20, 14, .25, 'A dead note. Foes nearby lose their Callings.', { dmg: 5, r: 85, status: ['interference', 4], fx: 'ring' }),
  echo: a('Echo', 'buff', 18, 13, .1, 'Your physical strikes land a second time, softer.', { buff: 'echo', dur: 5 }),
  peal: a('Peal', 'cone', 28, 11, .3, 'A shout of bronze that stuns whatever is in front of you.', { dmg: 22, reach: 95, arc: 1.1, status: ['stun', 1.2] }),
  moths: a('Moth Swarm', 'fan', 14, 4, .15, 'Lantern moths that seek the nearest foe.', { dmg: 8, n: 3, spread: 1.4, seek: 1, status: ['burn', 3], proj: 'moth' }),
  lure: a('Lure', 'lure', 20, 14, .15, 'Leave a burning likeness that draws attackers.', { dur: 6 }),
  flare: a('Flare', 'nova', 18, 11, .18, 'A flash that blinds everyone around you.', { dmg: 8, r: 90, status: ['blind', 3.5], fx: 'flare' }),
  cocoon: a('Cocoon', 'buff', 24, 18, .1, 'Folded wings halve incoming damage.', { buff: 'cocoon', dur: 5 }),
  corrode: a('Corrode', 'cone', 10, 2.5, .12, 'A touch that leaves layers of rust.', { dmg: 9, reach: 34, arc: 1.6, status: ['rust', 10], stacks: 2 }),
  flakes: a('Flake Cloud', 'cloud', 20, 9, .2, 'A drifting cloud of rust at your aim.', { dmg: 3, r: 46, dur: 6, status: ['rust', 8] }),
  seize: a('Seize', 'seize', 24, 9, .2, 'Lock the joints of any foe with 3 or more layers of rust.', { dmg: 16, r: 120 }),
  reclaim: a('Reclaim', 'reclaim', 12, 10, .2, 'Strip all nearby rust and turn it into health and Brine.', { dmg: 7, r: 120 }),
  // House arts, taught only inside the family
  circuit: a('Live Circuit', 'chain', 24, 9, .22, 'Current leaps between up to five foes.', { dmg: 17, r: 120, jumps: 5, status: ['stun', .35] }),
  boarding: a('Boarding Rush', 'rush', 22, 10, .12, 'Cross the deck through everyone on it.', { dmg: 26, dist: 170, status: ['bleed', 7] }),
  suture: a('Field Suture', 'suture', 26, 20, .35, 'Close your wounds and those of allies beside you.', { heal: .2, r: 60 }),
  seawall: a('Sea Wall', 'wall', 24, 14, .16, 'Plant your feet. Everything near you is thrown back and you cannot be moved.', { dmg: 16, r: 78, guard: 60 }),
  ninecuts: a('Nine Cuts', 'flurry', 26, 11, .14, 'Nine measured cuts on one opponent.', { dmg: 5, n: 9, r: 90 }),
};
export const CALLINGS = {
  anchor: { name: 'Anchor', color: '#7f97a8', line: 'You were always the one who stayed.', start: 'hook', high: ['The Long Drop', 'Everyone inside sinks: slowed, dragged to the centre and crushed.'] },
  glass: { name: 'Glass', color: '#9fe0e4', line: 'You notice the crack before the break.', start: 'shards', high: ['House of Panes', 'Slivers fall without end and every cut bleeds.'] },
  chart: { name: 'Chart', color: '#d8b878', line: 'You have never once been lost.', start: 'pin', high: ['The Unmapped', 'Foes are scattered and lines cross them wherever they stand.'] },
  bell: { name: 'Bell', color: '#b99a4a', line: 'You hear a thing before it happens.', start: 'toll', high: ['Drowned Belfry', 'Each toll stuns and silences.'] },
  lantern: { name: 'Lantern', color: '#f0a94a', line: 'People find you in the dark.', start: 'moths', high: ['Night of Wings', 'Blinding moths burn everything they touch.'] },
  rust: { name: 'Rust', color: '#c06a35', line: 'You know that nothing lasts.', start: 'corrode', high: ['Red Harbour', 'All metal, bone and guard corrode by the second.'] },
};
// Awakening is decided by how you answer, not by a roll, so there is nothing to re-roll for.
export const QUESTIONS = [
  ['The tide went out and did not come back. What did you do?', ['Held on to what was left', 'Went out to look', 'Warned the others']],
  ['Something moved on the seabed at night. You…', ['stood your ground', 'studied it']],
];
export const AWAKEN = [['anchor', 'rust'], ['chart', 'glass'], ['bell', 'lantern']];
export const TRAITS = {
  none: { name: 'Unmarked', desc: 'No restriction. Every tree is open to you.', fx: {} },
  dry: { name: 'Dryborn', desc: 'No Brine at all: no Calling, no reinforcement, no High Water. In exchange, an extraordinary body that senses attacks and shrugs off High Water.', fx: { physDmg: .4, hp: .3, stam: .4, speed: .1, resist: .12, stamRegen: .3, lightSpd: .1, parryWin: .04 } },
  deep: { name: 'Deepwell', desc: 'A failing body holding an ocean: far more Brine, much less health and strength.', fx: { hp: -.35, stam: -.2, physDmg: -.25, brineMax: .8, callDmg: .25, brineRegen: .4 } },
};
export const BACKGROUNDS = {
  docker: { name: 'Dock worker', desc: 'Dobbs the smith knows you. Start with a maul.', item: 'maul', rep: {} },
  orphan: { name: 'Lamp-house ward', desc: 'Raised by Wardens. Start with bandages and their trust.', item: 'bandage', rep: { warden: 10 } },
  runner: { name: 'Night runner', desc: 'You rode deliveries for Wreckers, no questions. Start with a knife.', item: 'gutknife', rep: { wrecker: 10 } },
  diver: { name: 'Salvage diver', desc: 'You breathed the deep once. Start with a spear.', item: 'boatspear', rep: { tide: 10 } },
};
export const PATHS = {
  warden: { name: 'Warden', ranks: ['Wick', 'Taper', 'Lantern', 'Beacon', 'Lighthouse'], desc: 'Keep the lights on. Structured missions, examinations, the trust of the Quay.', foe: 'exam_warden', master: 'halloran' },
  wrecker: { name: 'Wrecker', ranks: ['Gull', 'Cormorant', 'Shrike', 'Albatross', 'Stormcrow'], desc: 'Take what the sea left. Contracts, black market and infamy.', foe: 'exam_wrecker', master: 'sable' },
  tideling: { name: 'Tideling', ranks: ['Spat', 'Shoal', 'Reef', 'Trench', 'Abyssal'], desc: 'Let the water in. Lose your human shape, regenerate, and evolve by feeding.', foe: 'exam_tide', master: 'mother' },
};
// Requirements to be allowed to sit the trial for rank i+1.
export const RANK_REQ = [
  { level: 4, quests: 5, perfect: 3 }, { level: 8, quests: 8, perfect: 12, bosses: 1 },
  { level: 13, quests: 12, whitecap: 5, bosses: 3 }, { level: 20, quests: 18, whitecap: 25, bosses: 6, rep: 60 },
];

// ---- Skill trees. n(name, desc, cost, prerequisites, gate{mastery:level | level | rank}, fx / gives)
const n = (name, desc, cost, req, gate, fx, gives) => ({ name, desc, cost, req, gate, fx: fx || {}, gives });
export const TREES = {
  fists: { name: 'Fists', nodes: {
    f1: n('Clean Form', 'Unarmed and weapon attacks 6% faster.', 1, [], {}, { lightSpd: .06 }),
    f2: n('Dockside Rhythm', '+10% physical damage.', 1, ['f1'], { fists: 2 }, { physDmg: .1 }),
    f3: n('Grapple', 'Heavy attack while guarding becomes an unblockable throw.', 2, ['f1'], { fists: 3 }, { grapple: 1 }),
    f4: n('Answering Hand', '+40% damage during an Opening.', 2, ['f2'], { fists: 5 }, { counterDmg: .4 }),
    f5: n('Closing Argument', 'Chain finishers deal 35% more.', 2, ['f2'], { fists: 6 }, { finisher: .35 }),
    f6: n('Breakwater Fist', 'Heavy attacks deal 25% more and crack guards.', 3, ['f3', 'f5'], { fists: 9 }, { heavyDmg: .25, guardDmg: .4 }) } },
  body: { name: 'Conditioning', nodes: {
    b1: n('Sea Legs', '+10% stamina.', 1, [], {}, { stam: .1 }),
    b2: n('Thick Hide', '+10% health.', 1, ['b1'], {}, { hp: .1 }),
    b3: n('Second Wind', '+20% stamina recovery.', 1, ['b1'], { level: 4 }, { stamRegen: .2 }),
    b4: n('Tar and Timber', '8% less damage taken.', 2, ['b2'], { level: 7 }, { resist: .08 }),
    b5: n('Rooted Stance', '+30% stagger resistance.', 2, ['b2', 'b3'], { level: 8 }, { stagRes: .3 }),
    b6: n('Hard to Drown', '+20% health; limbs are 35% harder to lose.', 3, ['b4', 'b5'], { level: 14 }, { hp: .2, limbs: .35 }) } },
  move: { name: 'Footwork', nodes: {
    m1: n('Light Step', '+5% movement speed.', 1, [], {}, { speed: .05 }),
    m2: n('Slip', 'Dodges cost 20% less.', 1, ['m1'], {}, { dodgeCost: -.2 }),
    m3: n('Long Stride', '+15% sprint speed.', 1, ['m1'], { level: 4 }, { sprint: .15 }),
    m4: n('Gale Step', '+25% dodge distance.', 2, ['m2'], { level: 6 }, { dodgeDist: .25 }),
    m5: n('Double Back', 'A perfect dodge restores 20 stamina.', 2, ['m2', 'm3'], { level: 10 }, { dodgeBack: 20 }) } },
  guard: { name: 'Guard', nodes: {
    g1: n('Set Shoulders', '+20% guard.', 1, [], {}, { guardMax: .2 }),
    g2: n('Read the Swing', 'Perfect guard window +0.03s.', 2, ['g1'], { guard: 2 }, { parryWin: .03 }),
    g3: n('Brace', 'Guarding absorbs 10% more.', 1, ['g1'], { guard: 3 }, { blockRed: .1 }),
    g4: n('Find Your Feet', 'Recover from stagger 30% faster.', 2, ['g3'], { guard: 4 }, { stagRec: .3 }),
    g5: n('Riposte', 'Attacking after a perfect guard is a fast, crushing counter.', 3, ['g2', 'g3'], { guard: 6 }, { riposte: 1 }) } },
  brine: { name: 'Brine Control', brine: 1, nodes: {
    c1: n('Feel the Salt', '+12% Brine.', 1, [], {}, { brineMax: .12 }),
    c2: n('Undertow Breathing', '+25% Brine recovery.', 1, ['c1'], { calling: 2 }, { brineRegen: .25 }),
    c3: n('No Drop Wasted', 'Everything costs 10% less Brine.', 2, ['c2'], { calling: 3 }, { cost: -.1 }),
    c4: n('Pressure', '+12% Calling damage, but +8% cost.', 2, ['c1'], { calling: 3 }, { callDmg: .12, cost: .08 }),
    c5: n('Flat Calm', 'Enemies notice you from 35% less distance.', 1, ['c2'], { calling: 4 }, { conceal: .35 }),
    c6: n('Read the Crest', '+6% Whitecap chance on well-timed blows.', 2, ['c3'], { calling: 5 }, { whitecap: .06 }),
    c7: n('Riptide', '+15% Calling damage.', 3, ['c4', 'c6'], { calling: 8 }, { callDmg: .15 }) } },
  reinf: { name: 'Reinforcement', brine: 1, nodes: {
    r1: n('Salted Knuckles', 'Unlocks Reinforcement: spend Brine to hit harder.', 1, [], {}, { reinf: .15 }),
    r2: n('Salted Bones', 'Reinforcement also reduces damage taken by 12%.', 1, ['r1'], { calling: 2 }, { reinfGuard: .12 }),
    r3: n('Tidal Shift', 'Reinforcement flows to defence as you guard: +15% block.', 2, ['r2'], { calling: 4 }, { reinfBlock: .15 }),
    r4: n('Swift Current', 'Reinforcement also adds 10% speed.', 2, ['r1'], { calling: 3 }, { reinfSpeed: .1 }),
    r5: n('Full Body', 'Reinforcement is 20% stronger and 25% cheaper.', 3, ['r3', 'r4'], { calling: 7 }, { reinf: .2, reinfCost: -.25 }) } },
  barrier: { name: 'Barriers', brine: 1, nodes: {
    w1: n('Threshold', '8% less Calling damage taken.', 1, [], { calling: 2 }, { callRes: .08 }),
    w2: n('Still Water', 'Hold V: a small calm that nothing guaranteed can reach.', 2, ['w1'], { calling: 4 }, { still: 1 }),
    w3: n('High Water, unfinished', 'Unlocks High Water. It wavers: small and brief.', 4, ['w2'], { calling: 8, level: 12, trial: 1 }, { domain: 1 }),
    w4: n('High Water, complete', 'Full size and duration, and its effect cannot miss.', 5, ['w3'], { calling: 12, level: 18, rank: 3 }, { domain: 1 }),
    w5: n('Refined Edge', '+30% strength in a High Water clash.', 3, ['w4'], { calling: 14 }, { refine: .3 }) } },
  mend: { name: 'Ebb Mending', brine: 1, nodes: {
    e1: n('Turn the Tide Inward', 'Hold H to turn Brine into health. You cannot move.', 4, [], { calling: 6, level: 9, trial: 1 }, { mend: 1 }),
    e2: n('Knit', 'Mending repairs injured regions and stops bleeding.', 2, ['e1'], { calling: 7 }, { mendPart: 1 }),
    e3: n('Regrow', 'Long mending can restore a lost limb.', 4, ['e2'], { calling: 10 }, { mendLimb: 1 }),
    e4: n('Open Hands', 'Mending also heals allies beside you.', 3, ['e2'], { calling: 9 }, { mendOther: 1 }) } },
  evolve: { name: 'Evolution', path: 'tideling', nodes: {
    t1: n('Gill Slits', '+30% Brine recovery.', 1, [], { fed: 5 }, { brineRegen: .3 }),
    t2: n('Plated Limbs', 'Visible plates. 10% resistance, +10% physical damage.', 2, ['t1'], { fed: 15 }, { resist: .1, physDmg: .1 }),
    t3: n('Second Arms', 'Extra limbs. Light attacks 12% faster; one lost arm does not disarm you.', 3, ['t2'], { fed: 40 }, { lightSpd: .12, extraArms: 1 }),
    t4: n('Lure Organ', 'A glowing lure. +18% Calling damage.', 2, ['t1'], { fed: 25 }, { callDmg: .18 }),
    t5: n('Tide-knit Flesh', 'Regeneration is twice as fast and regrows limbs.', 3, ['t1'], { fed: 30 }, { regen: 1, regrow: 1 }),
    t6: n('Abyssal Crown', 'A crown of spines. +15% health, damage and Calling damage.', 5, ['t3', 't4', 't5'], { fed: 120, rank: 3 }, { hp: .15, physDmg: .15, callDmg: .15, crown: 1 }) } },
  h_vance: { name: 'House Vance', house: 'vance', nodes: {
    hv1: n('On the Grid', '+12% Brine recovery.', 1, [], {}, { brineRegen: .12 }), hv2: n('Live Circuit', 'Learn Live Circuit.', 2, ['hv1'], { level: 4 }, {}, 'circuit'), hv3: n('Overload', 'Live Circuit leaps three more times and sets fires.', 3, ['hv2'], { level: 10 }, { circuit: 3 }), hv4: n('Keeper of the Night', '+12% Calling damage.', 3, ['hv3'], { level: 16, heir: 1 }, { callDmg: .12 }) } },
  h_marrow: { name: 'House Marrow', house: 'marrow', nodes: {
    hm1: n('Deck Fighter', '+6% physical damage.', 1, [], {}, { physDmg: .06 }), hm2: n('Boarding Rush', 'Learn Boarding Rush.', 2, ['hm1'], { level: 4 }, {}, 'boarding'), hm3: n('Red Ledger', 'Bleeding foes take 15% more physical damage from you.', 3, ['hm2'], { level: 10 }, { vsBleed: .15 }), hm4: n('Nothing Left to Lose', 'Below 35% health you deal 25% more damage.', 3, ['hm3'], { level: 16, heir: 1 }, { desperate: .25 }) } },
  h_arkwright: { name: 'House Arkwright', house: 'arkwright', nodes: {
    ha1: n('Steady Hands', 'Supplies heal 30% more.', 1, [], {}, { itemHeal: .3 }), ha2: n('Field Suture', 'Learn Field Suture.', 2, ['ha1'], { level: 4 }, {}, 'suture'), ha3: n('Bone Setter', 'Field Suture also repairs your worst injury.', 3, ['ha2'], { level: 10 }, { sutureBone: 35 }), ha4: n('Do No Dying', '+12% health; limbs are 30% harder to lose.', 3, ['ha3'], { level: 16, heir: 1 }, { hp: .12, limbs: .3 }) } },
  h_halloran: { name: 'House Halloran', house: 'halloran', nodes: {
    hh1: n('Shoulder to It', '+15% guard.', 1, [], {}, { guardMax: .15 }), hh2: n('Sea Wall', 'Learn Sea Wall.', 2, ['hh1'], { level: 4 }, {}, 'seawall'), hh3: n('Buttress', 'Sea Wall refills your guard.', 2, ['hh2'], { level: 10 }, { buttress: 1 }), hh4: n('Nine Years Standing', '10% less damage taken.', 4, ['hh3'], { level: 16, heir: 1 }, { resist: .1 }) } },
  h_thorne: { name: 'House Thorne', house: 'thorne', nodes: {
    ht1: n('Graded at Breakfast', 'Perfect guard window +0.02s.', 1, [], {}, { parryWin: .02 }), ht2: n('Nine Cuts', 'Learn Nine Cuts.', 2, ['ht1'], { level: 4 }, {}, 'ninecuts'), ht3: n('Marked in Red', '+30% damage during an Opening.', 3, ['ht2'], { level: 10 }, { counterDmg: .3 }), ht4: n('Full Marks', '+5% Whitecap chance and 5% faster attacks.', 3, ['ht3'], { level: 16, heir: 1 }, { whitecap: .05, lightSpd: .05 }) } },
  // ---- one tree per Calling
  c_anchor: { name: 'Anchor', calling: 'anchor', nodes: {
    ca1: n('Long Chain', 'Drag Hook reaches 35% further.', 1, [], {}, { hookReach: .35 }),
    ca2: n('Dead Weight', 'Learn Dead Weight.', 1, ['ca1'], { calling: 2 }, {}, 'deadweight'),
    ca3: n('Moor', 'Learn Moor.', 2, ['ca1'], { calling: 3 }, {}, 'moor'),
    ca4: n('Barbed', 'Drag Hook also roots for 1s.', 2, ['ca2'], { calling: 5 }, { hookRoot: 1 }),
    ca5: n('Keelhaul', 'Learn Keelhaul.', 3, ['ca3', 'ca4'], { calling: 7 }, {}, 'keelhaul'),
    ca6: n('Lead Heart', 'Heavy foes take 25% more damage from you.', 3, ['ca5'], { calling: 10 }, { vsHeavy: .25 }) } },
  c_glass: { name: 'Glass', calling: 'glass', nodes: {
    cg1: n('Finer Slivers', 'Shard Fan throws 2 more shards.', 1, [], {}, { shardN: 2 }),
    cg2: n('Pane', 'Learn Pane.', 1, ['cg1'], { calling: 2 }, {}, 'pane'),
    cg3: n('Shatter', 'Learn Shatter.', 2, ['cg2'], { calling: 4 }, {}, 'shatter'),
    cg4: n('Mirror Coat', 'Learn Mirror Coat.', 2, ['cg2'], { calling: 5 }, {}, 'mirror'),
    cg5: n('Lodged Deep', 'Shatter deals 30% more per layer of bleeding.', 3, ['cg3'], { calling: 8 }, { shatterBleed: .3 }) } },
  c_chart: { name: 'Chart', calling: 'chart', nodes: {
    ch1: n('Fold', 'Learn Fold.', 1, [], {}, {}, 'fold'),
    ch2: n('Crossing Lines', 'Learn Crossing Lines.', 2, ['ch1'], { calling: 3 }, {}, 'lines'),
    ch3: n('Fourth Pin', 'Hold a fourth pin.', 2, ['ch2'], { calling: 5 }, { pins: 1 }),
    ch4: n('Redraw', 'Learn Redraw.', 2, ['ch1'], { calling: 5 }, {}, 'redraw'),
    ch5: n('Arrive Swinging', 'Folding grants an Opening.', 3, ['ch3', 'ch4'], { calling: 8 }, { foldOpen: 1 }) } },
  c_bell: { name: 'Bell', calling: 'bell', nodes: {
    cb1: n('Bigger Bronze', 'Toll is 30% wider.', 1, [], {}, { tollR: .3 }),
    cb2: n('Echo', 'Learn Echo.', 1, ['cb1'], { calling: 2 }, {}, 'echo'),
    cb3: n('Dampen', 'Learn Dampen.', 2, ['cb1'], { calling: 4 }, {}, 'dampen'),
    cb4: n('Peal', 'Learn Peal.', 3, ['cb2', 'cb3'], { calling: 6 }, {}, 'peal'),
    cb5: n('Third Ring', 'Toll rings a third time.', 3, ['cb4'], { calling: 9 }, { tollN: 1 }) } },
  c_lantern: { name: 'Lantern', calling: 'lantern', nodes: {
    cl1: n('Flare', 'Learn Flare.', 1, [], {}, {}, 'flare'),
    cl2: n('Fuller Lamp', 'Two more moths.', 2, ['cl1'], { calling: 3 }, { mothN: 2 }),
    cl3: n('Lure', 'Learn Lure.', 2, ['cl1'], { calling: 4 }, {}, 'lure'),
    cl4: n('Cocoon', 'Learn Cocoon.', 2, ['cl3'], { calling: 5 }, {}, 'cocoon'),
    cl5: n('Bright End', 'The Lure explodes when it ends.', 3, ['cl2', 'cl4'], { calling: 8 }, { lureBoom: 1 }) } },
  c_rust: { name: 'Rust', calling: 'rust', nodes: {
    cr1: n('Flake Cloud', 'Learn Flake Cloud.', 1, [], {}, {}, 'flakes'),
    cr2: n('Reclaim', 'Learn Reclaim.', 2, ['cr1'], { calling: 3 }, {}, 'reclaim'),
    cr3: n('Seize', 'Learn Seize.', 2, ['cr1'], { calling: 4 }, {}, 'seize'),
    cr4: n('Rotten Iron', 'Your physical blows add rust.', 3, ['cr2', 'cr3'], { calling: 7 }, { rustHit: 1 }) } },
  // ---- weapon trees, shown and active only with that weapon in hand
  w_knife: { name: 'Knife', weapon: 'knife', nodes: {
    wk1: n('Quick Wrist', 'Knife attacks 8% faster.', 1, [], { knife: 2 }, { lightSpd: .08 }),
    wk2: n('Serration', 'Knife wounds bleed one layer deeper.', 2, ['wk1'], { knife: 4 }, { bleedHit: 1 }),
    wk3: n('From Behind', '+40% damage to backs.', 3, ['wk2'], { knife: 7 }, { backstab: .4 }) } },
  w_blade: { name: 'Cutlass', weapon: 'blade', nodes: {
    wb1: n('Keen Edge', '+10% cutlass damage.', 1, [], { blade: 2 }, { physDmg: .1 }),
    wb2: n('Flat of the Blade', 'Perfect guard window +0.03s.', 2, ['wb1'], { blade: 4 }, { parryWin: .03 }),
    wb3: n('Take the Arm', 'Heavy cuts injure limbs 50% more.', 3, ['wb2'], { blade: 7 }, { sever: .5 }) } },
  w_spear: { name: 'Spear', weapon: 'spear', nodes: {
    ws1: n('Full Extension', '+15% reach.', 1, [], { spear: 2 }, { reach: .15 }),
    ws2: n('Keep Away', 'Spear hits knock back 40% further.', 2, ['ws1'], { spear: 4 }, { knock: .4 }),
    ws3: n('Boarding Charge', 'Sprinting lunges deal 50% more.', 3, ['ws2'], { spear: 7 }, { lungeDmg: .5 }) } },
  w_hammer: { name: 'Maul', weapon: 'hammer', nodes: {
    wh1: n('Let It Fall', '+12% heavy damage.', 1, [], { hammer: 2 }, { heavyDmg: .12 }),
    wh2: n('Unstoppable', '+50% stagger resistance.', 2, ['wh1'], { hammer: 4 }, { stagRes: .5 }),
    wh3: n('Hull Breaker', '+60% guard damage; hits fracture.', 3, ['wh2'], { hammer: 7 }, { guardDmg: .6, fractureHit: 1 }) } },
};
export const NODES = {};
for (const [t, tr] of Object.entries(TREES)) for (const [id, nd] of Object.entries(tr.nodes)) { nd.tree = t; nd.id = id; NODES[id] = nd; }

export const OATHS = {
  openhand: { name: 'Oath of the Open Hand', desc: 'You may never guard. +22% physical damage.', forbids: 'block', fx: { physDmg: .22 } },
  silence: { name: 'Oath of Silence', desc: 'You may never use your Calling. +30% physical damage, +15% resistance.', forbids: 'calling', fx: { physDmg: .3, resist: .15 } },
  nightfall: { name: 'Oath of Nightfall', desc: '+35% Calling damage at night, -35% by day.', forbids: null, fx: {}, night: .35 },
  planted: { name: 'Planted Oath', desc: 'You may never dodge. +20% resistance and stagger resistance.', forbids: 'dodge', fx: { resist: .2, stagRes: .5 } },
  laststand: { name: 'Last Light (90 seconds)', desc: 'No healing of any kind until it ends. +25% to all damage.', forbids: 'heal', dur: 90, fx: { physDmg: .25, callDmg: .25 } },
};

// ---- Items
const it = (name, type, price, desc, x = {}) => ({ name, type, price, desc, ...x });
export const ITEMS = {
  bandage: it('Bandage', 'use', 8, 'Stops bleeding.', { cure: ['bleed'], heal: 8 }),
  antidote: it('Antidote', 'use', 14, 'Clears every toxin.', { cure: ['venom', 'lockjaw', 'brinebite'] }),
  splint: it('Splint kit', 'use', 22, 'Sets fractures and repairs your worst injury.', { cure: ['fracture', 'internal'], part: 40 }),
  broth: it('Kelp broth', 'use', 10, 'Restores health over a moment.', { heal: 45 }),
  tonic: it('Bitter tonic', 'use', 16, 'Stamina returns faster for 30 seconds.', { buff: ['tonic', 30], cure: ['exhausted'] }),
  vial: it('Vial of Brine', 'use', 20, 'Restores 40 Brine.', { brine: 40 }),
  gutknife: it('Gutting knife', 'weapon', 40, 'Fast and mean. Cuts bleed.', { w: 'knife', pow: 1, tier: 1 }),
  cutlass: it('Harbour cutlass', 'weapon', 60, 'Wide cuts, strong against arms.', { w: 'blade', pow: 1, tier: 1 }),
  boatspear: it('Boat spear', 'weapon', 60, 'Keeps trouble at a distance. Needs two hands.', { w: 'spear', pow: 1, tier: 1 }),
  maul: it('Shipwright maul', 'weapon', 60, 'Slow. Breaks guards. Needs two hands.', { w: 'hammer', pow: 1, tier: 1 }),
  saltknife: it('Saltglass knife', 'weapon', 240, 'Hits add Brinebite.', { w: 'knife', pow: 1.35, tier: 2, onhit: ['brinebite', 5] }),
  wardenblade: it('Lamplit cutlass', 'weapon', 260, 'Hits set foes alight.', { w: 'blade', pow: 1.35, tier: 2, onhit: ['burn', 3] }),
  eelspear: it('Eelbone spear', 'weapon', 260, 'Hits add Lockjaw toxin.', { w: 'spear', pow: 1.35, tier: 2, onhit: ['lockjaw', 5] }),
  bellmaul: it("Verger's bell-maul", 'weapon', 300, 'Relic. Heavy blows disorient.', { w: 'hammer', pow: 1.4, tier: 2, onhit: ['dazed', 2] }),
  marrow: it("Marrow's Regret", 'weapon', 900, 'Relic. Returns 6% of damage dealt as health.', { w: 'blade', pow: 1.7, tier: 3, leech: .06 }),
  ninth: it('Ninth Tooth', 'weapon', 1600, 'Relic. Ignores half of all guard.', { w: 'spear', pow: 1.95, tier: 4, pierce: .5 }),
  oilskin: it('Oilskin coat', 'coat', 50, '5% resistance.', { fx: { resist: .05 }, tier: 1 }),
  scalecoat: it('Scale coat', 'coat', 280, '10% resistance, 8% guard.', { fx: { resist: .1, guardMax: .08 }, tier: 2 }),
  abysscoat: it('Trench leathers', 'coat', 800, '13% resistance, 10% health.', { fx: { resist: .13, hp: .1 }, tier: 3 }),
  gullcharm: it('Gull bone charm', 'charm', 60, '+4% speed.', { fx: { speed: .04 }, tier: 1 }),
  pearl: it('Clouded pearl', 'charm', 220, '+15% Brine, 5% lower cost.', { fx: { brineMax: .15, cost: -.05 }, tier: 2 }),
  bellshard: it('Bell shard', 'charm', 600, '+5% Whitecap chance, +8% Calling damage.', { fx: { whitecap: .05, callDmg: .08 }, tier: 3 }),
  stopwatch: it('Stopped watch', 'charm', 900, 'Always 11:58. +8% attack speed, +15% stamina recovery.', { fx: { lightSpd: .08, stamRegen: .15 }, tier: 3 }),
  h_vance: it('Vance fuse key', 'charm', 500, 'Heirloom. +10% Calling damage, 8% lower cost.', { fx: { callDmg: .1, cost: -.08 }, tier: 3 }), h_marrow: it('Marrow signet', 'charm', 500, 'Heirloom. +12% physical damage.', { fx: { physDmg: .12 }, tier: 3 }), h_arkwright: it('Arkwright bone saw', 'charm', 500, 'Heirloom. +12% health, +10% stamina recovery.', { fx: { hp: .12, stamRegen: .1 }, tier: 3 }),
  h_halloran: it('Halloran wall stone', 'charm', 500, 'Heirloom. +20% guard, 5% resistance.', { fx: { guardMax: .2, resist: .05 }, tier: 3 }), h_thorne: it('Thorne report card', 'charm', 500, 'Heirloom. +8% attack speed, +4% Whitecap chance.', { fx: { lightSpd: .08, whitecap: .04 }, tier: 3 }),
  fibre: it('Kelp fibre', 'mat', 2, 'Crafting material.'), iron: it('Salt iron', 'mat', 4, 'Crafting material.'),
  sand: it('Glass sand', 'mat', 4, 'Crafting material.'), ichor: it('Tide ichor', 'mat', 7, 'Crafting material taken from tide-things.'),
  relicbit: it('Relic fragment', 'mat', 40, 'A piece of something that should have stayed drowned.'),
};
export const RECIPES = {
  bandage: { fibre: 2 }, antidote: { fibre: 2, ichor: 1 }, splint: { fibre: 2, iron: 1 }, vial: { ichor: 2, sand: 1 }, tonic: { fibre: 3, ichor: 1 },
  oilskin: { fibre: 8, ichor: 2 }, cutlass: { iron: 8, fibre: 2 }, scalecoat: { fibre: 14, iron: 8, ichor: 10 }, saltknife: { sand: 12, iron: 8, relicbit: 1 },
  wardenblade: { iron: 16, ichor: 8, relicbit: 1 }, eelspear: { fibre: 14, ichor: 14, relicbit: 1 }, pearl: { sand: 16, ichor: 8, relicbit: 1 },
  abysscoat: { fibre: 25, ichor: 25, relicbit: 4 },
};
export const SHOPS = {
  dobbs: ['gutknife', 'cutlass', 'boatspear', 'maul', 'oilskin', 'splint'], nell: ['bandage', 'broth', 'antidote', 'splint', 'tonic'],
  sable: ['vial', 'saltknife', 'gullcharm', 'antidote', 'pearl'], mother: ['vial', 'broth', 'eelspear', 'pearl'], halloran: ['bandage', 'vial', 'wardenblade', 'scalecoat'],
};

// ---- Enemies. Attack: sh(ape), rng = range used at, w/a/r = windup/active/recovery
const at = (sh, rng, w, ac, r, dmg, x = {}) => ({ sh, rng, w, a: ac, r, dmg, ...x });
export const ENEMIES = {
  gutter: { name: 'Gutterling', fac: 'feral', art: 'crab', lv: 1, hp: 34, spd: 52, aggro: 90, xp: 14, coin: [1, 4], drop: { ichor: .4, sand: .2 }, atk: [at('arc', 22, .42, .1, .5, 6, { part: 'leg' })] },
  lurcher: { name: 'Kelp lurcher', fac: 'feral', art: 'kelp', lv: 3, hp: 70, spd: 38, aggro: 100, xp: 26, coin: [2, 6], drop: { fibre: .8, ichor: .3 }, atk: [at('arc', 28, .5, .12, .6, 11, { part: 'torso' }), at('slam', 80, .75, .1, .6, 9, { r: 26, st: ['root', 1.2] })] },
  eelhound: { name: 'Eel hound', fac: 'feral', art: 'eel', lv: 4, hp: 58, spd: 88, aggro: 130, xp: 30, coin: [2, 6], drop: { ichor: .5 }, evade: .25, atk: [at('dash', 90, .45, .28, .6, 12, { spd: 280, part: 'leg', st: ['bleed', 6] }), at('arc', 22, .3, .1, .45, 8, { part: 'leg' })] },
  drifter: { name: 'Bell-jelly', fac: 'feral', art: 'jelly', lv: 6, hp: 62, spd: 34, aggro: 150, xp: 36, coin: [3, 8], drop: { ichor: .7, sand: .3 }, keep: 90, atk: [at('shot', 160, .55, .05, .9, 10, { v: 130, st: ['venom', 6], proj: 'spit' }), at('ring', 34, .5, .1, .7, 9, { r: 38, st: ['lockjaw', 5] })] },
  brute: { name: 'Barnacle brute', fac: 'feral', art: 'brute', lv: 9, hp: 210, spd: 36, aggro: 110, xp: 80, coin: [8, 18], drop: { iron: .8, relicbit: .08 }, block: .45, atk: [at('arc', 32, .6, .12, .7, 20, { part: 'arm', guard: 30, arc: 2.2 }), at('ring', 46, .85, .1, .9, 24, { r: 50, guard: 40, st: ['fracture', 12], part: 'leg' })] },
  shade: { name: 'Siren shade', fac: 'feral', art: 'shade', lv: 11, hp: 130, spd: 62, aggro: 150, xp: 85, coin: [8, 18], drop: { ichor: .8, relicbit: .08 }, evade: .35, keep: 70, atk: [at('shot', 170, .5, .05, .6, 15, { v: 170, n: 3, spr: .5, st: ['dazed', 3], proj: 'note' }), at('ring', 40, .5, .1, .7, 14, { r: 55, st: ['blind', 3] })] },
  commuter: { name: 'Commuter', fac: 'feral', art: 'commuter', lv: 13, hp: 150, spd: 50, aggro: 130, xp: 100, coin: [10, 24], drop: { ichor: .5, iron: .4, relicbit: .1 }, atk: [at('arc', 46, .5, .1, .5, 19, { part: 'head', arc: 1, st: ['dazed', 3] }), at('dash', 100, .5, .2, .6, 17, { spd: 280, part: 'leg' })] },
  thug: { name: 'Wrecker bruiser', fac: 'wrecker', art: 'man', look: 1, lv: 3, hp: 72, spd: 58, aggro: 105, xp: 30, coin: [5, 12], drop: { iron: .3, bandage: .15 }, block: .3, evade: .1, parts: 1, atk: [at('arc', 26, .34, .1, .4, 9, { part: 'torso', combo: 2 }), at('arc', 28, .6, .1, .6, 16, { part: 'arm', guard: 25 })] },
  harpooner: { name: 'Wrecker harpooner', fac: 'wrecker', art: 'man', look: 2, weapon: 'spear', lv: 6, hp: 76, spd: 54, aggro: 160, xp: 42, coin: [6, 16], drop: { iron: .4, relicbit: .04 }, keep: 95, evade: .2, parts: 1, atk: [at('shot', 180, .6, .05, .8, 15, { v: 260, st: ['bleed', 7], proj: 'harpoon', part: 'leg' }), at('arc', 40, .4, .1, .5, 12, { arc: .8 })] },
  patrol: { name: 'Warden patrol', fac: 'warden', art: 'man', look: 3, weapon: 'blade', lv: 7, hp: 120, spd: 62, aggro: 120, xp: 52, coin: [6, 16], drop: { bandage: .3, vial: .15 }, block: .5, evade: .2, parts: 1, atk: [at('arc', 32, .34, .1, .4, 13, { part: 'arm', combo: 2 }), at('dash', 80, .45, .2, .55, 17, { spd: 260 })] },
  dummy: { name: 'Training post', fac: 'dummy', art: 'post', lv: 1, hp: 9999, spd: 0, aggro: 0, xp: 0, coin: [0, 0], drop: {}, atk: [] },
  // examiners scale to the challenger
  exam_warden: { name: 'Examiner Thorne', fac: 'exam', art: 'man', look: 4, weapon: 'blade', scale: 1, boss: 1, lv: 5, hp: 230, spd: 70, aggro: 300, xp: 150, coin: [20, 40], drop: {}, block: .55, evade: .35, adapt: 1, parts: 1, atk: [at('arc', 34, .3, .1, .35, 12, { combo: 3 }), at('dash', 100, .4, .22, .5, 16, { spd: 300 }), at('ring', 44, .6, .1, .6, 18, { r: 48, st: ['burn', 3] })] },
  exam_wrecker: { name: 'Quill, who collects', fac: 'exam', art: 'man', look: 5, weapon: 'knife', scale: 1, boss: 1, lv: 5, hp: 205, spd: 84, aggro: 300, xp: 150, coin: [20, 40], drop: {}, block: .2, evade: .55, adapt: 1, parts: 1, atk: [at('arc', 24, .22, .08, .3, 8, { combo: 4, st: ['bleed', 6] }), at('dash', 110, .35, .2, .45, 14, { spd: 340, st: ['lockjaw', 5] }), at('shot', 150, .4, .05, .5, 10, { v: 260, n: 3, spr: .4, proj: 'shard' })] },
  exam_tide: { name: 'The Elder Spawn', fac: 'exam', art: 'brute', scale: 1, boss: 1, lv: 5, hp: 270, spd: 56, aggro: 300, xp: 150, coin: [20, 40], drop: { ichor: 1 }, block: .2, regen: 2, adapt: 1, atk: [at('arc', 34, .45, .12, .5, 15, { combo: 2 }), at('slam', 130, .7, .1, .6, 17, { r: 34, st: ['root', 1] }), at('ring', 50, .7, .1, .7, 18, { r: 55 })] },
  // bosses
  verger: { name: 'The Drowned Verger', title: 'Keeper of the Chapel', fac: 'feral', art: 'verger', boss: 1, lv: 8, hp: 720, spd: 46, aggro: 170, xp: 420, coin: [60, 90], drop: { relicbit: 1, bellmaul: .35 }, block: .25, adapt: 1, respawn: 120,
    phases: [
      { at: 1, atk: [at('arc', 40, .55, .12, .55, 18, { arc: 2.4, guard: 20 }), at('slam', 150, .8, .1, .5, 16, { r: 34 })] },
      { at: .6, say: 'The bell remembers your name.', atk: [at('arc', 40, .45, .12, .5, 20, { arc: 2.4, combo: 2 }), at('ring', 70, .9, .1, .6, 20, { r: 80, st: ['dazed', 3] }), at('slam', 170, .7, .1, .4, 16, { r: 32, n: 3 })] },
      { at: .25, say: 'Kneel. The water is rising.', summon: ['gutter', 4], atk: [at('ring', 80, .75, .1, .45, 22, { r: 90, st: ['interference', 3] }), at('slam', 190, .6, .1, .35, 18, { r: 34, n: 5 }), at('arc', 42, .4, .12, .4, 22, { arc: 2.6, combo: 3 })] }] },
  marrow: { name: 'Captain Isolde Marrow', title: 'Queen of the Breakers', fac: 'wreckboss', art: 'man', look: 6, weapon: 'blade', boss: 1, lv: 13, hp: 980, spd: 80, aggro: 170, xp: 800, coin: [120, 180], drop: { relicbit: 1, marrow: .25 }, block: .55, evade: .45, adapt: 1, parts: 1, respawn: 150,
    phases: [
      { at: 1, atk: [at('arc', 36, .3, .1, .35, 17, { combo: 3, part: 'arm' }), at('dash', 120, .38, .22, .5, 20, { spd: 340, st: ['bleed', 8] })] },
      { at: .55, say: 'You fight like someone with something left.', atk: [at('arc', 36, .26, .1, .3, 18, { combo: 4, part: 'arm', sever: 1.4 }), at('shot', 180, .4, .05, .4, 16, { v: 330, st: ['bleed', 8], proj: 'harpoon' }), at('dash', 140, .3, .24, .4, 22, { spd: 380, combo: 2 })] },
      { at: .2, say: 'Then drown with me!', atk: [at('ring', 60, .5, .1, .4, 26, { r: 64, st: ['burn', 4] }), at('dash', 150, .28, .24, .3, 24, { spd: 400, combo: 3 }), at('arc', 38, .24, .1, .3, 19, { combo: 5 })] }] },
  matriarch: { name: 'The Reef Matriarch', title: 'World boss', fac: 'feral', art: 'matriarch', boss: 1, world: 1, lv: 15, hp: 2400, spd: 30, aggro: 190, xp: 1300, coin: [160, 260], drop: { relicbit: 1, pearl: .4, bellshard: .15 }, regen: 6, adapt: 1, respawn: 300,
    phases: [
      { at: 1, atk: [at('arc', 54, .6, .14, .6, 24, { arc: 2.6, guard: 30 }), at('shot', 200, .6, .05, .6, 15, { v: 150, n: 6, spr: 1.6, st: ['venom', 8], proj: 'spit' }), at('slam', 190, .8, .1, .5, 22, { r: 40, n: 3 })] },
      { at: .5, say: 'The reef opens.', summon: ['drifter', 3], atk: [at('ring', 90, .9, .1, .6, 28, { r: 105, st: ['lockjaw', 8] }), at('shot', 220, .5, .05, .5, 15, { v: 160, n: 14, spr: 6.28, st: ['brinebite', 8], proj: 'spit' }), at('slam', 200, .65, .1, .4, 24, { r: 40, n: 5 })] }] },
  train: { name: 'The 11:58', title: 'Last train out', fac: 'feral', art: 'train', boss: 1, lv: 17, hp: 1750, spd: 60, aggro: 200, xp: 1900, coin: [200, 300], drop: { relicbit: 1, stopwatch: .3 }, adapt: 1, respawn: 240,
    phases: [
      { at: 1, atk: [at('dash', 190, .7, .42, .7, 26, { spd: 420, part: 'leg', guard: 40 }), at('arc', 60, .5, .12, .5, 22, { arc: 1.8, part: 'arm' }), at('shot', 200, .6, .05, .5, 16, { v: 190, n: 5, spr: .9, st: ['blind', 2], proj: 'note' })] },
      { at: .6, say: 'Mind the gap. Mind the gap. Mind the', summon: ['commuter', 2], atk: [at('dash', 210, .55, .42, .5, 28, { spd: 460, part: 'leg', guard: 40, combo: 2 }), at('slam', 200, .7, .1, .4, 24, { r: 36, n: 5 }), at('arc', 62, .42, .12, .4, 24, { arc: 1.8, combo: 2 })] },
      { at: .25, say: 'This service terminates here.', atk: [at('dash', 230, .45, .42, .35, 30, { spd: 500, part: 'leg', combo: 3 }), at('ring', 90, .75, .1, .45, 28, { r: 100, st: ['stun', .5] }), at('shot', 210, .45, .05, .4, 17, { v: 200, n: 12, spr: 6.28, st: ['blind', 2], proj: 'note' })] }] },
  thorne: { name: 'Lampwright Oriel Vance', title: 'Hand of the Lamp-house', fac: 'lampboss', art: 'man', look: 7, weapon: 'hammer', boss: 1, lv: 13, hp: 1080, spd: 66, aggro: 170, xp: 800, coin: [120, 180], drop: { relicbit: 1, wardenblade: .4 }, block: .65, evade: .2, adapt: 1, parts: 1, respawn: 150,
    phases: [
      { at: 1, atk: [at('arc', 40, .5, .12, .5, 24, { guard: 40, arc: 2.2 }), at('ring', 54, .7, .1, .6, 24, { r: 60, st: ['burn', 4] })] },
      { at: .5, say: 'The lamp burns whether you believe in it or not.', atk: [at('dash', 120, .45, .24, .5, 24, { spd: 300, guard: 40 }), at('shot', 180, .5, .05, .5, 15, { v: 180, n: 5, spr: 1, st: ['burn', 4], proj: 'moth' }), at('arc', 40, .4, .12, .4, 25, { combo: 2, guard: 40 }), at('high', 200, .9, .1, .6, 0, { calling: 'lantern', once: 1 })] }] },
  ninth: { name: 'The Ninth Wave', title: 'What the sea kept', fac: 'feral', art: 'ninth', boss: 1, lv: 20, hp: 2900, spd: 64, aggro: 210, xp: 4000, coin: [400, 600], drop: { relicbit: 1, ninth: .3, bellshard: .4 }, block: .4, evade: .35, adapt: 1, regen: 4, respawn: 240,
    phases: [
      { at: 1, atk: [at('arc', 42, .36, .1, .4, 23, { combo: 3, part: 'arm' }), at('dash', 140, .4, .24, .5, 26, { spd: 360 }), at('slam', 190, .7, .1, .4, 24, { r: 38, n: 3 })] },
      { at: .7, say: 'I was a wave once. I was every wave.', atk: [at('arc', 44, .3, .1, .3, 24, { combo: 4, sever: 1.4 }), at('ring', 90, .8, .1, .5, 28, { r: 95, st: ['heavy', 3] }), at('shot', 200, .45, .05, .4, 18, { v: 200, n: 8, spr: 6.28, st: ['brinebite', 8], proj: 'spit' })] },
      { at: .4, say: 'Come in. The water is every year you lost.', atk: [at('high', 260, 1, .1, .5, 0, { calling: 'anchor', once: 1 }), at('arc', 44, .28, .1, .28, 25, { combo: 5, part: 'leg' }), at('dash', 170, .3, .26, .35, 28, { spd: 420, combo: 2 }), at('slam', 220, .55, .1, .3, 26, { r: 38, n: 6 })] }] },
};

// Global difficulty, tuned with scripts/balance.js
export const TUNE = { mob: { hp: 1, dmg: 1 }, examiner: { hp: 1.35, dmg: 1.25 }, boss: { hp: 1.9, dmg: 1.6 } };

export const NPCS = {
  orla: { name: 'Orla Finch', role: 'Street-light engineer', look: 10, x: 31, y: 62, talk: 'The sea left nine years ago. Some of it never got the message.' },
  dobbs: { name: 'Dobbs', role: 'Smith', look: 11, x: 22, y: 56, shop: 1, craft: 1, talk: 'If it cuts, crushes or pokes, I sold it.' },
  nell: { name: 'Nell Arkwright', role: 'Surgeon, House Arkwright', look: 12, x: 40, y: 56, shop: 1, heal: 1, talk: 'Lost an arm? Sit down. I have a drawer of them.' },
  board: { name: 'Bounty board', role: 'Repeatable work', board: 1, sign: 1, x: 33, y: 57, talk: 'Printouts, photocopies and one very wet business card.' },
  halloran: { name: 'Keeper Halloran', role: 'Wardens, House Halloran', path: 'warden', look: 13, x: 18, y: 69, shop: 1, rank: 1, talk: 'We do not win. We keep the lamps lit until morning. Then we do it again.' },
  sable: { name: 'Sable', role: 'Wreckers', path: 'wrecker', look: 14, x: 86, y: 90, shop: 1, rank: 1, talk: 'The Wardens call it theft. The sea threw it away, love.' },
  mother: { name: 'Mother Undertow', role: 'Tidelings', path: 'tideling', look: 15, art: 'shade', x: 120, y: 52, shop: 1, rank: 1, talk: 'You are mostly water already. We only ask you to admit it.' },
  pell: { name: 'Registrar Pell', role: 'Registry of Houses', look: 18, x: 24, y: 69, talk: 'Five families held this city up by its collar. They would like you to know which one held hardest.' },
  brannock: { name: 'Brannock', role: 'Fighting master', look: 16, x: 44, y: 70, trial: 1, talk: 'Hit the posts. Hold guard the instant you see the swing, not before.' },
  hermit: { name: 'The Hermit of Kelp', role: 'Oaths', look: 17, x: 20, y: 12, oath: 1, talk: 'Give something up and mean it. The Brine pays fair.' },
};

// ---- Quests. Objective kinds: kill, talk, use, reach, rankup
const q = (path, name, giver, end, text, done, obj, rw, x = {}) => ({ path, name, giver, end, text, done, obj, rw, ...x });
const K = (t, c, label) => ({ k: 'kill', t, n: c, label }), U = (t, c, label) => ({ k: 'use', t, n: c, label }), R = (t, label) => ({ k: 'reach', t, n: 1, label }), T = (t, label) => ({ k: 'talk', t, n: 1, label });
export const QUESTS = {
  p1: q(null, 'Lights on Rope Street', 'orla', 'orla', 'Three street lights went out in Ropewalk Rows last night, one after another, like something was walking past them. The breakers are on the poles. Reset them for me? Take the east road.', 'You saw it, then. Wet footprints, and no feet in them. You are not mad. Sit down.', [U('lamp', 3, 'Reset street lights in Ropewalk Rows')], { xp: 40, coin: 15, item: 'bandage' }, { arc: 'Arc I: Low Tide' }),
  p2: q(null, 'What the Water Forgot', 'orla', 'orla', 'Gutterlings. Memories that lost whoever was having them. Most people cannot see them; you can, so they can see you. Brannock will show you how to stand. Then thin them out.', 'And your hands went cold just before you struck, did they not? That is Brine. It is in you now.', [T('brannock', 'Speak with Brannock'), K('gutter', 5, 'Put down Gutterlings')], { xp: 80, coin: 20, item: 'broth' }, { req: 'p1', arc: 'Arc I: Low Tide' }),
  p3: q(null, 'Three Doors', 'orla', null, 'Others will have felt you wake. Halloran keeps the Wardens at the south lamp-house. Sable runs with the Wreckers in the Breakers\' Yard. And on the Trench Lip there is something that calls itself Mother. Hear them. Then choose; none of them lets you choose twice.', '', [{ k: 'path', t: 'any', n: 1, label: 'Join the Wardens, the Wreckers or the Tidelings' }], { xp: 60 }, { req: 'p2', arc: 'Arc I: Low Tide' }),
  // Wardens
  w1: q('warden', 'First Watch', 'halloran', 'halloran', 'The Kelp Stacks have crept a street closer. Cut back the lurchers and learn what is feeding them.', 'Salted meat, laid out in rows. Somebody is feeding them on purpose.', [K('lurcher', 6, 'Clear Kelp lurchers'), U('trace', 3, 'Examine Brine traces in the Stacks')], { xp: 170, coin: 40, rep: ['warden', 10], item: 'vial' }, { req: 'p3', arc: 'Arc II: First Watch' }),
  w2: q('warden', 'Salted Meat', 'halloran', 'nell', 'The meat came through the Cistern under the old metro line. Wreckers guard it. Take the ledger and bring it to Nell; she knows the handwriting.', 'This is my brother\'s hand. He died the year the sea left. Do not tell Halloran yet.', [K('thug', 6, 'Break the Wrecker guard'), U('ledger', 1, 'Find the ledger in the Cistern')], { xp: 260, coin: 60, rep: ['warden', 10], item: 'splint' }, { req: 'w1', arc: 'Arc III: Hidden Hands' }),
  w3: q('warden', 'The Verger', 'halloran', 'halloran', 'The chapel bell has rung every night this week. The chapel has no bell. Go in, and do not kneel.', 'It said your name? They only say names they have been given.', [K('verger', 1, 'Defeat the Drowned Verger')], { xp: 500, coin: 120, rep: ['warden', 15], item: 'wardenblade', sp: 1 }, { req: 'w2', arc: 'Arc IV: The Bell Without a Tower' }),
  w4: q('warden', 'The Queen of the Breakers', 'halloran', 'halloran', 'Isolde Marrow has been selling relics to something on the Trench Lip. End the trade. If she surrenders, let her. She will not.', 'She kept a list of buyers. One of them is us. One of our own lamps. I need to sit down.', [K('harpooner', 6, 'Cut down her harpooners'), K('marrow', 1, 'Defeat Captain Marrow')], { xp: 900, coin: 200, rep: ['warden', 15], item: 'scalecoat', sp: 1 }, { req: 'w3', arc: 'Arc V: The Fracture' }),
  w5: q('warden', 'Night of the Ninth Wave', 'halloran', 'orla', 'It was never a flood. It was one wave, the ninth, and the Lamp-house has been keeping it asleep with stolen things. It is awake. Hold the line.', 'Listen. No bell. No water. I forgot what quiet sounded like.', [K('shade', 6, 'Silence the Siren shades'), K('ninth', 1, 'Defeat the Ninth Wave')], { xp: 3000, coin: 600, rep: ['warden', 25], item: 'bellshard', sp: 3 }, { req: 'w4', arc: 'Arc VI: The Ninth Wave' }),
  // Wreckers
  k1: q('wrecker', 'Finders', 'sable', 'sable', 'Everyone starts by carrying. There are crates in the Yard the Wardens think they have seized. Un-seize them.', 'Quick hands. You did not open them? Good. You wanted to? Better.', [U('crate', 4, 'Recover crates in the Breakers\' Yard'), K('gutter', 6, 'Clear the vermin off them')], { xp: 170, coin: 80, rep: ['wrecker', 10], item: 'vial' }, { req: 'p3', arc: 'Arc II: Finders' }),
  k2: q('wrecker', 'Rival Bidder', 'sable', 'sable', 'A Warden patrol is walking our route on the Lip road, and paying our buyers more than we do. Discourage them, and find out what with.', 'Lamp-house coin. The Wardens are buying relics. Oh, that is delicious.', [K('patrol', 6, 'Break Warden patrols'), U('trace', 2, 'Search the Stacks for the drop points')], { xp: 260, coin: 140, rep: ['wrecker', 10], item: 'antidote' }, { req: 'k1', arc: 'Arc III: Hidden Hands' }),
  k3: q('wrecker', 'Grave Goods', 'sable', 'sable', 'There is a bell-maul in the chapel worth more than this whole yard. Its owner is still holding it.', 'Heavier than it looks. It is still humming. I am not going to keep it in the house.', [K('verger', 1, 'Take the maul from the Drowned Verger')], { xp: 500, coin: 260, rep: ['wrecker', 15], item: 'saltknife', sp: 1 }, { req: 'k2', arc: 'Arc IV: The Bell Without a Tower' }),
  k4: q('wrecker', 'The Lampwright', 'sable', 'sable', 'Oriel Vance, the Lamp-house\'s own hand, has marked everyone you have ever worked with. They are in the Cistern with a hammer and a list. Get there first.', 'They were buying relics to keep something asleep. You just killed the night nurse, love.', [K('patrol', 4, 'Cut through the escort'), K('thorne', 1, 'Defeat Lampwright Vance')], { xp: 900, coin: 420, rep: ['wrecker', 15], item: 'pearl', sp: 1 }, { req: 'k3', arc: 'Arc V: The Fracture' }),
  k5: q('wrecker', 'Salvage Rights', 'sable', 'sable', 'The Ninth Wave is awake, and it owes this city nine years. By the old law, whoever brings down a wreck owns it. Go and claim the biggest one there is.', 'You broke the sea. Do you know what I can charge for that story?', [K('shade', 6, 'Silence the Siren shades'), K('ninth', 1, 'Bring down the Ninth Wave')], { xp: 3000, coin: 1200, rep: ['wrecker', 25], item: 'bellshard', sp: 3 }, { req: 'k4', arc: 'Arc VI: The Ninth Wave' }),
  // Tidelings
  t1: q('tideling', 'First Hunger', 'mother', 'mother', 'You are small and the seabed is full of smaller things. Eat. Do not be ashamed; they are only what someone forgot.', 'You dreamed a stranger\'s childhood last night. That is how it begins.', [K('eelhound', 4, 'Feed on Eel hounds'), K('lurcher', 4, 'Feed on Kelp lurchers')], { xp: 170, coin: 30, rep: ['tide', 10], item: 'vial' }, { req: 'p3', arc: 'Arc II: First Hunger' }),
  t2: q('tideling', 'The Taste of Salt', 'mother', 'mother', 'Men in the Cistern are salting our dead and laying them out as bait. Find the place. Leave no one to do it again.', 'They were not feeding the lurchers. They were fattening them. Someone above wants strong bodies.', [K('thug', 6, 'End the salters'), U('ledger', 1, 'Take their ledger from the Cistern')], { xp: 260, coin: 50, rep: ['tide', 10], item: 'splint' }, { req: 't1', arc: 'Arc III: Hidden Hands' }),
  t3: q('tideling', 'He Who Kneels', 'mother', 'mother', 'The Verger was the first of us, and he prays to go back. His ringing keeps the others from sleep. Be kind. Be quick.', 'Now his strength is yours, and his sorrow. Carry both.', [K('verger', 1, 'Consume the Drowned Verger')], { xp: 500, coin: 80, rep: ['tide', 15], item: 'eelspear', sp: 1 }, { req: 't2', arc: 'Arc IV: The Bell Without a Tower' }),
  t4: q('tideling', 'Put Out the Lamp', 'mother', 'mother', 'The Lampwright comes for the ledger, and burns what they find. Meet them where it is dark.', 'They had a child\'s drawing of the sea in their coat. They were afraid of us and came anyway. Remember that.', [K('patrol', 5, 'Hunt the lamp-bearers'), K('thorne', 1, 'Defeat Lampwright Vance')], { xp: 900, coin: 120, rep: ['tide', 15], item: 'pearl', sp: 1 }, { req: 't3', arc: 'Arc V: The Fracture' }),
  t5: q('tideling', 'The One Who Will Not Share', 'mother', 'mother', 'We are drops. It is the Wave, and it wants every drop back. If it rises there is no city, and there is no us. Refuse it.', 'It called you child, did it not? It calls everyone that. You are your own now. All of us are.', [K('shade', 6, 'Free the Siren shades'), K('ninth', 1, 'Refuse the Ninth Wave')], { xp: 3000, coin: 300, rep: ['tide', 25], item: 'bellshard', sp: 3 }, { req: 't4', arc: 'Arc VI: The Ninth Wave' }),
  // the Houses: a favour, then an heirloom. Finishing the second makes you an heir.
  hv_1: q(null, 'Unpaid Bill', 'pell', 'pell', 'The Vances will not come themselves; they sent a text. Something is drinking the current out of Rope Street. Put a stop to it.', 'They have sent a thumbs-up. From a Vance, that is a hug.', [K('gutter', 8, 'Clear Gutterlings off the grid'), K('drifter', 3, 'Put out Bell-jellies')], { xp: 160, coin: 90, item: 'vial' }, { req: 'p2', side: 1, house: 'vance' }),
  hv_2: q(null, 'The Night Shift', 'pell', 'pell', 'Oriel Vance kept the last fuse key. The train took it, with the rest of the 11:58. Bring it home and they will call you heir.', 'It is warm. It has been warm for nine years.', [K('train', 1, 'Stop the 11:58')], { xp: 900, coin: 200, item: 'h_vance', sp: 1, heir: 1 }, { req: 'hv_1', side: 1, house: 'vance', lv: 12 }),
  hm_1: q(null, 'Family Silver', 'pell', 'pell', 'The Marrows are owed money by people who think the Marrows are finished. Go and be unfinished at them.', 'They paid in full, and one of them cried. It is in the file.', [K('thug', 6, 'Collect from Wrecker bruisers'), K('harpooner', 2, 'Collect from harpooners')], { xp: 160, coin: 140, item: 'vial' }, { req: 'p3', side: 1, house: 'marrow' }),
  hm_2: q(null, 'What Isolde Left', 'pell', 'pell', 'Captain Marrow pawned the signet to a man who boarded the 11:58. She never asked for it back. You could.', 'She will pretend not to care. I have scheduled time for it.', [K('train', 1, 'Stop the 11:58')], { xp: 900, coin: 260, item: 'h_marrow', sp: 1, heir: 1 }, { req: 'hm_1', side: 1, house: 'marrow', lv: 12 }),
  ha_1: q(null, 'Samples', 'pell', 'pell', 'Nell needs tissue from things that will object. She says please. She underlined it.', 'She has asked me not to open the bag. I had not planned to.', [K('lurcher', 5, 'Sample Kelp lurchers'), K('eelhound', 3, 'Sample Eel hounds')], { xp: 160, coin: 90, item: 'splint' }, { req: 'p2', side: 1, house: 'arkwright' }),
  ha_2: q(null, 'House Call', 'pell', 'pell', 'An Arkwright was on the last train, working. The passengers are still in pain. End it kindly and bring back the saw.', 'Her initials are on the handle. Nell will want a minute.', [K('commuter', 4, 'Release the Commuters'), K('train', 1, 'Stop the 11:58')], { xp: 900, coin: 200, item: 'h_arkwright', sp: 1, heir: 1 }, { req: 'ha_1', side: 1, house: 'arkwright', lv: 12 }),
  hh_1: q(null, 'Hold the Corner', 'pell', 'pell', 'No Halloran has ever been asked to be clever. Stand somewhere dangerous until it stops being dangerous.', 'It stopped. Well stood.', [K('lurcher', 5, 'Hold against Kelp lurchers'), K('gutter', 6, 'Hold against Gutterlings')], { xp: 160, coin: 90, item: 'splint' }, { req: 'p2', side: 1, house: 'halloran' }),
  hh_2: q(null, 'The Last Stone', 'pell', 'pell', 'The keystone of the sea wall went out as freight on the 11:58, and the sea left the same night. Your family would rather not discuss it.', 'So it was us. Put it on the mantel and say nothing at dinner.', [K('train', 1, 'Stop the 11:58')], { xp: 900, coin: 200, item: 'h_halloran', sp: 1, heir: 1 }, { req: 'hh_1', side: 1, house: 'halloran', lv: 12 }),
  ht_1: q(null, 'Continuous Assessment', 'pell', 'pell', 'Your grandmother has set coursework. Speed, accuracy, presentation. She is watching from a parked car.', 'Seven out of ten. She has never given an eight.', [K('eelhound', 5, 'Outpace Eel hounds'), K('thug', 3, 'Outclass Wrecker bruisers')], { xp: 160, coin: 90, item: 'tonic' }, { req: 'p3', side: 1, house: 'thorne' }),
  ht_2: q(null, 'Final Examination', 'pell', 'pell', 'A Thorne has sat this paper once a decade. The question is always the same: can you stop a train?', 'Eight. She has asked me to frame it.', [K('train', 1, 'Stop the 11:58')], { xp: 900, coin: 200, item: 'h_thorne', sp: 1, heir: 1 }, { req: 'ht_1', side: 1, house: 'thorne', lv: 12 }),
  hn_1: q(null, 'No Fixed Address', 'pell', 'pell', 'Nobody is asking for you. That is rather the point: I need a thing done by somebody no family can claim. The last train is still running. Stop it.', 'I have entered you in the register under your own name. First new page in a century.', [K('train', 1, 'Stop the 11:58')], { xp: 1000, coin: 300, item: 'stopwatch', sp: 2 }, { req: 'p3', side: 1, house: 'none', lv: 12 }),
  // side work
  s1: q(null, 'Drawer of Arms', 'nell', 'nell', 'Prosthetics need salt iron, and the good seams are out past the Rows. Bring me word of three and I will teach you to splint.', 'Good eye. Here, two kits.', [U('n_iron', 3, 'Work salt iron seams')], { xp: 70, coin: 25, item: 'splint' }, { req: 'p1', side: 1 }),
  s2: q(null, 'Pages from a Dry Log', 'orla', 'orla', 'A ship\'s log was torn up on the night the sea left. Five pages, all over the seabed. I would like to know how it ends.', '"We could hear it leaving, and it sounded like crying." That is the last line. Thank you.', [U('page', 5, 'Find torn log pages across the world')], { xp: 400, coin: 100, item: 'gullcharm', sp: 1 }, { req: 'p2', side: 1 }),
  s3: q(null, 'Inward Tide', 'brannock', 'brannock', 'You want High Water, or to mend yourself? Both ask the same thing: do not flinch. Three Whitecaps, two brutes. Then come back.', 'There. You stopped bracing. The deeper trees are open to you now.', [{ k: 'whitecap', t: 'any', n: 3, label: 'Strike Whitecaps' }, K('brute', 2, 'Defeat Barnacle brutes')], { xp: 500, coin: 60, trial: 1 }, { req: 'p3', side: 1, lv: 8 }),
  s4: q(null, 'The Reef Opens', 'nell', 'nell', 'The Matriarch\'s venom would make a decade of antidote. Nobody sane goes alone. Bring friends.', 'Still warm. Stand back from the jar.', [K('matriarch', 1, 'Defeat the Reef Matriarch')], { xp: 1200, coin: 250, item: 'abysscoat', sp: 1 }, { req: 'p3', side: 1, lv: 12 }),
};
for (const x of Object.values(QUESTS)) x.rw.xp = Math.round(x.rw.xp * 2.2);
export const BOUNTY = ['gutter', 'lurcher', 'eelhound', 'drifter', 'thug', 'harpooner', 'patrol', 'brute', 'shade', 'commuter'];
export const xpFor = l => Math.round(60 * l ** 1.3);
export const masteryFor = l => 12 * l * l;       // total mastery xp needed for mastery level l
export const masteryLevel = v => Math.floor(Math.sqrt((v || 0) / 12));
export const MAX_LEVEL = 30;
