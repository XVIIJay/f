// The editing model: pure functions over EDL ops. Positions are source frames.
// Every gesture (trim, slip, delete, restore) is built from cutRange and restoreRange.

export const TICKS = 705_600_000;
export const AUDIO_RATE = 48_000;
const TICKS_PER_SAMPLE = TICKS / AUDIO_RATE;

export type EditOp = {
  id: string;
  type: string;
  startTick: number;
  endTick: number;
  track: string;
  params: Record<string, unknown>;
  reason: string;
  confidence: number;
  createdBy: "ai" | "user";
  locked: boolean;
  enabled?: boolean;
};
export type Marker = { id: string; tick: number; label: string };
export type Asset = {
  id: string;
  kind: "sound" | "music" | "picture";
  name: string;
  samples: number;
  transient: number;
  levelDb: number;
  bars: number[];
  width: number;
  height: number;
};
export type CaptionStyle = {
  preset: "clean" | "pop" | "karaoke" | "boxed" | "comic" | "minimal"
    | "word" | "impact" | "neon";
  size: number;
  colour: string;
  accent: string;
  uppercase: boolean;
  hideRude: boolean;
  burnIn: boolean;
};
export type Levels = Record<"zoom" | "effects" | "captions" | "sounds" | "music", number>;
export type Edl = {
  version: number;
  sources: {
    id: string;
    frameRate: { num: number; den: number };
    durationFrames: number;
    width: number;
    height: number;
    outputAudioTracks: number[];
  }[];
  ops: EditOp[];
  markers?: Marker[];
  splits?: number[];
  mutedAudioTracks?: number[];
  assets?: Asset[];
  captionStyle?: CaptionStyle;
  levels?: Levels;
  aspect?: Aspect;
  opening?: { startTick: number; endTick: number } | null;
};
export type Aspect = "source" | "16:9" | "9:16" | "1:1" | "4:5";
export type Span = [start: number, end: number];
/** Kept footage. Speeds are percents; with `hold`, srcStart is shown for that many frames. */
export type Segment = {
  srcStart: number;
  srcEnd: number;
  outStart: number;
  speedIn: number;
  speedOut: number;
  hold: number;
  /** Moved to the front of the finished video. */
  opening: boolean;
};
export type OpChange =
  | { action: "put"; id: string; op: EditOp }
  | { action: "delete"; id: string };

/** Exact for every supported frame rate, and far below the integer limit of a double. */
export function ticksPerFrame(edl: Edl): number {
  const { num, den } = edl.sources[0]!.frameRate;
  return (TICKS * den) / num;
}

export function framesPerSecond(edl: Edl): number {
  const { num, den } = edl.sources[0]!.frameRate;
  return num / den;
}

/** Same rounding as the renderer. */
export function frameToSample(frame: number, tpf: number): number {
  return Math.floor((frame * tpf + TICKS_PER_SAMPLE / 2) / TICKS_PER_SAMPLE);
}

export const isOn = (op: EditOp) => op.enabled !== false;
const isCut = (op: EditOp) => op.type === "cut" && op.enabled !== false;
const spanOf = (op: EditOp, tpf: number): Span => [op.startTick / tpf, op.endTick / tpf];

export function removedSpans(ops: EditOp[], tpf: number): Span[] {
  const out: Span[] = [];
  for (const [a, b] of ops.filter(isCut).map((o) => spanOf(o, tpf)).sort((x, y) => x[0] - y[0])) {
    const last = out[out.length - 1];
    if (last && a <= last[1]) last[1] = Math.max(last[1], b);
    else out.push([a, b]);
  }
  return out;
}

export function isRemoved(removed: Span[], frame: number): boolean {
  let lo = 0;
  let hi = removed.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (removed[mid]![1] <= frame) lo = mid + 1;
    else hi = mid;
  }
  return lo < removed.length && removed[lo]![0] <= frame;
}

function freshId(ops: EditOp[], prefix: string, frame: number): string {
  const used = new Set(ops.map((o) => o.id));
  let id = `${prefix}-${frame}`;
  while (used.has(id)) id += "a";
  return id;
}

function userOp(ops: EditOp[], a: number, b: number, tpf: number, enabled: boolean): EditOp {
  return {
    id: freshId(ops, enabled ? "user" : "keep", a),
    type: "cut",
    startTick: a * tpf,
    endTick: b * tpf,
    track: "v1",
    params: { category: "manual" },
    reason: enabled ? "You removed this" : "You kept this",
    confidence: 1,
    createdBy: "user",
    locked: true,
    enabled,
  };
}

/** Remove [a, b). Existing cuts stay as they are; only the footage between them is added. */
export function cutRange(ops: EditOp[], a: number, b: number, tpf: number): EditOp[] {
  if (b <= a) return ops;
  const free: Span[] = [];
  let cursor = a;
  for (const [s, e] of removedSpans(ops, tpf)) {
    if (e <= a || s >= b) continue;
    if (s > cursor) free.push([cursor, s]);
    cursor = Math.max(cursor, e);
  }
  if (cursor < b) free.push([cursor, b]);

  // A cut replaces the user's own earlier wish to keep the same footage.
  let next = ops.filter(
    (o) => !(o.createdBy === "user" && !isCut(o) && o.startTick >= a * tpf && o.endTick <= b * tpf),
  );
  for (const [s, e] of free) {
    const [st, et] = [s * tpf, e * tpf];
    const same = next.find((o) => !isCut(o) && o.startTick === st && o.endTick === et);
    const left = next.find((o) => isCut(o) && o.endTick === st);
    const right = next.find((o) => isCut(o) && o.startTick === et);
    if (same) next = next.map((o) => (o === same ? { ...o, enabled: true } : o));
    else if (left) next = next.map((o) => (o === left ? { ...o, endTick: et } : o));
    else if (right) next = next.map((o) => (o === right ? { ...o, startTick: st } : o));
    else next = [...next, userOp(next, s, e, tpf, true)];
  }
  return next;
}

/** Bring back [a, b). An AI cut is switched off, not deleted, so the decision stays visible. */
export function restoreRange(ops: EditOp[], a: number, b: number, tpf: number): EditOp[] {
  const [at, bt] = [a * tpf, b * tpf];
  let next: EditOp[] = [];
  const keep: Span[] = [];
  for (const o of ops) {
    if (!isCut(o) || o.endTick <= at || o.startTick >= bt) {
      next.push(o);
      continue;
    }
    if (o.startTick >= at && o.endTick <= bt) {
      if (o.createdBy === "ai") next.push({ ...o, enabled: false });
      continue;
    }
    // Part of a cut: shrink it, and note the kept part so a later AI pass leaves it alone.
    if (o.createdBy === "ai")
      keep.push([Math.max(o.startTick, at) / tpf, Math.min(o.endTick, bt) / tpf]);
    if (o.startTick < at) next.push({ ...o, endTick: at });
    if (o.endTick > bt)
      next.push({
        ...o,
        id: o.startTick < at ? freshId([...ops, ...next], "user", b) : o.id,
        startTick: bt,
      });
  }
  for (const [s, e] of keep) next = [...next, userOp([...ops, ...next], s, e, tpf, false)];
  return next;
}

/** Shift which footage a clip shows without changing its length or its neighbours' far edges. */
export function slip(ops: EditOp[], clip: Span, delta: number, tpf: number): EditOp[] {
  const [a, b] = clip;
  if (delta > 0) return restoreRange(cutRange(ops, a, a + delta, tpf), b, b + delta, tpf);
  if (delta < 0) return cutRange(restoreRange(ops, a + delta, a, tpf), b + delta, b, tpf);
  return ops;
}

export function changesBetween(before: EditOp[], after: EditOp[]): OpChange[] {
  const old = new Map(before.map((o) => [o.id, o]));
  const kept = new Set(after.map((o) => o.id));
  return [
    ...before
      .filter((o) => !kept.has(o.id))
      .map((o): OpChange => ({ action: "delete", id: o.id })),
    ...after
      .filter((o) => old.get(o.id) !== o)
      .map((o): OpChange => ({ action: "put", id: o.id, op: o })),
  ];
}

// --- timeline layout ------------------------------------------------------------------------

/** `lead` is how much of the width shows the first picture held still. */
export type Block = {
  start: number;
  end: number;
  kept: boolean;
  x: number;
  width: number;
  lead: number;
  seg: Segment | null;
};

/**
 * Clips and removed pieces, left to right. x and width are in frames of the finished video; removed
 * pieces have no width unless they are shown.
 */
export function layout(
  segments: Segment[],
  splits: number[],
  total: number,
  showRemoved: boolean,
): { blocks: Block[]; length: number } {
  const blocks: Block[] = [];
  let x = 0;
  let cursor = 0;
  let lead = 0;
  const add = (start: number, end: number, seg: Segment | null, width: number) => {
    blocks.push({ start, end, kept: seg !== null, x, width: width + lead, lead, seg });
    x += width + lead;
    lead = 0;
  };
  const marks = [...splits].sort((a, b) => a - b);
  let next = 0;
  // The timeline follows the recording, also where a line was moved to the front.
  for (const s of [...segments].sort((a, b) => a.srcStart - b.srcStart || a.srcEnd - b.srcEnd)) {
    if (s.srcStart > cursor)
      add(cursor, s.srcStart, null, showRemoved ? s.srcStart - cursor : 0);
    cursor = s.srcEnd;
    if (s.hold) {
      lead = s.hold;
      continue;
    }
    let from = s.srcStart;
    while (next < marks.length && marks[next]! <= from) next++;
    for (; next < marks.length && marks[next]! < s.srcEnd; next++) {
      const at = marks[next]!;
      if (at === from) continue;
      add(from, at, s, outputIn(s, at) - outputIn(s, from));
      from = at;
    }
    add(from, s.srcEnd, s, framesOf(s) - (outputIn(s, from) - s.outStart));
  }
  if (cursor < total) add(cursor, total, null, showRemoved ? total - cursor : 0);
  return { blocks, length: x };
}

/** Length of a segment in the finished video. */
export function framesOf(s: Segment): number {
  if (s.hold) return s.hold;
  return Math.ceil((200 * (s.srcEnd - s.srcStart)) / (s.speedIn + s.speedOut));
}

/** Source frame shown k frames into a segment. */
export function sourceIn(s: Segment, k: number): number {
  if (s.hold) return s.srcStart;
  const n = framesOf(s);
  const moved = 2 * n * s.speedIn * k + (s.speedOut - s.speedIn) * k * k;
  return Math.min(s.srcStart + Math.floor(moved / (200 * n)), s.srcEnd - 1);
}

/** Output frame at which a source frame inside a segment is reached. */
export function outputIn(s: Segment, frame: number): number {
  if (!s.hold && s.speedIn === 100 && s.speedOut === 100) return s.outStart + frame - s.srcStart;
  let lo = 0;
  let hi = framesOf(s);
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (sourceIn(s, mid) >= frame) hi = mid;
    else lo = mid + 1;
  }
  return s.outStart + lo;
}

function blockAt(blocks: Block[], test: (b: Block) => boolean): Block | undefined {
  let lo = 0;
  let hi = blocks.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (test(blocks[mid]!)) hi = mid;
    else lo = mid + 1;
  }
  return blocks[lo];
}

export function frameToX(blocks: Block[], frame: number): number {
  const b = blockAt(blocks, (q) => q.end > frame);
  if (!b) return 0;
  if (!b.width || frame <= b.start) return b.x;
  const into = b.seg ? outputIn(b.seg, frame) - outputIn(b.seg, b.start) : frame - b.start;
  return b.x + Math.min(b.lead + into, b.width);
}

export function blockAtX(blocks: Block[], x: number): Block | undefined {
  return blockAt(blocks, (q) => q.x + q.width > x);
}

export function xToFrame(blocks: Block[], x: number): number {
  const b = blockAtX(blocks, x);
  if (!b) return 0;
  const into = Math.max(0, Math.floor(x - b.x - b.lead));
  const frame = b.seg ? sourceIn(b.seg, outputIn(b.seg, b.start) - b.seg.outStart + into) : b.start + into;
  return Math.min(Math.max(frame, b.start), b.end - 1);
}
