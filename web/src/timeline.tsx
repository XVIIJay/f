"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { timecode, type Media } from "./api";
import { describe, KINDS, moved as movedOp, roomFor, type Kind } from "./edit/kinds.ts";
import {
  blockAtX,
  cutRange,
  frameToX,
  layout,
  restoreRange,
  slip,
  xToFrame,
  type Block,
  type EditOp,
} from "./edit/model.ts";
import { compile, LEVELS } from "./edit/plan.ts";
import { commit, geometry, previewOp, putOp, useEditor } from "./store";

const RULER = 26;
const VIDEO = 54;
const AUDIO = 42;
const GAP = 4;
const LANE = 24;
const GRAB = 7;
const COLOR = {
  ink: "#16211c",
  soft: "#55635c",
  line: "#c6cfc9",
  sheet: "#f6f8f6",
  keep: "#1d5c4a",
  wave: "#a9d3c3",
  off: "#c8421b",
};

type Drag =
  | { mode: "scrub" }
  | { mode: "left" | "right" | "slip"; index: number; x: number; blocks: Block[]; playhead: number; moved: boolean }
  | { mode: "op"; edge: "start" | "end" | null; op: EditOp; x: number; from: number; moved: boolean };

export function Timeline(props: {
  media: Media;
  peaks: Record<number, Uint8Array>;
  tracks: { index: number; title: string }[];
  onShow: (frame: number) => void;
}) {
  const { media, peaks, tracks, onShow } = props;
  const saved = useEditor((s) => s.edl);
  const draft = useEditor((s) => s.draft);
  const { selection, range, showRemoved, playhead, original, openOp } = useEditor();
  const edl = draft ?? saved;
  const { fps, total, tpf } = useMemo(() => geometry(edl), [edl]);
  const { segments } = useMemo(() => compile(edl), [edl]);
  const reveal = showRemoved || original;
  const { blocks, length } = useMemo(
    () => layout(segments, (edl.splits ?? []).map((t) => t / tpf), total, reveal),
    [segments, edl.splits, total, tpf, reveal],
  );
  // Time in the finished video, whether or not removed footage is on screen.
  const finished = useMemo(
    () => (original ? null : layout(segments, [], total, false)),
    [original, segments, total],
  );
  // A row for each kind of edit there is.
  const lanes = useMemo(
    () =>
      original
        ? []
        : KINDS.filter((k) => k.id !== "cut").flatMap((kind) => {
            const ops = edl.ops.filter((o) => o.enabled !== false && kind.types.includes(o.type));
            return ops.length ? [{ kind, ops }] : [];
          }),
    [edl.ops, original],
  );
  const muted = edl.mutedAudioTracks ?? [];

  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const drag = useRef<Drag | null>(null);
  const [width, setWidth] = useState(0);
  const [view, setView] = useState({ start: 0, scale: 0 }); // scale: pixels per frame
  const [sprite, setSprite] = useState<HTMLImageElement | null>(null);
  const [cursor, setCursor] = useState("default");
  const audioEnd = RULER + VIDEO + tracks.length * (AUDIO + GAP) + GAP;
  const height = audioEnd + lanes.length * (LANE + GAP) + GAP;

  // Fit to the saved edit, not the draft, or the scale would shift under the pointer mid-drag.
  const savedLength = useMemo(() => {
    const g = geometry(saved);
    return layout(compile(saved).segments, [], g.total, reveal).length;
  }, [saved, reveal]);
  const fit = width / Math.max(savedLength, 1);
  const scale = Math.max(view.scale, fit);
  const start = Math.min(Math.max(view.start, 0), Math.max(0, length - width / scale));

  useEffect(() => {
    const observer = new ResizeObserver(([e]) => setWidth(e!.contentRect.width));
    observer.observe(box.current!);
    return () => observer.disconnect();
  }, []);

  const spriteUrl = media.sprite?.url;
  useEffect(() => {
    if (!spriteUrl) return;
    const image = new Image();
    image.onload = () => setSprite(image);
    image.src = spriteUrl;
  }, [spriteUrl]);

  const zoom = useCallback(
    (factor: number, at: number) => {
      const next = Math.min(Math.max(scale * factor, fit), 24);
      setView({ scale: next, start: start + at / scale - at / next });
    },
    [scale, fit, start],
  );

  // React's wheel listener is passive, so it could not stop the page from zooming.
  useEffect(() => {
    const el = canvas.current!;
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      if (e.ctrlKey || e.metaKey) zoom(Math.exp(-e.deltaY * 0.004), e.offsetX);
      else setView({ scale, start: start + (e.deltaX || e.deltaY) / scale });
    };
    el.addEventListener("wheel", wheel, { passive: false });
    return () => el.removeEventListener("wheel", wheel);
  }, [zoom, scale, start]);

  // Turn the page when playback runs off the right edge.
  // On a held picture the playhead moves though the source frame does not.
  const headAt =
    playhead.out >= 0 && !reveal ? playhead.out : frameToX(blocks, playhead.frame);
  const headX = (headAt - start) * scale;
  useEffect(() => {
    if (playhead.rate && (headX > width - 20 || headX < 0))
      setView({ scale, start: start + (headX - 40) / scale });
  }, [playhead.rate, headX, width, scale, start]);

  useEffect(() => {
    const el = canvas.current;
    if (!el || !width) return;
    const ratio = window.devicePixelRatio || 1;
    el.width = width * ratio;
    el.height = height * ratio;
    const g = el.getContext("2d")!;
    g.scale(ratio, ratio);
    const px = (x: number) => (x - start) * scale;
    g.font = '11px "Instrument Sans Variable", sans-serif';
    g.textBaseline = "middle";

    // Ruler, in the time of the edited video
    const step = [1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 1800].find(
      (s) => s * fps * scale > 70,
    )!;
    g.fillStyle = COLOR.soft;
    for (let t = Math.floor(start / fps / step) * step; px(t * fps) < width; t += step) {
      g.fillRect(px(t * fps), RULER - 7, 1, 6);
      const label = `${Math.floor(t / 60)}:${String(t % 60).padStart(2, "0")}`;
      g.fillText(label, px(t * fps) + 4, 9);
    }

    const videoTop = RULER;
    const audioTop = (i: number) => RULER + VIDEO + GAP + i * (AUDIO + GAP);
    const meta = media.sprite?.meta;
    let notch = -Infinity;
    for (const b of blocks) {
      const x = px(b.x);
      const w = b.width * scale;
      if (x + w < 0) continue;
      if (x > width) break;
      if (!b.kept && !b.width) {
        // A join: a small notch marks where footage was removed.
        g.fillStyle = COLOR.off;
        // Crowded joins, when zoomed far out, shrink to ticks so the footage stays readable.
        if (x - notch < 14) {
          g.fillRect(x, videoTop - 1, 1, 4);
          notch = x;
          continue;
        }
        notch = x;
        g.beginPath();
        g.moveTo(x - 4, videoTop - 1);
        g.lineTo(x + 4, videoTop - 1);
        g.lineTo(x, videoTop + 7);
        g.fill();
        continue;
      }
      const inner = w > 14 ? w - 1 : w;
      const [from, to] = [Math.max(x, 0), Math.min(x + inner, width)];
      g.save();
      g.beginPath();
      g.rect(from, videoTop, to - from, height);
      g.clip();
      g.globalAlpha = b.kept ? 1 : 0.35;
      g.fillStyle = b.kept ? COLOR.keep : COLOR.off;
      g.fillRect(from, videoTop, to - from, VIDEO);
      if (sprite && meta) {
        const [tw, th] = [meta.tileWidth!, meta.tileHeight!];
        const shown = (VIDEO * tw) / th;
        for (let at = x; at < to; at += shown) {
          if (at + shown < 0) continue;
          const seconds = xToFrame([b], b.x + (at - x) / scale) / fps;
          const cells = meta.columns! * meta.rows!;
          const cell = Math.min(Math.floor(seconds / meta.intervalSeconds!), cells - 1);
          const [col, row] = [cell % meta.columns!, Math.floor(cell / meta.columns!)];
          g.drawImage(sprite, col * tw, row * th, tw, th, at, videoTop, shown, VIDEO);
        }
      }
      tracks.forEach((t, i) => {
        const top = audioTop(i);
        const quiet = muted.includes(t.index);
        g.globalAlpha = quiet ? 0.25 : b.kept ? 1 : 0.35;
        g.fillStyle = b.kept ? COLOR.keep : COLOR.off;
        g.fillRect(from, top, to - from, AUDIO);
        const wave = peaks[t.index];
        if (!wave) return;
        g.fillStyle = b.kept ? COLOR.wave : "#fff";
        for (let p = Math.floor(from); p < to; p++) {
          const [a, z] = heard(b, p - x);
          let peak = 0;
          for (let k = Math.max(a, 0); k < z && k < wave.length; k++)
            peak = Math.max(peak, wave[k]!);
          // Square root lifts quiet speech, which would be invisible on a linear scale.
          const h = Math.max(1, Math.sqrt(peak / 255) * (AUDIO - 4));
          g.fillRect(p, top + (AUDIO - h) / 2, 1, h);
        }
      });
      g.restore();
    }

    lanes.forEach(({ kind, ops }, i) => {
      const top = laneTop(i);
      const off = kind.level && edl.levels?.[kind.level] === 0;
      g.fillStyle = "#e6eae7";
      g.fillRect(0, top, width, LANE);
      for (const o of ops) {
        const [a, z] = place(o);
        if (z < 0 || a > width) continue;
        const text = kind.id === "caption";
        const wide = Math.max(z - a - (z - a > 6 ? 1 : 0), 3);
        g.globalAlpha = off ? 0.3 : 1;
        g.fillStyle = o.id === openOp ? COLOR.ink : text ? "#fff" : COLOR.keep;
        g.fillRect(a, top, wide, LANE);
        if (wide > 30) {
          g.save();
          g.beginPath();
          g.rect(Math.max(a, 0), top, wide - 4 - Math.max(0, -a), LANE);
          g.clip();
          g.fillStyle = text && o.id !== openOp ? COLOR.ink : "#fff";
          g.fillText(describe(o, edl), Math.max(a, 0) + 5, top + LANE / 2 + 1);
          g.restore();
        }
        g.globalAlpha = 1;
      }
    });

    if (selection) {
      const a = px(frameToX(blocks, selection.start));
      const last = blocks.find((b) => b.end === selection.end);
      const z = last ? px(last.x + last.width) : a;
      g.strokeStyle = COLOR.ink;
      g.lineWidth = 2;
      g.strokeRect(a, videoTop + 1, Math.max(z - a - 1, 3), audioEnd - videoTop - 2);
    }
    if (range.in !== null || range.out !== null) {
      const a = px(frameToX(blocks, range.in ?? 0));
      const z = px(range.out === null ? length : frameToX(blocks, range.out));
      g.fillStyle = "rgb(22 33 28 / 0.22)";
      g.fillRect(a, 0, Math.max(z - a, 1), height);
    }
    for (const m of edl.markers ?? []) {
      const x = px(frameToX(blocks, m.tick / tpf));
      g.fillStyle = COLOR.ink;
      g.beginPath();
      g.arc(x, RULER - 5, 4, 0, Math.PI * 2);
      g.fill();
      if (m.label) g.fillText(m.label, x + 7, RULER - 6);
    }
    g.fillStyle = COLOR.ink;
    g.fillRect(Math.round(headX) - 1, 0, 2, height);
    g.beginPath();
    g.moveTo(headX - 6, 0);
    g.lineTo(headX + 6, 0);
    g.lineTo(headX, 9);
    g.fill();
  });

  const laneTop = (i: number) => audioEnd + i * (LANE + GAP);

  /** Where an op is on screen. Short ones stay wide enough to grab. */
  function place(o: EditOp): [number, number] {
    const a = (frameToX(blocks, o.startTick / tpf) - start) * scale;
    const last = o.endTick / tpf;
    const z = ((last >= total ? length : frameToX(blocks, last)) - start) * scale;
    return [a, Math.max(z, a + 8)];
  }

  /** The waveform peaks behind one pixel of a clip. */
  function heard(b: Block, x: number): [number, number] {
    const at = (p: number) => {
      const into = p / scale - b.lead;
      if (into < 0) return -1; // nothing is heard while the picture is held
      const plain = !b.seg || (b.seg.speedIn === 100 && b.seg.speedOut === 100);
      return (plain ? b.start + into : xToFrame([b], b.x + p / scale)) / fps * 100;
    };
    const [a, z] = [at(x), at(x + 1)];
    return a < 0 ? [0, 0] : [Math.floor(a), Math.max(Math.floor(a) + 1, Math.floor(z))];
  }

  /** The op under the pointer, the shortest first where several overlap. */
  function hitOp(x: number, y: number): { op: EditOp; edge: "start" | "end" | null } | null {
    const lane = lanes[Math.floor((y - audioEnd) / (LANE + GAP))];
    if (y < audioEnd || !lane) return null;
    const under = lane.ops
      .map((op) => ({ op, at: place(op) }))
      .filter(({ at: [a, z] }) => x >= a - 2 && x <= z + 2)
      .sort((p, q) => p.at[1] - p.at[0] - (q.at[1] - q.at[0]))[0];
    if (!under) return null;
    const [a, z] = under.at;
    const fixed = under.op.type === "sfx" || under.op.params.kind === "freeze";
    const wide = !fixed && z - a > GRAB * 3;
    const edge = wide && x - a < GRAB ? "start" : wide && z - x < GRAB ? "end" : null;
    return { op: under.op, edge };
  }

  function dragOp(d: Extract<Drag, { mode: "op" }>, x: number): EditOp {
    const { op, edge } = d;
    const [a, b] = [op.startTick / tpf, op.endTick / tpf];
    const [low, high] = roomFor(saved, op.type, a, tpf, op.id) ?? [a, b];
    const to = (frame: number) => xToFrame(blocks, frameToX(blocks, frame) + (x - d.x) / scale);
    if (edge === "start") return { ...op, startTick: Math.min(Math.max(to(a), low), b - 1) * tpf };
    if (edge === "end")
      return { ...op, endTick: Math.max(Math.min(to(b - 1) + 1, high), a + 1) * tpf };
    // Moving keeps the length, and stops at the neighbours.
    return movedOp(op, Math.min(Math.max(to(a), low), high - (b - a)) - a, tpf);
  }

  /** What is under the pointer: a clip edge, a join, or a block. */
  function hit(x: number) {
    const at = start + x / scale;
    const block = blockAtX(blocks, at);
    if (!block) return null;
    const index = blocks.indexOf(block);
    const near = (edge: number) => Math.abs((at - edge) * scale) <= GRAB;
    if (block.kept && !original) {
      const wide = block.width * scale > GRAB * 4;
      if (wide && near(block.x)) return { index, block, edge: "left" as const };
      if (wide && near(block.x + block.width)) return { index, block, edge: "right" as const };
    }
    return { index, block, edge: null };
  }

  function snapped(frame: number, head: number, off: boolean): number {
    if (off) return frame;
    // The playhead follows a trim, so snap to where it was before.
    const targets = [head, ...(edl.markers ?? []).map((m) => m.tick / tpf)];
    if (range.in !== null) targets.push(range.in);
    if (range.out !== null) targets.push(range.out);
    const best = targets.sort((a, b) => Math.abs(a - frame) - Math.abs(b - frame))[0]!;
    return Math.abs(best - frame) * scale <= 8 ? best : frame;
  }

  function down(e: React.PointerEvent<HTMLCanvasElement>) {
    if (e.button !== 0) return;
    const { offsetX: x, offsetY: y } = e.nativeEvent;
    e.currentTarget.setPointerCapture(e.pointerId);
    const found = hit(x);
    if (y < RULER) {
      // The notches at joins hang into the lanes; the ruler itself only scrubs.
      drag.current = { mode: "scrub" };
      onShow(xToFrame(blocks, start + x / scale));
      return;
    }
    if (y >= audioEnd) {
      const over = hitOp(x, y);
      if (!over) return;
      const from = over.op.startTick / tpf;
      useEditor.setState({ openOp: over.op.id, selection: null });
      drag.current = { mode: "op", ...over, x, from, moved: false };
      onShow(from);
      return;
    }
    if (!found) return;
    if (y < RULER + 9 && !reveal) {
      const at = start + x / scale;
      const join = blocks.find((b) => !b.kept && Math.abs((b.x - at) * scale) <= 5);
      if (join) {
        useEditor.setState({
          selection: { start: join.start, end: join.end, kept: false },
          openOp: null,
        });
        onShow(join.start);
        return;
      }
    }
    const { block, index, edge } = found;
    useEditor.setState({
      selection: { start: block.start, end: block.end, kept: block.kept },
      openOp: null,
    });
    if (edge || (e.altKey && block.kept && !original))
      drag.current = { mode: edge ?? "slip", index, x, blocks, playhead: playhead.frame, moved: false };
    else {
      drag.current = null;
      onShow(xToFrame(blocks, start + x / scale));
    }
  }

  function move(e: React.PointerEvent<HTMLCanvasElement>) {
    const { offsetX: x, offsetY: y } = e.nativeEvent;
    const d = drag.current;
    if (!d) {
      if (y >= audioEnd) {
        const over = hitOp(x, y);
        setCursor(over?.edge ? "ew-resize" : over ? "grab" : "default");
        return;
      }
      const found = y >= RULER ? hit(x) : null;
      setCursor(found?.edge ? "ew-resize" : y < RULER ? "col-resize" : "default");
      return;
    }
    if (d.mode === "scrub") {
      onShow(xToFrame(blocks, start + x / scale));
      return;
    }
    if (!d.moved && Math.abs(x - d.x) < 3) return;
    d.moved = true;
    if (d.mode === "op") {
      const next = dragOp(d, x);
      previewOp(next);
      onShow(d.edge === "end" ? next.endTick / tpf - 1 : next.startTick / tpf);
      return;
    }
    const clip = d.blocks[d.index]!;
    const before = d.blocks[d.index - 1];
    const after = d.blocks[d.index + 1];
    const lowest = before && !before.kept ? before.start : clip.start;
    const highest = after && !after.kept ? after.end : clip.end;
    // Speeded footage takes more or less room than it has frames.
    const dense = (clip.end - clip.start) / Math.max(1, clip.width - clip.lead);
    const delta = Math.round(((x - d.x) / scale) * dense);
    const { ops } = saved;
    let next = ops;
    let frame = clip.start;
    let selected = { start: clip.start, end: clip.end, kept: true };
    if (d.mode === "slip") {
      const by = Math.min(Math.max(-delta, lowest - clip.start), highest - clip.end);
      next = slip(ops, [clip.start, clip.end], by, tpf);
      frame = clip.start + by;
      selected = { start: frame, end: clip.end + by, kept: true };
    } else if (d.mode === "left") {
      frame = snapped(clip.start + delta, d.playhead, e.altKey);
      frame = Math.min(Math.max(frame, lowest), clip.end - 1);
      next =
        frame > clip.start
          ? cutRange(ops, clip.start, frame, tpf)
          : restoreRange(ops, frame, clip.start, tpf);
      selected.start = frame;
    } else {
      const edge = Math.max(
        Math.min(snapped(clip.end + delta, d.playhead, e.altKey), highest),
        clip.start + 1,
      );
      next =
        edge < clip.end
          ? cutRange(ops, edge, clip.end, tpf)
          : restoreRange(ops, clip.end, edge, tpf);
      frame = edge - 1;
      selected.end = edge;
    }
    useEditor.setState({ draft: { ...saved, ops: next }, selection: selected });
    props.onShow(frame);
  }

  function up() {
    const d = drag.current;
    drag.current = null;
    const latest = useEditor.getState().draft;
    if (d?.mode === "op") {
      const next = latest?.ops.find((o) => o.id === d.op.id);
      if (d.moved && next)
        putOp(`${d.edge ? "Changed the length of" : "Moved"} ${an(d.op)}`, next);
    } else if (d && d.mode !== "scrub" && d.moved && latest)
      commit(d.mode === "slip" ? "Slipped a clip" : "Trimmed a clip", { ops: latest.ops });
  }

  function toggle(index: number, solo: boolean) {
    const all = tracks.map((t) => t.index);
    const others = all.filter((i) => i !== index);
    const alone = others.length > 0 && others.every((i) => muted.includes(i));
    const next = solo
      ? alone && !muted.includes(index)
        ? []
        : others
      : muted.includes(index)
        ? muted.filter((i) => i !== index)
        : [...muted, index];
    commit(solo ? "Changed solo" : next.length > muted.length ? "Muted a track" : "Unmuted a track", {
      mutedAudioTracks: next,
    });
  }

  return (
    <section aria-label="Timeline" className="rounded-xl bg-sheet p-3">
      <div className="mb-2 flex flex-wrap items-center gap-x-5 gap-y-2 text-sm">
        <span className="font-medium">
          {timecode(
            finished && playhead.out >= 0
              ? playhead.out
              : Math.round(frameToX(finished?.blocks ?? blocks, playhead.frame)),
            fps,
          )}
          <span className="font-normal text-soft"> of {timecode(finished?.length ?? length, fps)}</span>
        </span>
        <label className="flex cursor-pointer items-center gap-2">
          <input
            type="checkbox"
            className="accent-keep"
            checked={reveal}
            disabled={original}
            onChange={(e) => useEditor.setState({ showRemoved: e.target.checked })}
          />
          Show removed footage
        </label>
        <span className="ml-auto flex gap-1">
          <button type="button" className="tool" onClick={() => zoom(1 / 1.6, width / 2)}>
            Zoom out
          </button>
          <button
            type="button"
            className="tool"
            onClick={() => zoom(1.6, headX >= 0 && headX <= width ? headX : width / 2)}
          >
            Zoom in
          </button>
          <button type="button" className="tool" onClick={() => setView({ start: 0, scale: 0 })}>
            Fit
          </button>
        </span>
      </div>
      <div className="flex gap-3">
        <div className="w-24 shrink-0 text-sm sm:w-32">
          <div style={{ height: RULER }} />
          <div style={{ height: VIDEO }} className="flex items-center font-medium">
            Video
          </div>
          {tracks.map((t) => (
            <div
              key={t.index}
              style={{ height: AUDIO, marginTop: GAP }}
              className="flex items-center justify-between gap-1"
            >
              <span className="truncate" title={t.title}>
                {t.title}
              </span>
              <span className="flex gap-0.5">
                <button
                  type="button"
                  className="tool px-1.5!"
                  aria-pressed={muted.includes(t.index)}
                  aria-label={`Mute ${t.title}`}
                  title="Mute"
                  onClick={() => toggle(t.index, false)}
                >
                  M
                </button>
                {tracks.length > 1 && (
                  <button
                    type="button"
                    className="tool px-1.5!"
                    aria-pressed={
                      !muted.includes(t.index) && muted.length === tracks.length - 1
                    }
                    aria-label={`Solo ${t.title}`}
                    title="Solo"
                    onClick={() => toggle(t.index, true)}
                  >
                    S
                  </button>
                )}
              </span>
            </div>
          ))}
          <div style={{ height: GAP }} />
          {lanes.map(({ kind }) => (
            <LaneLabel key={kind.id} kind={kind} />
          ))}
        </div>
        <div ref={box} className="min-w-0 flex-1">
          <canvas
            ref={canvas}
            role="img"
            data-playhead={playhead.frame}
            data-length={finished?.length ?? length}
            aria-label="Clips in order. Use the shortcuts, transcript and cut list to edit without a pointer."
            className="block w-full touch-none"
            style={{ height, cursor }}
            onPointerDown={down}
            onPointerMove={move}
            onPointerUp={up}
            onPointerCancel={up}
          />
        </div>
      </div>
    </section>
  );
}

const an = (op: EditOp) => {
  const { one } = KINDS.find((k) => k.types.includes(op.type))!;
  return `${/^[aeiou]/.test(one) ? "an" : "a"} ${one}`;
};

/** The name of a row, and a switch for everything in it. */
function LaneLabel({ kind }: { kind: Kind }) {
  const levels = useEditor((s) => s.edl.levels) ?? LEVELS;
  const { level } = kind;
  const off = level && levels[level] === 0;
  return (
    <div style={{ height: LANE, marginBottom: GAP }} className="flex items-center justify-between">
      <span className="truncate">{kind.name}</span>
      {level && (
        <button
          type="button"
          className="tool px-1.5! py-0!"
          aria-pressed={off}
          aria-label={`Turn ${kind.name.toLowerCase()} off`}
          title={off ? "Off" : "Turn off"}
          onClick={() =>
            commit(`Turned ${kind.name.toLowerCase()} ${off ? "on" : "off"}`, {
              levels: { ...levels, [level]: off ? 1 : 0 },
            })
          }
        >
          Off
        </button>
      )}
    </div>
  );
}
