"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { timecode, type Media } from "./api";
import {
  blockAtX,
  cutRange,
  frameToX,
  layout,
  restoreRange,
  slip,
  xToFrame,
  type Block,
} from "./edit/model.ts";
import { commit, geometry, useEditor } from "./store";

const RULER = 26;
const VIDEO = 54;
const AUDIO = 42;
const GAP = 4;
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
  | { mode: "left" | "right" | "slip"; index: number; x: number; blocks: Block[]; playhead: number; moved: boolean };

export function Timeline(props: {
  media: Media;
  peaks: Record<number, Uint8Array>;
  tracks: { index: number; title: string }[];
  onShow: (frame: number) => void;
}) {
  const { media, peaks, tracks, onShow } = props;
  const saved = useEditor((s) => s.edl);
  const draft = useEditor((s) => s.draft);
  const { selection, range, showRemoved, playhead, original } = useEditor();
  const edl = draft ?? saved;
  const { fps, total, removed, tpf } = useMemo(() => geometry(edl), [edl]);
  const reveal = showRemoved || original;
  const { blocks, length } = useMemo(
    () => layout(removed, (edl.splits ?? []).map((t) => t / tpf), total, reveal),
    [removed, edl.splits, total, tpf, reveal],
  );
  // Time in the finished video, whether or not removed footage is on screen.
  const finished = useMemo(
    () => (original ? null : layout(removed, [], total, false)),
    [original, removed, total],
  );
  const muted = edl.mutedAudioTracks ?? [];

  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const drag = useRef<Drag | null>(null);
  const [width, setWidth] = useState(0);
  const [view, setView] = useState({ start: 0, scale: 0 }); // scale: pixels per frame
  const [sprite, setSprite] = useState<HTMLImageElement | null>(null);
  const [cursor, setCursor] = useState("default");
  const height = RULER + VIDEO + tracks.length * (AUDIO + GAP) + GAP * 2;

  // Fit to the saved edit, not the draft, or the scale would shift under the pointer mid-drag.
  const savedLength = useMemo(() => {
    const g = geometry(saved);
    return layout(g.removed, [], g.total, reveal).length;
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
  const headX = (frameToX(blocks, playhead.frame) - start) * scale;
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
          const seconds = (b.start + (at - x) / scale) / fps;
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
          const a = Math.floor(((b.start + (p - x) / scale) / fps) * 100);
          const z = Math.max(a + 1, Math.floor(((b.start + (p + 1 - x) / scale) / fps) * 100));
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

    if (selection) {
      const a = px(frameToX(blocks, selection.start));
      const last = blocks.find((b) => b.end === selection.end);
      const z = last ? px(last.x + last.width) : a;
      g.strokeStyle = COLOR.ink;
      g.lineWidth = 2;
      g.strokeRect(a, videoTop + 1, Math.max(z - a - 1, 3), height - videoTop - GAP - 2);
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
    if (!found) return;
    if (y < RULER + 9 && !reveal) {
      const at = start + x / scale;
      const join = blocks.find((b) => !b.kept && Math.abs((b.x - at) * scale) <= 5);
      if (join) {
        useEditor.setState({ selection: { start: join.start, end: join.end, kept: false } });
        onShow(join.start);
        return;
      }
    }
    const { block, index, edge } = found;
    useEditor.setState({
      selection: { start: block.start, end: block.end, kept: block.kept },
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
    const clip = d.blocks[d.index]!;
    const before = d.blocks[d.index - 1];
    const after = d.blocks[d.index + 1];
    const lowest = before && !before.kept ? before.start : clip.start;
    const highest = after && !after.kept ? after.end : clip.end;
    const delta = Math.round((x - d.x) / scale);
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
    if (d && d.mode !== "scrub" && d.moved && latest)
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
          {timecode(Math.round(frameToX(finished?.blocks ?? blocks, playhead.frame)), fps)}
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
        </div>
        <div ref={box} className="min-w-0 flex-1">
          <canvas
            ref={canvas}
            role="img"
            data-playhead={playhead.frame}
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
