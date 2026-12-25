// What every output frame looks like: camera position and effect strengths, as plain numbers.
// The same formulas as backend/offcut/media/look.py; fixtures/polish-cases.json tests both.

import type { Layer, Params } from "../edit/plan.ts";

const EASES: Record<string, [number, number, number, number]> = {
  smooth: [0.4, 0, 0.2, 1],
  snappy: [0.1, 0.9, 0.2, 1],
  linear: [0, 0, 1, 1],
};
const MOVE_IN: Record<string, number> = { punch: 0.13, snap: 0.067, hold: 0.35, follow: 0.4, whip: 0.2 };
const MOVE_OUT: Record<string, number> = { punch: 0.25, snap: 0, hold: 0.5, follow: 0.4, whip: 0.3 };
export const LINES = 64;

export type Drawing = {
  kind: string;
  x: number;
  y: number;
  size: number;
  opacity: number;
  params: Params;
};
export type Look = {
  zoom: number;
  x: number;
  y: number;
  turn: number;
  smear: number;
  split: number;
  blur: number;
  glow: number;
  colour: number;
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
  zoom: 1, x: 0.5, y: 0.5, turn: 0, smear: 0, split: 0, blur: 0, glow: 0, colour: 1, vignette: 0,
  grain: 0, lines: 0, seed: 0, flash: 0, dim: 0, reveal: null, drawings: [],
}; // prettier-ignore

/** Whether the picture itself changes, not only what is drawn on top. */
export function isPlain(k: Look): boolean {
  return (
    k.zoom === 1 && k.x === 0.5 && k.y === 0.5 && !k.turn && !k.smear && !k.split && !k.blur &&
    !k.glow && k.colour === 1 && !k.vignette && !k.grain && !k.lines && !k.flash && !k.dim &&
    !k.reveal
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

function follow(path: number[][], k: number, x: number, y: number): [number, number] {
  if (!path.length) return [x, y];
  if (k <= path[0]![0]!) return [path[0]![1]!, path[0]![2]!];
  for (let i = 0; i + 1 < path.length; i++) {
    const [a, b] = [path[i]!, path[i + 1]!];
    if (k < b[0]!) {
      const t = (k - a[0]!) / (b[0]! - a[0]!);
      return [a[1]! + (b[1]! - a[1]!) * t, a[2]! + (b[2]! - a[2]!) * t];
    }
  }
  const last = path[path.length - 1]!;
  return [last[1]!, last[2]!];
}

const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), hi);

function camera(layer: Layer, k: number, fps: number) {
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
  let [x, y] = follow(p.path, k, p.x, p.y);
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
  for (const layer of layers) {
    if (frame < layer.start || frame >= layer.end || layer.type === "caption") continue;
    const p = layer.params;
    const k = frame - layer.start;
    const length = layer.end - layer.start;
    if (layer.type === "zoom") {
      const { smear, ...rest } = camera(layer, k, fps);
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
      const [x, y] = follow(p.path, k, p.x, p.y);
      const size = p.size * ease("spring", (k + 1) / Math.max(1, Math.floor(0.3 * fps + 0.5)));
      look.drawings.push({ kind, x, y, size, opacity: Math.min(1, (length - k) / fade), params: p });
    } else if (kind === "overlay" || kind === "pip") {
      const opacity = kind === "overlay" ? p.opacity * steady : steady;
      look.drawings.push({ kind, x: p.x, y: p.y, size: p.size, opacity, params: p });
    }
  }
  if (cover) {
    look.zoom *= 1 + cover;
    look.x += shakeX;
    look.y += shakeY;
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
