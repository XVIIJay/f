// What every output frame looks like: camera position and effect strengths, as plain numbers.
// The same formulas as backend/offcut/media/look.py; fixtures/polish-cases.json tests both.

import { along, type Layer, type Params } from "../edit/plan.ts";

const EASES: Record<string, [number, number, number, number]> = {
  smooth: [0.4, 0, 0.2, 1],
  snappy: [0.1, 0.9, 0.2, 1],
  linear: [0, 0, 1, 1],
};
// Seconds, at most half of the move: a drift is always on its way.
const MOVE_IN: Record<string, number> = { punch: 0.13, snap: 0.067, hold: 0.35, follow: 0.4, whip: 0.2, drift: 60 };
const MOVE_OUT: Record<string, number> = { punch: 0.25, snap: 0, hold: 0.5, follow: 0.4, whip: 0.3, drift: 60 };
const FAST = 0.003; // movement at the edge in one frame, share of the picture, that is blurred
const MOST_STEPS = 24;
/** Of the picture behind big words, by design. */
const TINTS: Record<string, string> = {
  sticker: "#0b1712", frost: "#0c3f4b", candy: "#2c1030", gold: "#211605", alert: "#2b0605",
  neon: "#070d26",
}; // prettier-ignore
export const LINES = 64;

export type Drawing = {
  kind: string;
  x: number;
  y: number;
  size: number;
  opacity: number;
  params: Params;
  /** How far a pointer stands back from its target, share of the height. */
  away: number;
  /** Frames since it appeared, and how many it is there. */
  at: [number, number];
};
type Rect = [left: number, top: number, width: number, height: number];
/** Part of the recording at a place in the finished picture. */
export type Pane = { to: Rect; of: Rect; soft: boolean; edge: boolean };
export type Look = {
  panes: Pane[];
  zoom: number;
  x: number;
  y: number;
  turn: number;
  smear: number;
  /** Zoom, x and y a frame ago, if the camera moves fast. */
  was: [zoom: number, x: number, y: number] | null;
  /** Pictures that make up the blur of a fast move. */
  steps: number;
  split: number;
  blur: number;
  glow: number;
  colour: number;
  tint: [colour: string, amount: number] | null;
  /** A light on one place: x, y, height, and how dark it is around it. */
  spot: [x: number, y: number, size: number, dark: number] | null;
  vignette: number;
  grain: number;
  lines: number;
  seed: number;
  flash: number;
  dim: number;
  reveal: [shape: string, shown: number, colour: string] | null;
  drawings: Drawing[];
};

export const PLAIN: Look = {
  panes: [],
  zoom: 1, x: 0.5, y: 0.5, turn: 0, smear: 0, was: null, steps: 0, split: 0,
  blur: 0, glow: 0, colour: 1, tint: null, spot: null, vignette: 0,
  grain: 0, lines: 0, seed: 0, flash: 0, dim: 0, reveal: null, drawings: [],
}; // prettier-ignore

/** Whether the picture itself changes, not only what is drawn on top. */
export function isPlain(k: Look): boolean {
  return (
    k.zoom === 1 && k.x === 0.5 && k.y === 0.5 && !k.turn && !k.smear && !k.split && !k.blur &&
    !k.glow && k.colour === 1 && !k.vignette && !k.grain && !k.lines && !k.flash && !k.dim &&
    !k.reveal && !k.panes.length && !k.was && !k.tint && !k.spot
  ); // prettier-ignore
}

export function ease(name: string, t: number): number {
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  if (name === "spring") return 1 - Math.exp(-6 * t) * Math.cos(9 * t) * (1 - t);
  const [x1, y1, x2, y2] = EASES[name]!;
  let lo = 0;
  let hi = 1;
  for (let i = 0; i < 30; i++) {
    const mid = (lo + hi) / 2;
    if (3 * (1 - mid) ** 2 * mid * x1 + 3 * (1 - mid) * mid ** 2 * x2 + mid ** 3 < t) lo = mid;
    else hi = mid;
  }
  const s = (lo + hi) / 2;
  return 3 * (1 - s) ** 2 * s * y1 + 3 * (1 - s) * s ** 2 * y2 + s ** 3;
}

const moveFrames = (seconds: number, fps: number, length: number) =>
  Math.min(Math.floor(seconds * fps + 0.5), Math.floor(length / 2));

const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), hi);

/** The largest window of a shape inside an area, as close to a point as it goes. */
function fitWindow([left, top, width, height]: Rect, x: number, y: number, shape: number): Rect {
  const w = Math.min(width, height * shape);
  const h = Math.min(height, width / shape);
  return [clamp(x - w / 2, left, left + width - w), clamp(y - h / 2, top, top + height - h), w, h];
}

/** Where text may begin and end. Phone apps cover the ends of tall videos with their buttons. */
export const edges = (tall: number): [number, number] => (tall > 1.5 ? [0.13, 0.78] : [0.08, 0.91]);

/** What is shown where. The pane that follows the subject comes first, a backdrop last. */
export function panesAt(p: Params, k: number): Pane[] {
  const { shape, source, layout } = p as { shape: number; source: number; layout: string };
  const [x, y] = along(p.path, k, p.x, p.y);
  const all: Rect = [0, 0, 1, 1];
  const pane = (to: Rect, area: Rect, cx: number, cy: number, soft = false, edge = false): Pane => ({
    to,
    of: fitWindow(area, cx, cy, (to[2] * shape) / (to[3] * source)),
    soft,
    edge,
  });
  if (layout === "fill") {
    const [w, h] = [Math.min(1, source / shape), Math.min(1, shape / source)];
    const whole = { to: [(1 - w) / 2, (1 - h) / 2, w, h] as Rect, of: all, soft: false, edge: false };
    return [whole, pane(all, all, 0.5, 0.5, true)];
  }
  if (layout === "crop") return [pane(all, all, x, y)];
  const box = p.box as Rect;
  const [bx, by] = [box[0] + box[2] / 2, box[1] + box[3] / 2];
  if (layout === "pip") {
    const w = 0.4;
    const h = (w * shape) / ((box[2] * source) / box[3]);
    const gap = 0.04 * Math.min(1, 1 / shape);
    const [top, bottom] = edges(1 / shape);
    const left = p.corner.endsWith("Left") ? gap : 1 - gap - w;
    const above = p.corner.startsWith("top") ? Math.max(gap * shape, top - 0.02) : bottom - h;
    return [pane(all, all, x, y), pane([left, above, w, h], box, bx, by, false, true)];
  }
  if (layout === "split") {
    // Both are shown equally large.
    const [, , w, h] = box;
    const area: Rect = [clamp(x - w / 2, 0, 1 - w), clamp(y - 0.4 * h, 0, 1 - h), w, h];
    return [pane([0, 0.5, 1, 0.5], area, x, area[1] + h / 2), pane([0, 0, 1, 0.5], box, bx, by)];
  }
  const { share } = p;
  return [pane([0, share, 1, 1 - share], all, x, y), pane([0, 0, 1, share], box, bx, by)];
}

type Show = (x: number, y: number) => [number, number];

function camera(layer: Layer, k: number, fps: number, show: Show) {
  const p = layer.params;
  const length = layer.end - layer.start;
  const { move, scale } = p as { move: string; scale: number };
  let smear = 0;
  let amount = 1;
  if (move === "push" || move === "pull") {
    amount = ease(p.ease, k / Math.max(1, length - 1));
    if (move === "pull") amount = 1 - amount;
  } else {
    const enter = Math.max(1, moveFrames(MOVE_IN[move]!, fps, length));
    const leave = moveFrames(MOVE_OUT[move]!, fps, length);
    if (k < enter) {
      amount = ease(p.ease, k / enter);
      if (move === "whip") smear = 0.5 * (k / enter) * (1 - k / enter);
    } else if (k >= length - leave) amount = 1 - ease("smooth", (k - (length - leave) + 1) / leave);
  }
  const zoom = 1 + (scale - 1) * amount;
  const half = 0.5 / scale;
  let [x, y] = show(...along(p.path, k, p.x, p.y));
  [x, y] = [clamp(x, half, 1 - half), clamp(y, half, 1 - half)];
  const share = scale > 1 ? Math.min(1, (1 - 1 / zoom) / (1 - 1 / scale)) : 0;
  return { zoom, x: 0.5 + (x - 0.5) * share, y: 0.5 + (y - 0.5) * share, smear };
}

/** Everything except captions, for one output frame. */
export function lookAt(layers: Layer[], frame: number, fps: number): Look {
  const look: Look = { ...PLAIN, drawings: [] };
  let shakeX = 0;
  let shakeY = 0;
  let cover = 0;
  const framed = layers.find((l) => l.type === "reframe" && l.start <= frame && frame < l.end);
  if (framed) look.panes = panesAt(framed.params, frame - framed.start);
  const main = look.panes[0];
  /** Where a point of the recording is in the finished picture. */
  const show: Show = (x, y) => {
    if (!main) return [x, y];
    const { to, of } = main;
    return [to[0] + ((x - of[0]) / of[2]) * to[2], to[1] + ((y - of[1]) / of[3]) * to[3]];
  };
  for (const layer of layers) {
    if (frame < layer.start || frame >= layer.end) continue;
    if (layer.type === "caption" || layer.type === "reframe") continue;
    const p = layer.params;
    const k = frame - layer.start;
    const length = layer.end - layer.start;
    if (layer.type === "zoom") {
      const { smear, ...rest } = camera(layer, k, fps, show);
      const before = k ? camera(layer, k - 1, fps, show) : null;
      look.was = before && [before.zoom, before.x, before.y];
      Object.assign(look, rest);
      look.smear = Math.max(look.smear, smear);
      continue;
    }
    const kind = p.kind as string;
    const s: number = p.strength ?? 1;
    const fade = Math.max(1, moveFrames(0.15, fps, length));
    const steady = Math.min(1, (k + 1) / fade, (length - k) / fade);
    const dying = 1 - k / length;
    if (layer.type === "transition") {
      const side = Math.max(p.join, length - p.join, 1);
      const near = Math.max(0, 1 - Math.abs(k + 0.5 - p.join) / side);
      if (kind === "whip") look.smear = Math.max(look.smear, near * 0.25);
      else if (kind === "dipBlack") look.dim = Math.max(look.dim, near);
      else look.flash = Math.max(look.flash, near);
    } else if (kind === "flash") look.flash = Math.max(look.flash, s * dying ** 2);
    else if (kind === "shake") {
      const t = k / fps;
      const reach = 0.02 * s * dying;
      shakeX += reach * Math.sin(46 * t);
      shakeY += reach * Math.cos(57 * t + 1.3);
      look.turn += 0.8 * s * dying * Math.sin(38 * t + 0.7);
      cover = Math.max(cover, 3.2 * reach);
    } else if (kind === "rgbSplit") look.split = Math.max(look.split, 0.012 * s * dying);
    else if (kind === "speedLines") {
      look.lines = Math.max(look.lines, s * steady);
      look.seed = k >> 1;
    } else if (kind === "colourPop") look.colour += 0.6 * s * steady;
    else if (kind === "glow" || kind === "blur" || kind === "vignette" || kind === "grain")
      look[kind] = Math.max(look[kind], s * steady);
    else if (kind === "reveal") {
      const shown = ease("smooth", (k + 1) / length);
      look.reveal = [p.shape, p.closing ? 1 - shown : shown, p.colour];
    } else if (kind === "arrow" || kind === "circle") {
      const [x, y] = show(...along(p.path, k, p.x, p.y));
      if (main) {
        const [left, top, w, h] = main.to;
        if (x < left || x > left + w || y < top || y > top + h) continue;
      }
      const larger = main ? main.to[3] / main.of[3] : 1;
      const size = larger * p.size * ease("spring", (k + 1) / Math.max(1, Math.floor(0.3 * fps + 0.5)));
      const opacity = Math.min(1, (length - k) / fade);
      // An arrow taps on what it points at.
      const away = kind === "arrow" ? 0.09 * size * (1 - Math.cos((9.5 * k) / fps)) : 0;
      look.drawings.push({ kind, x, y, size, opacity, params: p, away, at: [0, 0] });
    } else if (kind === "overlay" || kind === "pip") {
      const opacity = kind === "overlay" ? p.opacity * steady : steady;
      const { x, y, size } = p;
      look.drawings.push({ kind, x, y, size, opacity, params: p, away: 0, at: [0, 0] });
    } else if (kind === "title") {
      const middle = { x: 0.5, y: 0.5, size: 1, away: 0 };
      look.drawings.push({ kind, ...middle, opacity: steady, params: p, at: [0, 0] });
    } else if (kind === "bigText") {
      const soft = Math.max(1, moveFrames(0.2, fps, length));
      const behind = p.backdrop * Math.min(1, (k + 1) / soft, (length - k) / soft);
      look.blur = Math.max(look.blur, behind);
      look.tint = [TINTS[p.design]!, 0.6 * behind];
      const middle = { x: 0.5, y: 0.5, size: 1, away: 0 };
      look.drawings.push({ kind, ...middle, opacity: 1, params: p, at: [k, length] });
    } else if (kind === "spotlight") {
      const [x, y] = show(...along(p.path, k, p.x, p.y));
      const larger = main ? main.to[3] / main.of[3] : 1;
      const soft = Math.max(1, moveFrames(0.25, fps, length));
      const t = Math.min(1, (k + 1) / soft, (length - k) / soft);
      // The light narrows onto the subject.
      look.spot = [x, y, p.size * larger * (1.6 - 0.6 * ease("smooth", t)), s * t];
    }
  }
  if (cover) {
    look.zoom *= 1 + cover;
    look.x += shakeX;
    look.y += shakeY;
    if (look.was) {
      const [zoom, x, y] = look.was;
      look.was = [zoom * (1 + cover), x + shakeX, y + shakeY];
    }
  }
  if (look.was) {
    const [zoom, x, y] = look.was;
    const speed =
      Math.abs(look.zoom / zoom - 1) / 2 + Math.hypot(look.x - x, look.y - y) * look.zoom;
    if (speed >= FAST) look.steps = Math.min(MOST_STEPS, Math.ceil(speed / 0.008) + 3);
    else look.was = null;
  }
  // What sits on the subject stays on it when the camera moves.
  const placed: Show = (x, y) => [0.5 + (x - look.x) * look.zoom, 0.5 + (y - look.y) * look.zoom];
  look.drawings = look.drawings.map((d) => {
    if (d.kind !== "arrow" && d.kind !== "circle") return d;
    const [x, y] = placed(d.x, d.y);
    return { ...d, x, y, size: d.size * look.zoom };
  });
  if (look.spot) {
    const [x, y, size, dark] = look.spot;
    look.spot = [...placed(x, y), size * look.zoom, dark];
  }
  return look;
}

/** Which of the speed lines are drawn, the same on both sides. */
export function linePattern(seed: number): number[] {
  let state = (seed * 7919 + 17) % 2147483647;
  return Array.from({ length: LINES }, () => {
    state = (state * 48271) % 2147483647;
    return state / 2147483647 > 0.55 ? 1 : 0;
  });
}
