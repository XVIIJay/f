"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { clock, type Pacing } from "./api";
import { describe, EFFECTS, KINDS, OTHER_EFFECTS, roomFor, TRANSITIONS, type Kind, type KindId } from "./edit/kinds.ts";
import type { EditOp, Span } from "./edit/model.ts";
import { compile, LEVELS } from "./edit/plan.ts";
import { Slider } from "./fields";
import { Inspector } from "./inspector";
import { CutsPanel, Options } from "./panels";
import { addOp, commit, geometry, putOp, removeOps, useEditor } from "./store";

/** Everything that was done to the footage, one kind at a time. */
export function EditsPanel(props: {
  sourceId: string;
  busy: boolean;
  onPlayAround: (span: Span) => void;
  onShow: (frame: number) => void;
  onRecut: (pacing: Pacing) => Promise<void>;
  onRegenerate: (span: Span, kind: Kind) => Promise<void>;
  onLibrary: () => void;
}) {
  const edl = useEditor((s) => s.edl);
  const openOp = useEditor((s) => s.openOp);
  const [chosen, setChosen] = useState<KindId>("cut");
  const kind = KINDS.find((k) => k.id === chosen)!;

  // Opening something on the timeline shows it here.
  const opened = edl.ops.find((o) => o.id === openOp)?.type;
  useEffect(() => {
    const found = opened && KINDS.find((k) => k.types.includes(opened));
    if (found) setChosen(found.id);
  }, [openOp, opened]);

  const counts = useMemo(
    () =>
      Object.fromEntries(
        KINDS.map((k) => [
          k.id,
          edl.ops.filter((o) => o.enabled !== false && k.types.includes(o.type)).length,
        ]),
      ),
    [edl.ops],
  );
  return (
    <>
      <div className="mb-3 flex flex-wrap gap-1.5" role="group" aria-label="Kind of edit">
        {KINDS.map((k) => (
          <button
            key={k.id}
            type="button"
            className="tool px-2! py-1!"
            aria-pressed={k.id === chosen}
            onClick={() => {
              setChosen(k.id);
              useEditor.setState({ openOp: null, picking: null });
            }}
          >
            {k.name} {counts[k.id] || ""}
          </button>
        ))}
      </div>
      {kind.id === "cut" ? (
        <CutsPanel
          onPlayAround={props.onPlayAround}
          onRecut={props.onRecut}
          onRegenerate={(span) => props.onRegenerate(span, kind)}
          busy={props.busy}
        />
      ) : (
        <KindList key={kind.id} {...props} kind={kind} />
      )}
    </>
  );
}

function KindList(props: Parameters<typeof EditsPanel>[0] & { kind: Kind }) {
  const { kind, onShow } = props;
  const edl = useEditor((s) => s.edl);
  const openOp = useEditor((s) => s.openOp);
  const { tpf, fps } = useMemo(() => geometry(edl), [edl]);
  const ops = edl.ops
    .filter((o) => kind.types.includes(o.type))
    .sort((a, b) => a.startTick - b.startTick);
  const on = ops.filter((o) => o.enabled !== false);
  const levels = { ...LEVELS, ...edl.levels };
  const { level } = kind;
  const list = useRef<HTMLOListElement>(null);
  const lower = kind.name.toLowerCase();

  useEffect(() => {
    list.current?.querySelector('[aria-current="true"]')?.scrollIntoView({ block: "nearest" });
  }, [openOp]);

  return (
    <>
      <div className="mb-3 space-y-2">
        {level && level !== "captions" && (
          <Slider
            label="How much"
            min={0}
            max={2}
            step={0.05}
            value={levels[level]}
            show={(v) => (v === 0 ? "Off" : `${Math.round(v * 100)}%`)}
            onMove={(v) => useEditor.setState({ draft: { ...edl, levels: { ...levels, [level]: v } } })}
            onDone={(v) =>
              commit(`Set ${lower} to ${Math.round(v * 100)}%`, { levels: { ...levels, [level]: v } })
            }
          />
        )}
        <div className="flex flex-wrap items-center gap-2">
          <Add kind={kind} onLibrary={props.onLibrary} />
          <button
            type="button"
            className="tool"
            disabled={!on.length}
            onClick={() => removeOps(`Removed all ${lower}`, on)}
          >
            Remove all
          </button>
        </div>
      </div>
      <ol ref={list} className="min-h-0 flex-1 divide-y divide-line overflow-y-auto border-t border-line">
        {!ops.length && (
          <li className="py-3 text-soft">There is nothing of this kind in the edit.</li>
        )}
        {ops.map((o) => {
          const active = o.enabled !== false;
          const open = o.id === openOp;
          const span: Span = [o.startTick / tpf, o.endTick / tpf];
          return (
            <li key={o.id} aria-current={open} className="py-1.5 pr-2 pl-1 aria-current:bg-bench">
              <div className="flex items-start gap-3">
                <button
                  type="button"
                  aria-expanded={open}
                  onClick={() => {
                    useEditor.setState({ openOp: open ? null : o.id, selection: null, picking: null });
                    if (!open) onShow(span[0]);
                  }}
                  className="grid min-w-0 flex-1 cursor-pointer grid-cols-[3.5rem_1fr] text-left"
                >
                  <span className="font-medium">{clock(span[0] / fps)}</span>
                  <span className={`min-w-0 break-words ${active ? "" : "text-soft line-through"}`}>
                    {describe(o, edl)}
                  </span>
                </button>
                <Switch op={o} kind={kind} />
              </div>
              {open && (
                <div className="space-y-2 pt-2">
                  <p className="text-sm text-soft">
                    {o.reason}
                    {o.createdBy === "ai" && o.locked && ". You changed it, so new plans leave it alone"}.
                  </p>
                  {active && <Inspector op={o} sourceId={props.sourceId} />}
                  {active && (
                    <Options op={o} onRegenerate={() => void props.onRegenerate(span, kind)} />
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ol>
    </>
  );
}

function Switch({ op, kind }: { op: EditOp; kind: Kind }) {
  const on = op.enabled !== false;
  return (
    <button
      type="button"
      className="tool shrink-0"
      onClick={() =>
        on
          ? removeOps(`Removed a ${kind.one}`, [op])
          : putOp(`Brought back a ${kind.one}`, { ...op, enabled: true })
      }
    >
      {on ? "Remove" : "Bring back"}
    </button>
  );
}

/** Adds something new at the playhead or in the marked range. */
function Add({ kind, onLibrary }: { kind: Kind; onLibrary: () => void }) {
  const [effect, setEffect] = useState("shake");
  const fail = (error: string) => useEditor.setState({ error });

  const add = () => {
    const { edl, playhead, range, selection } = useEditor.getState();
    const { tpf, fps, total } = geometry(edl);
    const marked = range.in !== null || range.out !== null;
    const span: Span | null = marked
      ? [range.in ?? 0, range.out ?? total]
      : selection?.kept
        ? [selection.start, selection.end]
        : null;
    const at = Math.min(playhead.frame, total - 1);
    if ((kind.id === "speed" || kind.id === "audioMix") && !span)
      return fail(`Mark a range with I and O, or select a clip, to change its ${kind.name.toLowerCase()}.`);
    const from = span && kind.id !== "effect" ? span[0] : marked ? span![0] : at;
    const room = roomFor(edl, kind.types[0]!, from, tpf);
    if (!room) return fail(`There is already a ${kind.one} here.`);
    const until = (seconds: number) =>
      Math.min(marked || kind.id === "speed" || kind.id === "audioMix" ? span![1] : from + Math.round(seconds * fps), room[1]);
    const label = `Added a ${kind.one}`;
    if (kind.id === "zoom")
      return addOp(label, "zoom", [from, until(2)], { move: "punch", scale: 1.25 });
    if (kind.id === "speed")
      return addOp(label, "speed", [from, until(0)], { startPercent: 200, endPercent: 200 });
    if (kind.id === "audioMix") return addOp(label, "audioMix", [from, until(0)], { gainDb: -6 });
    if (kind.id === "caption") {
      const end = until(2);
      const length = Math.floor(((end - from) / fps) * 1000);
      const words = ["New", "caption"].map((text, i) => ({
        text, startMs: Math.floor((i * length) / 2), endMs: Math.floor(((i + 1) * length) / 2),
      })); // prettier-ignore
      return addOp(label, "caption", [from, end], { words });
    }
    if (effect in TRANSITIONS) {
      // Across the join nearest to the playhead.
      const joins = compile(edl).segments.slice(1).map((s) => s.srcStart);
      const join = joins.sort((a, b) => Math.abs(a - from) - Math.abs(b - from))[0];
      if (join === undefined) return fail("A transition needs a cut to go across.");
      const half = Math.round(0.25 * fps);
      return addOp(label, "transition", [Math.max(0, join - half), Math.min(total, join + half)], { kind: effect });
    }
    if (effect === "freeze") return addOp(label, "effect", [at, at + 1], { kind: "freeze", seconds: 1 });
    if (effect === "title")
      return addOp(label, "effect", [from, until(3)], { kind: "title", text: "New title", place: "top" });
    if (effect === "bigText")
      return addOp(label, "effect", [from, until(1.5)], { kind: "bigText", text: "Big words" });
    const params = effect in EFFECTS || effect === "reveal" ? {} : { x: 0.5, y: 0.5 };
    const seconds = effect === "flash" ? 0.2 : effect === "shake" || effect === "rgbSplit" ? 0.5 : 2;
    addOp(label, "effect", [from, until(seconds)], { kind: effect, ...params });
  };

  if (kind.id === "reframe") return null; // shots are framed in the Frame panel
  if (kind.id === "sfx" || kind.id === "music")
    return (
      <button type="button" className="tool" onClick={onLibrary}>
        Add from the library
      </button>
    );
  const { overlay: _, ...others } = OTHER_EFFECTS;
  return (
    <>
      {kind.id === "effect" && (
        <select
          aria-label="Effect to add"
          value={effect}
          onChange={(e) => setEffect(e.target.value)}
          className="rounded-md border border-line bg-white px-2 py-1.5 text-sm"
        >
          {Object.entries({ ...EFFECTS, ...others, ...TRANSITIONS }).map(([id, name]) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </select>
      )}
      <button type="button" className="tool" onClick={add}>
        Add {/^[aeiou]/.test(kind.one) ? "an" : "a"} {kind.one}
      </button>
    </>
  );
}
