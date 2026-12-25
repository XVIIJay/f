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
export type Edl = {
  version: number;
  sources: {
    id: string;
    frameRate: { num: number; den: number };
    durationFrames: number;
    outputAudioTracks: number[];
  }[];
  ops: EditOp[];
  markers?: Marker[];
  splits?: number[];
  mutedAudioTracks?: number[];
};
export type Span = [start: number, end: number];
export type Segment = { srcStart: number; srcEnd: number; outStart: number };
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

const isOn = (op: EditOp) => op.type === "cut" && op.enabled !== false;
const spanOf = (op: EditOp, tpf: number): Span => [op.startTick / tpf, op.endTick / tpf];

export function removedSpans(ops: EditOp[], tpf: number): Span[] {
  const out: Span[] = [];
  for (const [a, b] of ops.filter(isOn).map((o) => spanOf(o, tpf)).sort((x, y) => x[0] - y[0])) {
    const last = out[out.length - 1];
    if (last && a <= last[1]) last[1] = Math.max(last[1], b);
    else out.push([a, b]);
  }
  return out;
}

export function segments(removed: Span[], total: number): Segment[] {
  const out: Segment[] = [];
  let cursor = 0;
  let outStart = 0;
  for (const [a, b] of [...removed, [total, total] as Span]) {
    if (a > cursor) {
      out.push({ srcStart: cursor, srcEnd: a, outStart });
      outStart += a - cursor;
    }
    cursor = Math.max(cursor, b);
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
    (o) => !(o.createdBy === "user" && !isOn(o) && o.startTick >= a * tpf && o.endTick <= b * tpf),
  );
  for (const [s, e] of free) {
    const [st, et] = [s * tpf, e * tpf];
    const same = next.find((o) => !isOn(o) && o.startTick === st && o.endTick === et);
    const left = next.find((o) => isOn(o) && o.endTick === st);
    const right = next.find((o) => isOn(o) && o.startTick === et);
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
    if (!isOn(o) || o.endTick <= at || o.startTick >= bt) {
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

export type Block = { start: number; end: number; kept: boolean; x: number; width: number };

/**
 * Clips and removed pieces, left to right. x and width are in frames; removed pieces have no width
 * unless they are shown.
 */
export function layout(
  removed: Span[],
  splits: number[],
  total: number,
  showRemoved: boolean,
): { blocks: Block[]; length: number } {
  const edges = new Set([0, total, ...removed.flat()]);
  for (const s of splits) if (!isRemoved(removed, s)) edges.add(s);
  const sorted = [...edges].sort((a, b) => a - b);
  const blocks: Block[] = [];
  let x = 0;
  for (let i = 0; i + 1 < sorted.length; i++) {
    const [start, end] = [sorted[i]!, sorted[i + 1]!];
    const kept = !isRemoved(removed, start);
    const width = kept || showRemoved ? end - start : 0;
    blocks.push({ start, end, kept, x, width });
    x += width;
  }
  return { blocks, length: x };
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
  return b.x + (b.width ? Math.min(Math.max(frame - b.start, 0), b.width) : 0);
}

export function blockAtX(blocks: Block[], x: number): Block | undefined {
  return blockAt(blocks, (q) => q.x + q.width > x);
}

export function xToFrame(blocks: Block[], x: number): number {
  const b = blockAtX(blocks, x);
  return b ? Math.min(Math.max(Math.floor(b.start + x - b.x), b.start), b.end - 1) : 0;
}
