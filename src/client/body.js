// Which part of a body an effect comes out of, and what that body has to be doing while it does. Nothing here is a guess in
// pixels: every sprite reports where its own mouth, hands and so on are in the frame being shown (`sprite.at`).
// Every effect the engine can send must be in one of the two tables. tests/looks.test.js refuses anything that is not.
export const EMIT = {
  tongue: { at: 'mouth', pose: 'lick', open: 1 }, howl: { at: 'mouth', pose: 'howl', open: 1, t: .7 }, word: { at: 'mouth', open: 1, t: .6 },
  cough: { at: 'mouth', open: 1, t: .35 }, retch: { at: 'mouth', open: 1, t: .75 }, chokeup: { at: 'mouth', open: 1, t: .4 }, gnaw: { at: 0 }, clap: { at: 'hands' }, shot: { at: 'muzzle' }, eyeout: { at: 'eye' }, mar: { at: 'eye' }, mend: { at: 'crown' }, wheel: { at: 'wheel' }, reload: { at: 'hands' }, taunt: { at: 'mouth', open: 1, t: .8 }, grasp: { at: 'hands' }, say: { at: 0, open: 1, t: .7 }, plea: { at: 'eye' }, face: { at: 'mouth' }, domcast: { at: 0 }, domclash: { at: 0 }, ignite: { at: 'hands' },
};
/** Everything else belongs to the ground, the air, a wound chosen by where the blow landed, or the screen. */
export const WORLD = new Set('parry regrown art seat mount absorb alert awaken bhit bite blink bolt boom buff burst carve cast cavein charged chase clash claw close cone counter crack crash crown curtain die door disarm dissolve dodge domain down dread drip entrance fin finale fists fizz flash flashgo flick fray gather gb gore gorelite grab gut headshot heal hit honk hop impale inf jets jolt ko level link maxout nature num pd pg phase ping poof pound pulse quest ready reel resolve rip scrape sever shatterice simple skid slam spark splash step still struggle summon swing swingAt take tap tele thit tip trail txt unleash wipe wreck warped late furrow bfwind ending nerves shell domturn domend coffin shove lidoff toll shears'.split(' '));
const NEEDS = /speak|cheer|choked|howl|lick/;
/** Should this face have its mouth open right now? */
export const gapes = (e, T) => NEEDS.test(e.anim) || e.openT > T;
/** World position of a named part, as drawn this frame. Falls back to the middle of the body. */
export function part(e, name) { const c = e.img, s = c?.own ? 1 : e.sc || 1, p = c?.at?.[name] || (name === 'trunk' || name === 'muzzle' ? c?.at?.hands : c?.at?.mouth); if (!p) return { x: e.rx, y: e.ry - 16 - (e.rz || 0), ok: 0 }; return { x: e.rx + (p[0] - c.ox) * s, y: e.ry - (e.lifted || 0) + (p[1] - c.oy) * s, ok: 1 }; }
/** Where the top of their head is right now, whatever they are and however they are standing. */
export function headTop(e) { const a = e.img?.at, k = e.img?.own ? 1 : e.sc || 1, p = a?.crown ? part(e, 'crown') : a?.mouth ? part(e, 'mouth') : null; if (!p?.ok) return { x: e.rx, y: e.ry - (e.lifted || 0) - 43 * k }; return { x: Math.abs(p.x - e.rx) < 7 ? e.rx : p.x, y: a.crown ? p.y : p.y - 14 * k }; }
/** Move an effect onto the body it belongs to, and put that body in a state to produce it. */
export function attach(f, e, T) { const E = EMIT[f.e]; if (!E || !e?.app) return f; const t = f.d ? f.d / 30 : E.t || .3; if (E.open) e.openT = T + t; if (E.pose) e.force = { nm: E.pose, until: T + t }; if (!E.at) return f; const p = part(e, E.at); return p.ok ? { ...f, x: p.x, y: p.y } : f; }
