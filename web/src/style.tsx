"use client";

import { useEffect, useState } from "react";
import { api } from "./api";
import type { CaptionStyle } from "./edit/model.ts";
import { STYLE } from "./edit/plan.ts";
import { PRESETS as CAPTIONS } from "./player/captions.ts";
import { Colour, Slider, Tick } from "./fields";
import { commit, useEditor } from "./store";

export const PRESETS: Record<CaptionStyle["preset"], string> = {
  clean: "Clean",
  pop: "Pop",
  karaoke: "Karaoke",
  boxed: "Boxed",
  comic: "Comic",
  minimal: "Minimal",
  word: "One word",
  impact: "Impact",
  neon: "Neon",
};

/** How every caption looks, and how names are written. */
export function CaptionsPanel() {
  const edl = useEditor((s) => s.edl);
  const style = { ...STYLE, ...edl.captionStyle };
  const change = (next: Partial<CaptionStyle>) =>
    commit("Changed the caption style", { captionStyle: { ...style, ...next } });
  const preview = (next: Partial<CaptionStyle>) =>
    useEditor.setState({ draft: { ...edl, captionStyle: { ...style, ...next } } });
  return (
    <div className="min-h-0 flex-1 space-y-4 overflow-y-auto pr-2">
      <div className="flex flex-wrap gap-2" role="group" aria-label="Caption style">
        {(Object.keys(PRESETS) as CaptionStyle["preset"][]).map((id) => (
          <button
            key={id}
            type="button"
            className="tool"
            aria-pressed={style.preset === id}
            onClick={() => change({ preset: id })}
          >
            {PRESETS[id]}
          </button>
        ))}
      </div>
      <Slider
        label="Size"
        min={0.5}
        max={2}
        step={0.05}
        value={style.size}
        show={(v) => `${Math.round(v * 100)}%`}
        onMove={(size) => preview({ size })}
        onDone={(size) => change({ size })}
      />
      <Colour label="Text" value={style.colour} onDone={(colour) => change({ colour })} />
      <Colour label="Stressed" value={style.accent} onDone={(accent) => change({ accent })} />
      <div className="space-y-2">
        {CAPTIONS[style.preset].capitals ? (
          <p className="text-sm text-soft">{PRESETS[style.preset]} is always in capitals.</p>
        ) : (
          <Tick label="Capitals" value={style.uppercase} onChange={(uppercase) => change({ uppercase })} />
        )}
        <Tick label="Hide swear words" value={style.hideRude} onChange={(hideRude) => change({ hideRude })} />
        <Tick
          label="Part of the picture"
          value={style.burnIn}
          onChange={(burnIn) => change({ burnIn })}
        />
        <p className="text-sm text-soft">
          Turn this off to publish without them and add the subtitle file instead.
        </p>
      </div>
      <Names />
    </div>
  );
}

function Names() {
  const [entries, setEntries] = useState<[string, string][] | null>(null);
  const [state, setState] = useState("");
  useEffect(() => {
    api<{ entries: Record<string, string> }>("/dictionary").then(
      (d) => setEntries(Object.entries(d.entries)),
      (e: Error) => setState(e.message),
    );
  }, []);
  const set = (i: number, at: 0 | 1, text: string) =>
    setEntries((all) =>
      all!.map((e, k) => (k === i ? (at ? [e[0], text] : [text, e[1]]) : e)),
    );
  const box = "min-w-0 rounded-md border border-line bg-white px-2 py-1.5 text-sm";
  return (
    <form
      className="border-t border-line pt-3"
      onSubmit={async (e) => {
        e.preventDefault();
        const filled = entries!.filter(([a, b]) => a.trim() && b.trim());
        try {
          const saved = await api<{ entries: Record<string, string> }>(
            "/dictionary",
            { entries: Object.fromEntries(filled) },
            "PUT",
          );
          setEntries(Object.entries(saved.entries));
          setState("Saved. New captions use it.");
        } catch (x) {
          setState((x as Error).message);
        }
      }}
    >
      <h3 className="font-medium">Names and special words</h3>
      <p className="mb-2 text-sm text-soft">How Offcut should write what it hears, in every project.</p>
      {entries?.map(([heard, written], i) => (
        <div key={i} className="mb-2 grid grid-cols-[1fr_1fr_auto] gap-2">
          <input aria-label="Heard as" placeholder="Heard as" className={box} value={heard} maxLength={80} onChange={(e) => set(i, 0, e.target.value)} />
          <input aria-label="Write as" placeholder="Write as" className={box} value={written} maxLength={80} onChange={(e) => set(i, 1, e.target.value)} />
          <button type="button" className="tool" onClick={() => setEntries(entries.filter((_, k) => k !== i))}>
            Remove
          </button>
        </div>
      ))}
      <div className="flex items-center gap-2">
        <button type="button" className="tool" disabled={!entries} onClick={() => setEntries([...entries!, ["", ""]])}>
          Add a word
        </button>
        <button type="submit" className="tool" disabled={!entries}>
          Save words
        </button>
        <span role="status" className="text-sm text-soft">{state}</span>
      </div>
    </form>
  );
}
