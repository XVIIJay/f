// What may be said out loud. Names are checked with the same list.
// Kept encoded so that nobody has to read it by accident.
const LIST = JSON.parse(Buffer.from('WyJuaWdnZXIiLCAibmlnZ2EiLCAiZmFnZ290IiwgImZhZyIsICJraWtlIiwgInNwaWMiLCAiY2hpbmsiLCAidHJhbm55IiwgInJldGFyZCIsICJjdW50IiwgInJhcGlzdCIsICJyYXBlIiwgIndob3JlIiwgInNsdXQiLCAiY29vbiIsICJnb29rIiwgIndldGJhY2siLCAicGFraSIsICJkeWtlIiwgIm5hemkiLCAiaGl0bGVyIiwgInBvcm4iLCAicGVkbyIsICJjdW1zaG90IiwgImJsb3dqb2IiLCAiZGljayIsICJjb2NrIiwgInB1c3N5IiwgImZ1Y2siLCAic2hpdCIsICJiaXRjaCIsICJhc3Nob2xlIl0=', 'base64').toString());
const flat = s => s.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[@4]/g, 'a').replace(/3/g, 'e').replace(/[1!|]/g, 'i').replace(/0/g, 'o').replace(/[$5]/g, 's').replace(/7/g, 't');
const RX = new RegExp('(?<![a-z])(?:' + LIST.map(w => [...w].map(c => c + '+').join('[\\s._*-]{0,2}')).join('|') + ')(?:s|z|ed|ing|er|ers)?(?![a-z])', 'g');
export const rude = s => { RX.lastIndex = 0; return RX.test(flat(s)); };
/** Masks what should not be there, and takes the teeth out of links. */
export function clean(s) { s = s.replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, '').replace(/(?:https?:\/\/|www\.)\S+|\b[\w-]+\.(?:com|net|org|gg|io|ru|xyz|link|shop|top|tk)\b\S*/gi, '[link]').replace(/(.)\1{7,}/g, '$1$1$1$1').trim(); const f = flat(s); if (f.length !== s.length) return rude(s) ? '***' : s; let out = s; RX.lastIndex = 0; for (const m of f.matchAll(RX)) out = out.slice(0, m.index) + '*'.repeat(m[0].length) + out.slice(m.index + m[0].length); return out; }
/** One person's recent behaviour: false when they should slow down. */
export function pace(p, s, now = Date.now()) { const L = p.said = (p.said || []).filter(q => now - q[0] < 12000); if (p.hushT > now) return false; if (L.length >= 6 || L.filter(q => q[1] === s).length >= 2) { p.hushT = now + 15000; return false; } L.push([now, s]); return true; }
