// Ordinary people. Almost none of them can see what is standing next to them; a few feel something, and cross the street without knowing why.
// What all of them can see is somebody being thrown across the road by nothing at all. The ones who see it run, the ones who see them run, run.
import { rnd2, dist } from './util.js'; import { TICK } from './rules.js'; import { has } from './combat.js';
/** How many can see, how many only feel it, and how far off. */
export const SIGHT = { see: .03, feel: .17, near: 130, far: 175 };
/** Panic: how far the first shock carries, how far it jumps from one person to the next, and how many times. */
export const PANIC = { hurt: 120, death: 210, pass: 92, gen: 5, sec: [5, 9], rest: 6 };
const FELT = ['Do you feel that?', 'Something is wrong here.', 'I want to go home. Now.', 'Why is it so cold all of a sudden?', 'My ears are ringing.'], SAW = ['What IS that?!', 'You don\'t see it? You don\'t SEE it?!', 'There is something on the wall!'], RAN = ['Run!', 'They just... they just fell!', 'Go, go, go!', 'There was nobody there! There was NOBODY THERE!', 'Somebody call someone!', 'Not that way!'], pick = L => L[Math.random() * L.length | 0];
export const fright = {
  /** 2 = sees them as they are, 1 = only feels that something is there, 0 = nothing. The same person is always the same. */
  senses(e) { if (e.sens === undefined) { const r = rnd2(e.id, 7, 31); e.sens = r < SIGHT.see ? 2 : r < SIGHT.feel ? 1 : 0; } return e.sens; },
  /** Would an ordinary person see nothing there? Spirits, and everything called up out of somebody's energy. */
  unseen(o) { return o.kind === 'p' ? o.path === 'spirit' && !o.hostCh : o.kind === 'm' ? !o.mob?.human : o.kind === 'n' ? !!o.app?.curse || o.faction === 'spirit' : false; },
  /** What a passer-by notices, a couple of times a second. */
  notice(e) {
    const T = this.tick, s = this.senses(e); let fight = null, thing = null, fd = SIGHT.near, td = s === 2 ? SIGHT.near : SIGHT.far; this.near(e.zone, e.x, e.y, s ? SIGHT.far : SIGHT.near, o => { if (o.kind === 'o' || o.kind === 'b' || o.kind === 'c' || o.dead || o === e) return; const d = dist(e, o); if (this.unseen(o)) { if (s && d < td && !has(o, 'veil')) { td = d; thing = o; } } else if (o.combatT > T - 20 && !o.duel && d < fd) { fd = d; fight = o; } });
    if (fight) return this.scare(e, fight.x, fight.y, 2, 0); if (!thing) return; if (s === 2) { if (!(e.panic > T) && Math.random() < .5) this.say(e, pick(SAW), 3); return this.scare(e, thing.x, thing.y, 2, 0); }
    if (e.uneasy > T || e.panic > T) return; e.uneasy = T + 4 * TICK; e.uA = Math.atan2(e.y - thing.y, e.x - thing.x) + (Math.random() - .5) * .8; e.still = false; this.fx(e, { e: 'nerves', id: e.id, x: e.x, y: e.y, t: 60 }, 420); if (!(e.saidT > T) && Math.random() < .35) { e.saidT = T + 40 * TICK; this.say(e, pick(FELT), 3.5); }
  },
  /** Something happened to somebody, in front of everybody. */
  alarm(e, k) {
    const T = this.tick; if (e.domIn || e.alarmT > T && k < 1 || this.zones[e.zone].regionAt(e.x, e.y)?.safe && k < 1) return; e.alarmT = T + 20; /* nobody new walks into a street where that is going on */ if (k >= 1) for (const p of this.players.values()) if (p.zone === e.zone && dist(p, e) < 420) p.emptyT = T + 9 * TICK; const r = k < 1 ? PANIC.hurt : PANIC.death; this.near(e.zone, e.x, e.y, r, o => { if (o.kind === 'c' && o !== e) { const d = dist(e, o); this.scare(o, e.x, e.y, 0, Math.round(3 + d / 14 + Math.random() * 5)); } }); for (const c of this.cars || []) if (c.net && !c.gone && !c.by && !c.fled && c.zone === e.zone && dist(c, e) < r) { c.fled = 1; c.sp = Math.max(c.sp, 90); }
  },
  /** One of them starts to run, and is seen running. */
  scare(e, x, y, g, wait) {
    const T = this.tick; if (e.dead || e.trapped || e.follow || e.askTill || e.ask || e.seized) return; if (e.panic > T) { if (g === 0 && !(e.turnT > T)) { e.turnT = T + 30; e.pA = Math.atan2(e.y - y, e.x - x) + (Math.random() - .5) * .7; e.panic = Math.max(e.panic, T + 4 * TICK); } return; } if (g > 2 && e.calmT > T || e.frT > T) return; e.frT = T + wait + 2;
    const go = () => { const t = this.tick; if (e.dead || e.gone || e.panic > t) return; e.still = false; e.panic = t + Math.round((PANIC.sec[0] + Math.random() * (PANIC.sec[1] - PANIC.sec[0])) * TICK * (1 - g * .08)); e.calmT = e.panic + PANIC.rest * TICK; e.pA = Math.atan2(e.y - y, e.x - x) + (Math.random() - .5) * .7; if (!(this.cryT > t) && Math.random() < .3) { this.cryT = t + 18; this.say(e, pick(RAN), 2.5); } if (g >= PANIC.gen) return; this.later(8 + Math.random() * 12 | 0, () => { if (e.dead || e.gone) return; this.near(e.zone, e.x, e.y, PANIC.pass, o => { if (o.kind === 'c' && o !== e && !(o.panic > this.tick) && Math.random() < .8 - g * .1) this.scare(o, x, y, g + 1, 2 + Math.random() * 7 | 0); }); }); };
    if (wait > 0) this.later(wait, go); else go();
  },
};
