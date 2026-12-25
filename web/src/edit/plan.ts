// Turns an edit into what the finished video consists of: the same rules as backend/offcut/compiler.py,
// checked against it with fixtures/polish-cases.json. The server decides what is valid; this only has
// to agree with it for edits the server accepts.

import {
  framesOf,
  frameToSample,
  isOn,
  outputIn,
  removedSpans,
  ticksPerFrame,
  type CaptionStyle,
  type EditOp,
  type Edl,
  type Levels,
  type Segment,
  type Span,
} from "./model.ts";

const SHARP_LINES = 675;
const SOFT_ZOOM = 1.6;

export type Params = Record<string, any>;
export type Layer = { opId: string; type: string; start: number; end: number; params: Params };
export type SoundCue = {
  opId: string;
  asset: string;
  at: number;
  gainDb: number;
  pitchPercent: number;
};
export type MusicCue = {
  opId: string;
  asset: string;
  start: number;
  end: number;
  gainDb: number;
  duckDb: number;
  pieces: Span[];
  drops: number[];
};
export type Plan = {
  tpf: number;
  fps: number;
  segments: Segment[];
  length: number;
  layers: Layer[];
  sounds: SoundCue[];
  music: MusicCue[];
  gains: [from: number, to: number, db: number][];
  shifts: number[];
  style: CaptionStyle;
};

export const STYLE: CaptionStyle = {
  preset: "clean",
  size: 1,
  colour: "#ffffff",
  accent: "#ffd43b",
  uppercase: false,
  hideRude: false,
  burnIn: true,
};
export const LEVELS: Levels = { zoom: 1, effects: 1, captions: 1, sounds: 1, music: 1 };

const DEFAULTS: Record<string, Params> = {
  cut: { soundShift: 0 },
  zoom: { x: 0.5, y: 0.5, ease: "smooth", target: "centre", path: [] },
  sfx: { gainDb: 0, pitchPercent: 0 },
  music: { gainDb: -8, duckDb: 12, firstBar: 0, drops: [] },
  caption: { place: "bottom", speaker: 0 },
};
const EFFECT_DEFAULTS: Record<string, Params> = {
  freeze: {},
  reveal: { shape: "circle", colour: "#000000", closing: false },
  arrow: { size: 0.12, angle: 45, colour: "#ffd43b", path: [] },
  circle: { size: 0.12, angle: 45, colour: "#ffd43b", path: [] },
  overlay: { x: 0.5, y: 0.5, size: 0.3, opacity: 1 },
  pip: { region: 0.3, size: 0.28, corner: "bottomRight" },
};

/** An op's settings with everything that was left out. */
export function settings(op: EditOp): Params {
  const given = op.params as Params;
  if (op.type === "effect") {
    const { kind } = given;
    return { ...(EFFECT_DEFAULTS[kind] ?? { strength: 0.5 }), ...given };
  }
  const full: Params = { ...DEFAULTS[op.type], ...given };
  if (op.type === "caption")
    full.words = full.words.map((w: Params) => ({ strong: false, rude: false, ...w }));
  return full;
}

export function outputFrame(segments: Segment[], frame: number): number {
  let lo = 0;
  let hi = segments.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    const s = segments[mid]!;
    if (frame < s.srcEnd || (s.hold && frame <= s.srcStart)) hi = mid;
    else lo = mid + 1;
  }
  const s = segments[lo];
  if (!s) {
    const last = segments[segments.length - 1];
    return last ? last.outStart + framesOf(last) : 0;
  }
  return frame < s.srcStart || (s.hold && frame === s.srcStart) ? s.outStart : outputIn(s, frame);
}

export function isKept(segments: Segment[], frame: number): boolean {
  let lo = 0;
  let hi = segments.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (frame < segments[mid]!.srcEnd) hi = mid;
    else lo = mid + 1;
  }
  return lo < segments.length && segments[lo]!.srcStart <= frame;
}

function buildSegments(edl: Edl, ops: EditOp[], tpf: number, fps: number): Segment[] {
  const total = edl.sources[0]!.durationFrames;
  const kept: Span[] = [];
  let cursor = 0;
  for (const [a, b] of removedSpans(ops, tpf)) {
    if (a > cursor) kept.push([cursor, a]);
    cursor = b;
  }
  if (cursor < total) kept.push([cursor, total]);
  const speeds = ops
    .filter((o) => o.type === "speed")
    .map((o) => {
      const p = settings(o);
      return [o.startTick / tpf, o.endTick / tpf, p.startPercent, p.endPercent] as number[];
    });
  const holds = new Map<number, number>();
  for (const o of ops)
    if (o.type === "effect" && o.params.kind === "freeze")
      holds.set(o.startTick / tpf, Math.max(1, Math.floor((o.params.seconds as number) * fps + 0.5)));

  const out: Segment[] = [];
  let at = 0;
  const add = (srcStart: number, srcEnd: number, speedIn = 100, speedOut = 100, hold = 0) => {
    const s = { srcStart, srcEnd, outStart: at, speedIn, speedOut, hold };
    out.push(s);
    at += framesOf(s);
  };
  for (const [start, end] of kept) {
    const edges = new Set([start, end]);
    for (const e of [...holds.keys(), ...speeds.flatMap((s) => s.slice(0, 2))])
      if (start < e && e < end) edges.add(e);
    const sorted = [...edges].sort((a, b) => a - b);
    for (let i = 0; i + 1 < sorted.length; i++) {
      const [a, b] = [sorted[i]!, sorted[i + 1]!];
      if (holds.has(a)) add(a, a, 100, 100, holds.get(a));
      let first = 100;
      let last = 100;
      for (const [x, y, p, q] of speeds as [number, number, number, number][])
        if (x <= a && b <= y) {
          first = p + Math.floor(((q - p) * (a - x)) / (y - x));
          last = p + Math.floor(((q - p) * (b - x)) / (y - x));
        }
      add(a, b, first, last);
    }
  }
  return out;
}

/** `original` leaves every change out. */
export function compile(edl: Edl, original = false): Plan {
  const source = edl.sources[0]!;
  const tpf = ticksPerFrame(edl);
  const fps = source.frameRate.num / source.frameRate.den;
  const ops = original
    ? []
    : edl.ops
        .filter(isOn)
        .sort((a, b) => a.startTick - b.startTick || a.endTick - b.endTick || (a.id < b.id ? -1 : 1));
  const segments = buildSegments(edl, ops, tpf, fps);
  const levels = { ...LEVELS, ...edl.levels };
  const style = { ...STYLE, ...edl.captionStyle };
  const sample = (frame: number) => frameToSample(frame, tpf);
  const placed = (type: string) =>
    ops
      .filter((o) => o.type === type)
      .map((op) => ({
        op,
        a: outputFrame(segments, op.startTick / tpf),
        b: outputFrame(segments, op.endTick / tpf),
      }))
      .filter((p) => p.b > p.a);

  const layers: Layer[] = [];
  for (const [type, level] of [
    ["zoom", levels.zoom],
    ["effect", levels.effects],
    ["transition", levels.effects],
    ["caption", style.burnIn ? levels.captions : 0],
  ] as const) {
    if (!level) continue;
    for (const { op, a, b } of placed(type)) {
      const params = settings(op);
      if (params.kind === "freeze") continue;
      const first = op.startTick / tpf;
      if (type === "zoom")
        params.scale = Math.min(1 + (params.scale - 1) * level, maxZoom(source.height));
      else if ("strength" in params) params.strength = Math.min(1, params.strength * level);
      if (params.path?.length)
        params.path = params.path.map(([f, x, y]: number[]) => [
          outputFrame(segments, first + f!) - a,
          x,
          y,
        ]);
      if (type === "transition") {
        const middle = (a + b) / 2;
        const joins = segments.length > 1 ? segments.slice(1).map((s) => s.outStart) : [a];
        params.join = least(joins, (j) => Math.abs(j - middle))! - a;
      }
      if (type === "caption") {
        const frame = (ms: number) => first + Math.floor((ms * 705_600 + Math.floor(tpf / 2)) / tpf);
        params.words = params.words
          .filter((w: Params) =>
            isKept(segments, frame(Math.floor((w.startMs + w.endMs) / 2))),
          )
          .map((w: Params) => ({ ...w, start: outputFrame(segments, frame(w.startMs)) - a }));
        if (!params.words.length) continue;
      }
      layers.push({ opId: op.id, type, start: a, end: b, params });
    }
  }

  const sounds = !levels.sounds
    ? []
    : placed("sfx")
        .filter(({ op }) => isKept(segments, op.startTick / tpf))
        .map(({ op, a }) => {
          const p = settings(op);
          return {
            opId: op.id,
            asset: p.assetId,
            at: sample(a),
            gainDb: p.gainDb + decibels(levels.sounds),
            pitchPercent: p.pitchPercent,
          };
        });
  const music: MusicCue[] = [];
  for (const { op, a, b } of levels.music ? placed("music") : []) {
    const p = settings(op);
    const track = edl.assets?.find((x) => x.id === p.assetId);
    if (!track) continue; // chosen a moment ago; the server fills it in
    const [start, end] = [sample(a), sample(b)];
    music.push({
      opId: op.id,
      asset: p.assetId,
      start,
      end,
      gainDb: p.gainDb + decibels(levels.music),
      duckDb: p.duckDb,
      pieces: arrange(track.bars ?? [], track.samples, end - start, p.firstBar),
      drops: p.drops
        .filter((d: number) => op.startTick < d && d < op.endTick)
        .map((d: number) => sample(outputFrame(segments, Math.floor(d / tpf)))),
    });
  }
  const last = segments[segments.length - 1];
  return {
    tpf,
    fps,
    segments,
    length: last ? last.outStart + framesOf(last) : 0,
    layers,
    sounds,
    music,
    gains: placed("audioMix").map(({ op, a, b }) => [
      sample(a),
      sample(b),
      op.params.gainDb as number,
    ]),
    shifts: soundShifts(ops, segments, tpf),
    style,
  };
}

export const maxZoom = (height: number) =>
  Math.max(SOFT_ZOOM, Math.min(3, height / SHARP_LINES));
const decibels = (level: number) => 20 * Math.log10(level);

/** The first of the items with the lowest score. */
function least<T>(items: T[], score: (item: T) => number): T | undefined {
  let best: T | undefined;
  let low = Infinity;
  for (const item of items) {
    const s = score(item);
    if (s < low) [best, low] = [item, s];
  }
  return best;
}

/** See arrange() in compiler.py. */
export function arrange(bars: number[], samples: number, length: number, firstBar = 0): Span[] {
  const marks = bars.filter((b) => b < samples);
  let begin = marks.length && firstBar ? marks[Math.min(firstBar, marks.length - 1)]! : 0;
  if (length <= 0 || samples <= begin) return [];
  const pieces: Span[] = [];
  if (marks.length < 12) {
    for (let left = length; left > 0; begin = 0) {
      const size = Math.min(left, samples - begin);
      pieces.push([begin, begin + size]);
      left -= size;
    }
    return pieces;
  }
  const bar = (marks[marks.length - 1]! - marks[0]!) / (marks.length - 1);
  const ending = marks[marks.length - Math.min(9, Math.floor(marks.length / 3))]!;
  const tail = samples - ending;
  if (length <= tail + bar) return [[samples - length, samples]];
  let left = length - tail;
  let start = begin;
  const loop = marks.find((m) => m >= begin + 4 * bar) ?? marks[0]!;
  for (;;) {
    const room = ending - start;
    if (left <= room) {
      const from = start;
      const stop =
        least(
          marks.filter((m) => m > from && m <= ending),
          (m) => Math.abs(m - from - left),
        ) ?? start + left;
      const rest = left - (stop - start);
      pieces.push([start, stop], [ending - rest, samples]);
      return pieces;
    }
    pieces.push([start, ending]);
    left -= room;
    start = loop;
  }
}

function soundShifts(ops: EditOp[], segments: Segment[], tpf: number): number[] {
  const wanted = new Map(
    ops.filter((o) => o.type === "cut").map((o) => [o.endTick / tpf, settings(o).soundShift]),
  );
  const plain = (s: Segment) => !s.hold && s.speedIn === 100 && s.speedOut === 100;
  return segments.slice(1).map((b, i) => {
    const a = segments[i]!;
    const shift: number =
      a.srcEnd < b.srcStart && plain(a) && plain(b) ? (wanted.get(b.srcStart) ?? 0) : 0;
    const room = Math.floor(Math.min(framesOf(a), framesOf(b)) / 2);
    return Math.max(-room, Math.min(room, shift));
  });
}

