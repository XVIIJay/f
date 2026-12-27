"use client";

import { useState } from "react";
import { api } from "./api";
import { DESIGNS, EFFECTS, MOVES, retext, TRANSITIONS, zoomLimit } from "./edit/kinds.ts";
import { ticksPerFrame, type EditOp } from "./edit/model.ts";
import { settings, type Params } from "./edit/plan.ts";
import { Choice, Colour, Line, Slider, Tick } from "./fields";
import { FramingFields } from "./frame";
import { PRESETS } from "./style";
import { previewOp, putOp, useEditor } from "./store";

const percent = (v: number) => `${Math.round(v * 100)}%`;
const decibels = (v: number) => `${v > 0 ? "+" : ""}${v} dB`;
const CORNERS = {
  topLeft: "Top left", topRight: "Top right", bottomLeft: "Bottom left",
  bottomRight: "Bottom right",
}; // prettier-ignore

/** Every setting of one op. Sliders show in the preview while they move. */
export function Inspector({ op, sourceId }: { op: EditOp; sourceId: string }) {
  const edl = useEditor((s) => s.edl);
  const playhead = useEditor((s) => s.playhead.frame);
  const picking = useEditor((s) => s.picking);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const tpf = ticksPerFrame(edl);
  const p = settings(op);
  const [first, last] = [op.startTick / tpf, op.endTick / tpf];

  const change = (params: Params, label = "Changed a setting") =>
    putOp(label, { ...op, params: { ...op.params, ...params } });
  const slide = (
    name: string, label: string, min: number, max: number, step: number,
    show: (v: number) => string,
  ) => (
    <Slider
      key={name} label={label} min={min} max={max} step={step} value={p[name]} show={show}
      onMove={(v) => previewOp({ ...op, params: { ...op.params, [name]: v } })}
      onDone={(v) => change({ [name]: v }, `Changed ${label.toLowerCase()}`)}
    />
  ); // prettier-ignore

  const pick = () => {
    setNote("");
    if (picking) return useEditor.setState({ picking: null });
    useEditor.setState({
      picking: (x, y) => {
        useEditor.setState({ picking: null });
        change({ x, y, ...("path" in p && { path: [] }) }, "Moved the point");
      },
    });
  };
  const follow = async () => {
    setBusy(true);
    setNote("");
    try {
      const frames = Math.min(last - first, 2400);
      const found = await api<{ path: number[][]; lost: boolean }>(`/sources/${sourceId}/track`, {
        frame: first, x: p.x, y: p.y, frames,
      }); // prettier-ignore
      change({ path: found.path }, "Followed a point");
      if (found.lost) setNote("The point went out of sight, so the last part stays still.");
    } catch (e) {
      setNote((e as Error).message);
    }
    setBusy(false);
  };
  const point = (
    <div className="flex flex-wrap items-center gap-2 text-sm">
      <button type="button" className="tool" aria-pressed={Boolean(picking)} onClick={pick}>
        {picking ? "Click the picture" : "Choose the point"}
      </button>
      {"path" in p &&
        (p.path.length ? (
          <button type="button" className="tool" onClick={() => change({ path: [] }, "Stopped following")}>
            Stop following
          </button>
        ) : (
          <button type="button" className="tool" disabled={busy} onClick={() => void follow()}>
            {busy ? "Following" : "Follow it"}
          </button>
        ))}
    </div>
  );

  const fields: Record<string, () => React.ReactNode> = {
    speed: () => (
      <>
        {slide("startPercent", "At the start", 25, 800, 5, (v) => `${v}%`)}
        {slide("endPercent", "At the end", 25, 800, 5, (v) => `${v}%`)}
      </>
    ),
    zoom: () => (
      <>
        <Choice label="Movement" value={p.move} options={MOVES} onChange={(move) => change({ move })} />
        {slide("scale", "Size", 1.02, Math.floor(zoomLimit(edl) * 100) / 100, 0.01, (v) => `${v.toFixed(2)}×`)}
        <Choice
          label="Feel"
          value={p.ease}
          options={{ smooth: "Smooth", snappy: "Snappy", spring: "Springy", linear: "Even" }}
          onChange={(ease) => change({ ease })}
        />
        {point}
      </>
    ),
    transition: () => (
      <Choice label="Kind" value={p.kind} options={TRANSITIONS} onChange={(kind) => change({ kind })} />
    ),
    effect: () => effect(),
    caption: () => (
      <>
        <Line
          label="Caption text"
          value={p.words.map((w: Params) => w.text).join(" ")}
          onDone={(text) => change({ words: retext(op.params.words as Params[], text) }, "Changed a caption")}
        />
        <div className="flex flex-wrap items-center gap-1 text-sm" role="group" aria-label="Words to stress">
          <span className="mr-1 text-soft">Stress</span>
          {(op.params.words as Params[]).map((w, i, all) => (
            <button
              key={i}
              type="button"
              className="tool px-1.5! py-0.5!"
              aria-pressed={Boolean(w.strong)}
              disabled={!w.strong && all.filter((o) => o.strong).length >= 2}
              onClick={() =>
                change(
                  { words: all.map((o, k) => (k === i ? { ...o, strong: !o.strong } : o)) },
                  "Stressed a word",
                )
              }
            >
              {w.text}
            </button>
          ))}
        </div>
        <Choice
          label="Position"
          value={p.place}
          options={{ bottom: "Bottom", middle: "Middle", top: "Top" }}
          onChange={(place) => change({ place })}
        />
        <Choice
          label="Style"
          value={p.look ?? ""}
          options={{ "": "Same as the rest", ...PRESETS }}
          onChange={(look) => change({ look: look || null })}
        />
        <Choice
          label="Speaker"
          value={String(p.speaker)}
          options={{ 0: "Same colour as the rest", 1: "Green", 2: "Blue", 3: "Pink", 4: "Orange" }}
          onChange={(v) => change({ speaker: Number(v) })}
        />
      </>
    ),
    sfx: () => (
      <>
        {slide("gainDb", "Volume", -24, 12, 1, decibels)}
        {slide("pitchPercent", "Pitch", -3, 3, 0.5, (v) => `${v > 0 ? "+" : ""}${v}%`)}
      </>
    ),
    music: () => (
      <>
        {slide("gainDb", "Volume", -30, 6, 1, decibels)}
        {slide("duckDb", "Under speech", 0, 14, 1, (v) => `−${v} dB`)}
      </>
    ),
    audioMix: () => slide("gainDb", "Volume", -60, 12, 1, decibels),
    reframe: () => <FramingFields op={op} />,
  };

  function effect(): React.ReactNode {
    if (p.kind in EFFECTS)
      return (
        <>
          <Choice label="Kind" value={p.kind} options={EFFECTS} onChange={(kind) => change({ kind })} />
          {slide("strength", "Strength", 0, 1, 0.05, percent)}
        </>
      );
    if (p.kind === "freeze") return slide("seconds", "Length", 0.1, 10, 0.1, (v) => `${v.toFixed(1)} s`);
    if (p.kind === "reveal")
      return (
        <>
          <Choice
            label="Shape"
            value={p.shape}
            options={{ circle: "Circle", wipe: "Side to side" }}
            onChange={(shape) => change({ shape })}
          />
          <Colour label="Colour" value={p.colour} onDone={(colour) => change({ colour })} />
          <Tick label="Close instead of open" value={p.closing} onChange={(closing) => change({ closing })} />
        </>
      );
    if (p.kind === "title")
      return (
        <>
          <Line label="Title text" value={p.text} onDone={(text) => change({ text: text.slice(0, 120) }, "Changed a title")} />
          <Choice
            label="Position"
            value={p.place}
            options={{ top: "Top", middle: "Middle", bottom: "Bottom" }}
            onChange={(place) => change({ place })}
          />
        </>
      );
    if (p.kind === "bigText")
      return (
        <>
          <Line label="Big words" value={p.text} onDone={(text) => change({ text: text.slice(0, 48) }, "Changed the big words")} />
          <Choice label="Design" value={p.design} options={DESIGNS} onChange={(design) => change({ design })} />
          <Choice
            label="Arrives"
            value={p.enter}
            options={{ slam: "Slams in", letters: "Letter by letter", drop: "From above and below", rise: "Rises" }}
            onChange={(enter) => change({ enter })}
          />
          <Choice
            label="Position"
            value={p.place}
            options={{ top: "Top", middle: "Middle", bottom: "Bottom" }}
            onChange={(place) => change({ place })}
          />
          {slide("size", "Size", 0.4, 1, 0.05, percent)}
          {slide("backdrop", "Soften the picture", 0, 1, 0.05, percent)}
        </>
      );
    if (p.kind === "spotlight")
      return (
        <>
          {slide("size", "Size", 0.1, 1, 0.01, percent)}
          {slide("strength", "Darkness", 0, 1, 0.05, percent)}
          {point}
        </>
      );
    if (p.kind === "pip")
      return (
        <>
          <Choice label="Corner" value={p.corner} options={CORNERS} onChange={(corner) => change({ corner })} />
          {slide("size", "Size", 0.1, 0.6, 0.01, percent)}
          {slide("region", "Part shown", 0.05, 1, 0.01, percent)}
          {point}
        </>
      );
    return (
      <>
        {slide("size", "Size", 0.02, p.kind === "overlay" ? 1 : 0.6, 0.01, percent)}
        {p.kind === "arrow" && slide("angle", "Comes from", 0, 360, 5, (v) => `${v}°`)}
        {p.kind === "overlay" ? (
          slide("opacity", "Opacity", 0, 1, 0.05, percent)
        ) : (
          <Colour label="Colour" value={p.colour} onDone={(colour) => change({ colour })} />
        )}
        {point}
      </>
    );
  }

  const point_like = op.type === "sfx" || p.kind === "freeze";
  return (
    <div className="space-y-3 rounded-lg bg-bench p-3">
      {fields[op.type]?.()}
      <div hidden={op.type === "reframe"} className="flex flex-wrap items-center gap-2 text-sm">
        <button
          type="button"
          className="tool"
          disabled={!point_like && playhead >= last}
          onClick={() =>
            putOp("Changed the start", {
              ...op,
              startTick: playhead * tpf,
              ...(point_like && { endTick: op.endTick - op.startTick + playhead * tpf }),
            })
          }
        >
          {point_like ? "Move to playhead" : "Start at playhead"}
        </button>
        {!point_like && (
          <button
            type="button"
            className="tool"
            disabled={playhead <= first}
            onClick={() => putOp("Changed the end", { ...op, endTick: playhead * tpf })}
          >
            End at playhead
          </button>
        )}
      </div>
      {note && <p role="status" className="text-sm text-off">{note}</p>}
    </div>
  );
}
