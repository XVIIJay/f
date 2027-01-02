// One body. Whoever gets out moves the same person around: their name, their level, their bag, their jobs, their wounds. What they bring is strength,
// and the moves they remember. So there is no second sheet, only the one that was there, with a few things laid over it for as long as it lasts.
import { derive, tierOf } from './rules.js'; import { shareOf, strengthAt, recalls, placesOf } from './vessel.js';
/** An object that reads and writes through to another, except for the keys that are kept apart. */
export const laid = (base, own, mine = k => Object.hasOwn(own, k)) => {
  const at = k => mine(k) ? own : base; return new Proxy({}, {
    get: (_, k) => at(k)[k], set: (_, k, v) => { at(k)[k] = v; return true; }, has: (_, k) => k in at(k), deleteProperty: (_, k) => delete at(k)[k],
    ownKeys: () => [...new Set([...Reflect.ownKeys(base).filter(k => !mine(k)), ...Reflect.ownKeys(own)])],
    getOwnPropertyDescriptor: (_, k) => Object.hasOwn(at(k), k) ? { value: at(k)[k], writable: true, enumerable: true, configurable: true } : undefined,
  });
};
/** The sheet while somebody else is out: all of the vessel's, with a bar made of both: the more of the passenger there is, the more of it is theirs.
 *  With every piece there are two full bars, `bar` for the one in use and `bar2` for the other; `side` is 1 while the body's own is up. */
export function sharedSheet(pack, H, S) {
  const C = S.ch, x = shareOf(S), B = pack.techniques[C.tech], know = B ? recalls(x, B.skills.filter(s => C.nodes['tech.' + s.id] || s.id === B.skills[0].id)) : [], ids = know.map(s => s.id), extra = {};
  for (const id of ids) extra['tech.' + id] = 1; if (C.nodes['tech.vary']) extra['tech.vary'] = 1; if (x >= .1 && C.nodes['rct.spark']) extra['rct.spark'] = 1; if (x >= .15) for (const k in C.nodes) if (!/^(tech|gift|phys|move|def)\./.test(k)) extra[k] = C.nodes[k];
  for (const k in extra) if (H.nodes[k]) delete extra[k]; /* what they can both do is written down once, with the one whose body it is */
  const lead = [...C.bar.filter(k => ids.includes(k)), ...ids.filter(k => !C.bar.includes(k))], rest = H.bar.filter(k => k && !ids.includes(k)), N = H.bar.length, six = L => [...L.slice(0, N), ...Array(Math.max(0, N - L.length)).fill(null)], whole = x >= 1 && B && rest.length > 0, k = whole ? N : Math.max(placesOf(x), N - rest.length), bar = six(whole ? lead : [...lead.slice(0, k), ...rest, ...lead.slice(k)]), bar2 = whole ? six(rest) : null;
  const of = new Set(B ? B.skills.flatMap(s => s.r ? [s.id, s.r.id] : [s.id]) : []), T = pack.techniques[H.tech], theirs = new Set(T && T !== B ? T.skills.flatMap(s => s.r ? [s.id, s.r.id] : [s.id]) : []), mine = k => of.has(k) && !theirs.has(k); H.mastery ||= {}; H.tamed ||= {}; C.mastery ||= {}; C.tamed ||= {};
  return laid(H, { bar, bar2, side: 0, ride: B ? { tech: C.tech, ids, dom: x >= .15 ? 1 : 0, own: T?.domain && H.nodes['domain.inc'] ? 1 : 0 } : null, nodes: laid(H.nodes, extra), mastery: laid(H.mastery, C.mastery, k => T === B ? Object.hasOwn(C.mastery, k) : mine(k)), tamed: laid(H.tamed, C.tamed, k => T === B ? Object.hasOwn(C.tamed, k) : mine(k)) });
}
/** More than either of them alone: whichever is stronger in it, and part of the other on top. */
const both = (h, t, k, add) => Math.max(h, t * k) + add * Math.min(h, t * k);
export const shared = {
  /** With all of them in there: the other set of moves. Nothing is lost on the way, waits go on where they were. */
  otherSide(p, v) { const c = p.ch; if (!p.hostCh || !c.bar2 || (v === undefined ? 0 : (v ? 1 : 0) === c.side)) return false; [c.bar, c.bar2] = [c.bar2, c.bar]; c.side = c.side ? 0 : 1; p.act?.hold && !p.act.fired && (p.holdSkill = false); this.sheetDirty(p); return true; },
  /** What the one who is out adds to a body that stays what it is. It only ever adds. */
  lendBody(p, S) {
    const k = strengthAt(shareOf(S)), D = derive({ ...S.ch, vows: [], equip: {}, app: p.hostCh.app, perks: [] }, this.pack.items), t0 = tierOf(p.hostCh); p.maxHp = Math.round(both(p.maxHp, D.hp, .6 + .4 * k, .3 * k)); p.maxCe = Math.round(both(p.maxCe, D.ce, .6 + .4 * k, .4 * k)); p.maxSt = Math.max(p.maxSt, D.st); p.phys = both(p.phys, D.phys, k, .5); p.tech = both(p.tech, D.tech, k, .5); p.armor = both(p.armor, D.def, k, .3); p.speed = Math.max(p.speed, p.speed + (D.speed - p.speed) * k); p.d.cost = Math.min(p.d.cost, p.d.cost + (D.cost - p.d.cost) * k); p.d.ceRegen = Math.max(p.d.ceRegen, D.ceRegen * k); p.d.refine = Math.max(p.d.refine, D.refine * k); p.tier = t0 + Math.max(0, S.tier - t0) * k;
  },
};
/** What a passenger may not settle for the one whose life it is. They can look at all of it, and do any of it. */
export const THEIRS = new Set(['attr', 'learn', 'choose', 'vow', 'unvow', 'look', 'outfit', 'sell', 'buy', 'craft', 'trade', 'org', 'exam', 'drop', 'gift']);
