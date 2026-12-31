// Runs on its own thread: draws character frames, buildings and props for studio.js and hands the finished pixels back.
import pack from '../pack.js';
import { registerHeads } from './heads.js';
import { frameOf } from './character.js';
import { propOf } from './props.js';
registerHeads(pack.heads);
self.onmessage = ({ data: { k, o, a, anim, frame, dir, opt } }) => {
  let f = null; try { f = o ? propOf(o) : frameOf(a, anim, frame, dir, opt); } catch { /* the game draws this one itself */ }
  if (f) self.postMessage({ k, f }, [f.d.buffer]); else self.postMessage({ k });
};
self.postMessage({ on: 1 });
