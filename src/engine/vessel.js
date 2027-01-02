// Carrying somebody. How much of them has been swallowed decides how strong they are, what they still know how to do and how hard they pull. What kind of
// body it is decides who wins while you are awake: most people are a bad place to put anything old, some can hold on, and now and then somebody is born whom
// nothing like that can take as long as they are conscious. So whoever is inside waits for the moments they are not: a knock on the head, more pieces at
// once than the body has got used to, or something the two of them have agreed on.
import { clamp, hashStr } from './util.js'; import { TICK } from './rules.js'; import { has } from './combat.js';
/** Everything is counted in twentieths of somebody, so five large pieces are not easier to carry than twenty small ones.
 *  perfect, ill: out of a hundred people. holds: how many twentieths at once a body can take. used: seconds until it has got used to one. first: how long they are out the very
 *  first time, before you find out whether you can hold them. rest: seconds before they can try again, the same however little of them there is (old: for the ones nobody plays). rise: seconds before a dying body can be picked up again. low: below this share of health nobody holds the door any more. Each list runs from an unsuited body to a perfect one. */
export const VESSEL = { perfect: 12, ill: 42, holds: [2, 3, 6], used: [80, 50, 22], first: [45, 22, 6], grow: [1.25, 1, .5], need: [45, 55, 999], wait: [18, 13, 5], swamp: [26, 12, 300], faint: 5, again: 20, free: 60, rest: 20, old: 90, rise: 600, low: [.3, .25, .12], poison: .2 };
export const FITS = ['Ill-suited', 'Sound', 'Perfect'];
/** What comes back to them, and when. */
export const LADDER = [[0, 'A voice, a mouth on your skin and your eyes to look through. Two of their moves, should they ever get out.'], [.1, 'Your arm, for a moment at a time. Three of their moves.'], [.15, 'Everything they fought with. A domain, if they ever had one. Flesh that grows back.'], [.5, 'The largest thing they could do.'], [.75, 'Very nearly what they were.'], [1, 'All of it. And everything the body can do beside that: two full sets of moves, and you change between them.']];
export const shareOf = S => clamp((S.eaten || 0) / (S.total || 1), 0, 1), unitOf = S => 20 / (S.total || 20);
/** How much of their old strength they have when they are out. One of twenty is a quarter of it, three are two fifths, fifteen nearly all. */
export const strengthAt = x => x <= 0 ? .12 : .12 + .88 * x ** .62;
/** Which of their moves they remember. */
export const recalls = (x, L) => L.filter((s, i) => s.max ? x >= .5 : x >= .15 || i < (x >= .1 ? 3 : 2));
/** How many of the six places are theirs when they are out. The others stay with the body's own moves, until all of them is there and each has a bar of their own. */
export const placesOf = x => x >= 1 ? 6 : x < .1 ? 2 : x < .5 ? 3 : x < .75 ? 4 : 5;
export const fitOf = c => !c ? 1 : c.cage ? 2 : Math.abs(hashStr(c.id + 'fit')) % 100 < VESSEL.ill ? 0 : 1;
/** Born for it. */
export const bornCage = c => c.trait === 'tough' || c.trait === 'giftBody' || Math.abs(hashStr(c.id + 'v')) % 100 < VESSEL.perfect ? 1 : 0;
/** How much more is in there than the body has got used to. The newest piece is never too much by itself. */
export const strainOf = (c, S) => Math.max(0, (S.eaten - (c.used ?? S.eaten) - 1) * unitOf(S));
/** How far the marks have spread over somebody who is still themselves: chest, back and shoulders, arms, hands and feet, face. Out, they are everywhere. */
export const spread = x => x >= .75 ? 4 : x >= .5 ? 3 : x >= .25 ? 2 : x >= .1 ? 1 : 0;
const WAY = ['east', 'south-east', 'south', 'south-west', 'west', 'north-west', 'north', 'north-east'];
export const vessel = {
  eff: S => strengthAt(shareOf(S)),
  /** As high as their hold can climb while you are awake. In a perfect vessel it never comes near enough. */
  gripCap(c, S) { const x = shareOf(S), f = fitOf(c); return S.vow ? 100 : f === 2 ? 30 : f ? 40 + 60 * x : 60 + 40 * x; },
  gripNeed: c => VESSEL.need[fitOf(c)],
  /** What a piece does on its way down. */
  swallowed(p, S, first) {
    const c = p.hostCh || p.ch, f = fitOf(c), over = strainOf(c, S) - VESSEL.holds[f], swamp = over > 0 ? Math.min(VESSEL.swamp[2], VESSEL.swamp[0] + over * VESSEL.swamp[1]) : 0, secs = Math.max(first ? VESSEL.first[f] : 0, swamp);
    if (f === 0 && first) { p.hp = Math.min(p.hp, p.maxHp * .35); this.toast(p, 'It goes down like poison. Most people do not survive this, and your body is not made for it.', 'bad'); }
    if (swamp) this.toast(p, 'Too much at once. Your body cannot keep up with it.', 'bad'); if (!secs) return; this.later(22, () => { if (p.dead || p.down || p.wiped || p.duel || p.driver && p.driver !== 'host' || this.souls[c.soul] !== S || p.ch !== c) return; if (!this.awake(S)) { if (swamp) this.sleepNow(p, null, 4, 1); return; } this.possess(p, S, this.wheelOf(S), secs); p.swamped = swamp ? 1 : 0; if (first && !swamp) p.hostSend?.({ t: 'toast', s: f === 2 ? 'For a moment you are not there. And then you notice that you could be.' : 'You are not the one moving any more.', k: 'bad' }); });
  },
  wheelOf: S => S.kind === 'npc' && !S.local ? 'ai' : 'guest',
  /** The body gets used to what is in it, a piece at a time. */
  getUsed(p, S) { const c = p.hostCh || p.ch; if ((c.used ??= S.eaten) >= S.eaten) { c.used = S.eaten; c.usedT = 0; return; } c.usedT = (c.usedT || 0) + 1; if (c.usedT < VESSEL.used[fitOf(c)] * unitOf(S)) return; c.usedT = 0; c.used++; if (c.used >= S.eaten) this.toast(p, 'Your body has got used to all of it.', 'good'); this.soulState(p); },
  /** Somebody who carries another has gone under. This is what they have been waiting for. */
  faints(p) {
    const S = p.kind === 'p' && !p.hostCh && this.soulOf(p); if (!S || !this.awake(S) || p.spar || p.duel || p.faintCd > this.tick) return; p.faintT = this.tick + VESSEL.faint * TICK; p.faintCd = this.tick + VESSEL.again * TICK; if (S.guestSend) return void S.guestSend({ t: 'toast', s: 'They have gone under. Nobody is holding you. Now.', k: 'quest' }); if (S.kind === 'npc' && Math.random() < .35 + .5 * shareOf(S)) this.later(12, () => { if (!p.hostCh && !p.down && !p.dead && this.soulOf(p) === S) this.slipOut(p, S); });
  },
  /** Out, because nobody was there to stop it. */
  slipOut(p, S) { const c = p.ch, x = shareOf(S), f = fitOf(c); p.faintT = 0; for (const k of ['ko', 'stun', 'daze']) delete p.st[k]; if (!this.possess(p, S, this.wheelOf(S), (20 + 100 * x) * [1.4, 1, .6][f])) return false; p.late = 6; return true; },
  /** null when they may have the body, otherwise why not. */
  takeBlock(p, S, by) {
    if (p.dead || p.wiped) return 'The body is failing'; if (p.driver && p.driver !== 'host') return 'Already out'; if (p.scene) return 'It is happening'; if (p.down) return !this.awake(S) ? 'Nobody is awake in there' : S.riseT > this.time ? `You have picked them up too recently (${Math.ceil(S.riseT - this.time)}s)` : null; if (p.duel) return 'Not during a bout'; const c = p.hostCh || p.ch, V = this.vowIn(S), f = fitOf(c), g = S.grip || 0; if (by === 'guest' && this.under(p) && this.awake(S)) return null; if ((S.cd || 0) > this.time) return `Not yet (${Math.ceil(S.cd - this.time)}s)`;
    if (by === 'host') return f === 2 || S.kind === 'npc' && S.local || S.local || V?.cond === 'call' ? null : 'Only a perfect vessel can let somebody out and be sure of getting back in. You would need a vow'; if (V) { if (V.cond === 'hurt' && p.hp > p.maxHp * .5) return 'Only while they are below half health'; if (V.cond === 'call') return 'Only when they call you'; return null; }
    /* barely standing, barely there */ if (by === 'guest' && this.failing(p, c)) return null; if (f === 2) return 'They are awake, and they are holding the door. Wait until they are not, or make them an offer'; if (S.kind === 'player' && g < VESSEL.need[f]) return shareOf(S) < .25 && f ? `There is too little of you in here to take it (${Math.floor(g)} of ${VESSEL.need[f]})` : `Your grip is not strong enough (${Math.floor(g)} of ${VESSEL.need[f]})`; if (S.kind === 'npc' && shareOf(S) < .25 && f) return 'Too little'; return null;
  },
  /** Nobody is holding the door. */
  under(p) { return !!p.blackout || !!p.down || has(p, 'ko') || (p.faintT || 0) > this.tick; },
  /** So badly hurt that there is hardly anybody left to hold on. */
  failing(p, c = p.hostCh || p.ch) { return p.hp <= p.maxHp * VESSEL.low[fitOf(c)]; },
  takeOver(p, by) {
    const S = this.soulOf(p); if (!S) return; const why = this.takeBlock(p, S, by); if (why) { (by === 'guest' && S.guestSend ? S.guestSend : p.send)({ t: 'toast', s: why, k: 'bad' }); return false; } if (p.down) return this.rise(p, this.wheelOf(S)); const c = p.ch, V = this.vowIn(S), x = shareOf(S), f = fitOf(c); if (by === 'guest' && this.under(p) && !V) return this.arise(p, S, () => this.slipOut(p, S)); const low = by === 'guest' && !V && this.failing(p, c);
    const secs = by === 'host' && V?.cond !== 'call' ? VESSEL.free : V ? V.take : (S.kind === 'npc' ? 60 : this.seizeTime(S.grip || 0)) * (.35 + .65 * x) * (f ? 1 : 1.3); if (low) return this.arise(p, S, () => this.possess(p, S, this.wheelOf(S), Math.max(secs, 45), '')); const ok = this.possess(p, S, by === 'host' && S.local ? 'guest' : this.wheelOf(S), secs, V && S.vow === 'minute' ? this.pack.vesselWord || 'Now.' : ''); if (ok && S.vow === 'minute') { p.oath = 1; this.toast(p, 'One minute, and nobody is to be hurt. That was the deal.', ''); } return ok;
  },
  /** How long before you can push back, and how often you have to. Somebody made for it hardly has to try. */
  waitFor(p, S) { const c = p.hostCh, f = fitOf(c); return VESSEL.wait[f] + [14, 9, 9][f] * shareOf(S) + (p.late || 0); },
  strikesFor(c, S) { const x = shareOf(S), f = fitOf(c), more = (x >= .5 ? 1 : 0) + (x >= .75 ? 1 : 0); return f === 2 ? 1 + more : f ? 3 + more : 5 + (more ? 1 : 0); },
  /** The pieces know each other. Whoever carries one can feel another. */
  feelsPieces(p, S) {
    const L = S.loose.filter(f => f.eid), key = L.map(f => f.eid).join(); if (p.kin === key) return; const was = p.kin === undefined ? null : new Set(p.kin.split(',').map(Number)), fresh = L.filter(f => !was?.has(f.eid)); p.kin = key; this.soulState(p); if (!fresh.length) return;
    if (!was && fresh.length > 1) return this.toast(p, `Something in you turns over. ${fresh.length} more pieces are out there, and you know where.`, 'quest');
    for (const f of fresh.slice(0, 3)) { const d = (f.z || 'world') === p.zone && !p.domIn ? Math.hypot(f.x - p.x, f.y - p.y) : 1e9; this.toast(p, `Something in you turns over. There is another piece ${d < 160 ? 'right here' : d < 900 ? 'to the ' + WAY[Math.round(((Math.atan2(f.y - p.y, f.x - p.x) + 6.2832) % 6.2832) / .7854) % 8] : 'out there: ' + this.placeName(f)}.`, 'quest'); }
  },
  /** What the one carrying them can point at, asleep or awake: every piece that is lying somewhere, and none that is in somebody's pocket. */
  kinOf(S) { return S.loose.filter(f => f.eid).map(f => [f.z || 'world', Math.round(f.x), Math.round(f.y), this.placeName(f)]); },
  /** A mouth opens in the hand that holds it. */
  gulp(p, S) { const c = p.ch; if (!(c.frags?.[S.id] > 0)) return false; this.fx(p, { e: 'phase', x: p.x, y: p.y - 14, c: S.vmC }); p.hostSend?.({ t: 'toast', s: 'A mouth opens in the palm of your hand, and the piece you were carrying is gone.', k: 'bad' }); this.eat(p, S.id); return true; },
  /** Is this somebody an oath protects? People, all of them. Spirits were never part of it. */
  sworn(b) { return b.kind === 'c' || b.kind === 'p' && b.path !== 'spirit' || b.kind === 'n' && !b.app?.curse || !!b.mob?.human; },
};

