"use client";

import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api, clock, type Alternative, type Comparison, type Pacing, type Transcript } from "./api";
import { cutRange, restoreRange, TICKS, type EditOp, type Span } from "./edit/model.ts";
import { spanOfWords, wordRemoved, type Word } from "./edit/words.ts";
import { commit, geometry, openVersion, saved, startBranch, useEditor } from "./store";

// --- transcript -----------------------------------------------------------------------------

const Paragraph = memo(function Paragraph(props: {
  words: Word[];
  first: number;
  removed: boolean[];
  onSeek: (word: Word) => void;
}) {
  return (
    <p className="mb-4 leading-relaxed">
      {props.words.map((w, i) => (
        <span key={i}>
          <span
            data-word={props.first + i}
            onClick={() => window.getSelection()?.isCollapsed !== false && props.onSeek(w)}
            className={`cursor-text rounded-sm data-now:bg-keep data-now:text-white ${props.removed[i] ? "text-off/80 line-through" : ""}`}
          >
            {w.text}
          </span>{" "}
        </span>
      ))}
    </p>
  );
}, (a, b) =>
  a.words === b.words &&
  a.onSeek === b.onSeek &&
  a.removed.length === b.removed.length &&
  a.removed.every((r, i) => r === b.removed[i]));

export function TranscriptPanel(props: {
  transcript: Transcript | null;
  peaks: Uint8Array | null;
  onShow: (frame: number) => void;
}) {
  const { transcript, peaks, onShow } = props;
  const edl = useEditor((s) => s.edl);
  const frame = useEditor((s) => s.playhead.frame);
  const { removed, fps, total, tpf } = useMemo(() => geometry(edl), [edl]);
  const root = useRef<HTMLDivElement>(null);
  const [picked, setPicked] = useState<[number, number] | null>(null);
  const words = useMemo(() => transcript?.words ?? [], [transcript]);

  const paragraphs = useMemo(() => {
    const out: { first: number; words: Word[] }[] = [];
    words.forEach((w, i) => {
      const last = out[out.length - 1];
      const previous = words[i - 1];
      // Break after a sentence once a paragraph is long enough.
      if (!last || (last.words.length > 50 && /[.?!]$/.test(previous!.text)))
        out.push({ first: i, words: [w] });
      else last.words.push(w);
    });
    return out;
  }, [words]);

  useEffect(() => {
    const read = () => {
      const s = window.getSelection();
      if (!s || s.isCollapsed || !root.current?.contains(s.anchorNode)) {
        setPicked(null);
        return;
      }
      const range = s.getRangeAt(0);
      const hit = [...root.current.querySelectorAll<HTMLElement>("[data-word]")].filter((el) => {
        if (!range.intersectsNode(el)) return false;
        // A selection that merely touches the edge of a word does not include it.
        const own = document.createRange();
        own.selectNodeContents(el);
        return (
          range.compareBoundaryPoints(Range.START_TO_END, own) > 0 &&
          range.compareBoundaryPoints(Range.END_TO_START, own) < 0
        );
      });
      setPicked(
        hit.length ? [Number(hit[0]!.dataset.word), Number(hit.at(-1)!.dataset.word)] : null,
      );
    };
    document.addEventListener("selectionchange", read);
    return () => document.removeEventListener("selectionchange", read);
  }, []);

  // Mark the spoken word directly: rendering thousands of words 60 times a second is too slow.
  useEffect(() => {
    const t = frame / fps;
    let lo = 0;
    let hi = words.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (words[mid]!.start <= t) lo = mid + 1;
      else hi = mid;
    }
    const el = root.current?.querySelector<HTMLElement>(`[data-word="${lo - 1}"]`);
    if (!el || t > words[lo - 1]!.end + 0.3) return;
    el.dataset.now = "";
    if (useEditor.getState().playhead.rate) {
      const list = root.current!;
      const at = el.getBoundingClientRect().top - list.getBoundingClientRect().top;
      if (at < 0 || at > list.clientHeight - 40) list.scrollTop += at - 60;
    }
    return () => void delete el.dataset.now;
  }, [frame, fps, words]);

  const apply = useCallback(
    (cutting: boolean) => {
      if (!picked) return;
      const [a, b] = spanOfWords(words, picked[0], picked[1], fps, total, peaks);
      const text = words
        .slice(picked[0], picked[1] + 1)
        .map((w) => w.text)
        .join(" ");
      const label = `${cutting ? "Cut" : "Restored"} “${text.length > 60 ? `${text.slice(0, 57)}...` : text}”`;
      commit(label, { ops: (cutting ? cutRange : restoreRange)(edl.ops, a, b, tpf) });
      window.getSelection()?.removeAllRanges();
      onShow(a);
    },
    [picked, words, fps, total, peaks, edl.ops, tpf, onShow],
  );

  useEffect(() => {
    if (!picked) return;
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Delete" && e.key !== "Backspace") return;
      e.preventDefault();
      e.stopImmediatePropagation(); // the editor would delete the selected clip instead
      apply(true);
    };
    window.addEventListener("keydown", key, true);
    return () => window.removeEventListener("keydown", key, true);
  }, [picked, apply]);

  const seek = useCallback((w: Word) => onShow(Math.round(w.start * fps)), [onShow, fps]);

  if (!transcript) return <p className="text-soft">Loading the transcript</p>;
  if (!words.length) return <p className="text-soft">No speech was found in this video.</p>;
  const chosen = picked ? words.slice(picked[0], picked[1] + 1) : [];
  return (
    <>
      <div className="mb-3 flex min-h-9 items-center gap-2">
        {picked ? (
          <>
            <button
              type="button"
              className="tool"
              disabled={chosen.every((w) => wordRemoved(w, removed, fps))}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => apply(true)}
            >
              Cut {chosen.length === 1 ? "word" : `${chosen.length} words`}
            </button>
            <button
              type="button"
              className="tool"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => apply(false)}
            >
              Restore
            </button>
          </>
        ) : (
          <p className="text-sm text-soft">Select words, then press Delete to cut the footage.</p>
        )}
      </div>
      <div ref={root} className="min-h-0 flex-1 overflow-y-auto pr-2">
        {paragraphs.map((p) => (
          <Paragraph
            key={p.first}
            words={p.words}
            first={p.first}
            removed={p.words.map((w) => wordRemoved(w, removed, fps))}
            onSeek={seek}
          />
        ))}
      </div>
    </>
  );
}

// --- cuts -----------------------------------------------------------------------------------

export function CutsPanel(props: {
  onPlayAround: (span: Span) => void;
  onRecut: (pacing: Pacing) => Promise<void>;
  onRegenerate: (span: Span) => Promise<void>;
  busy: boolean;
}) {
  const edl = useEditor((s) => s.edl);
  const selection = useEditor((s) => s.selection);
  const { tpf, fps } = useMemo(() => geometry(edl), [edl]);
  const [pacing, setPacing] = useState<Pacing>("natural");
  const [open, setOpen] = useState<string | null>(null);
  const cuts = edl.ops
    .filter((o) => o.type === "cut" && !(o.createdBy === "user" && o.enabled === false))
    .sort((a, b) => a.startTick - b.startTick);
  const active = cuts.filter((o) => o.enabled !== false);

  const flip = (o: EditOp) => {
    const [a, b] = [o.startTick / tpf, o.endTick / tpf];
    const on = o.enabled !== false;
    commit(`${on ? "Kept" : "Cut"} the footage at ${clock(a / fps)}`, {
      ops: (on ? restoreRange : cutRange)(edl.ops, a, b, tpf),
    });
  };

  return (
    <>
      <form
        className="mb-3 flex flex-wrap items-center gap-2 text-sm"
        onSubmit={(e) => {
          e.preventDefault();
          void props.onRecut(pacing);
        }}
      >
        <label className="flex items-center gap-2">
          Pace
          <select
            value={pacing}
            onChange={(e) => setPacing(e.target.value as Pacing)}
            className="rounded-md border border-line bg-white px-2 py-1.5"
          >
            <option value="relaxed">Relaxed, over 1.2 s</option>
            <option value="natural">Natural, over 0.7 s</option>
            <option value="fast">Fast, over 0.4 s</option>
          </select>
        </label>
        <button type="submit" className="tool" disabled={props.busy}>
          Find silence again
        </button>
        <button
          type="button"
          className="tool"
          disabled={!active.length}
          onClick={() =>
            commit("Restored everything", {
              ops: restoreRange(edl.ops, 0, edl.sources[0]!.durationFrames, tpf),
            })
          }
        >
          Restore all
        </button>
        <span className="basis-full text-soft">
          {active.length} {active.length === 1 ? "cut" : "cuts"}. Finding silence again keeps every
          change you made.
        </span>
      </form>
      <ol className="min-h-0 flex-1 divide-y divide-line overflow-y-auto border-t border-line">
        {cuts.map((o) => {
          const span: Span = [o.startTick / tpf, o.endTick / tpf];
          const on = o.enabled !== false;
          return (
            <li
              key={o.id}
              aria-current={selection?.start === span[0] && !selection.kept}
              className="py-1.5 pr-2 pl-1 aria-current:bg-bench"
            >
              <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => props.onPlayAround(span)}
                title="Play around this cut"
                className="grid flex-1 cursor-pointer grid-cols-[3.5rem_1fr] text-left"
              >
                <span className="font-medium">{clock(span[0] / fps)}</span>
                <span className={on ? "" : "text-soft line-through"}>
                  {o.reason}
                  {o.createdBy === "user" && `, ${((span[1] - span[0]) / fps).toFixed(1)} s`}
                </span>
              </button>
              {o.locked && o.createdBy === "ai" && (
                <span className="text-xs text-soft" title="Finding silence again will not change it">
                  Locked
                </span>
              )}
              <button type="button" className="tool" onClick={() => flip(o)}>
                {on ? "Keep footage" : "Cut again"}
              </button>
              <button
                type="button"
                className="tool"
                aria-expanded={open === o.id}
                onClick={() => setOpen(open === o.id ? null : o.id)}
              >
                Options
              </button>
              </div>
              {open === o.id && (
                <Options op={o} onRegenerate={() => void props.onRegenerate(span)} />
              )}
            </li>
          );
        })}
      </ol>
    </>
  );
}

/** Other ways to make this edit. Choosing one is an ordinary change: it can be undone. */
export function Options({ op, onRegenerate }: { op: EditOp; onRegenerate: () => void }) {
  const [found, setFound] = useState<Alternative[] | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let current = true;
    void (async () => {
      await saved();
      const path = `/edls/${useEditor.getState().headId}/ops/${encodeURIComponent(op.id)}`;
      const list = await api<Alternative[]>(`${path}/alternatives`);
      if (current) setFound(list);
    })().catch((e: Error) => current && setError(e.message));
    return () => {
      current = false;
    };
  }, [op]);

  const use = (a: Alternative) => {
    const { edl } = useEditor.getState();
    const changed = new Map(a.ops.map((c) => [c.id, c]));
    const rest = edl.ops.filter((o) => !changed.has(o.id));
    const added = a.ops.flatMap((c) => (c.action === "put" ? [c.op] : []));
    commit(`${a.name} at ${clock(op.startTick / TICKS)}`, { ops: [...rest, ...added] });
  };

  const others = found?.filter((a) => a.name !== "Keep it"); // that button is always there
  if (error) return <p role="alert" className="py-2 text-sm text-off">{error}</p>;
  return (
    <ul className={`space-y-2 py-2 text-sm ${op.type === "cut" ? "pl-14" : ""}`}>
      {!found && <li className="text-soft">Looking for other ways</li>}
      {others?.length === 0 && <li className="text-soft">There is no other good way to do this.</li>}
      {others?.map((a, i) => (
          <li key={i} className="flex items-center gap-3">
            <button type="button" className="tool shrink-0" onClick={() => use(a)}>
              {a.name}
            </button>
            <span className="text-soft">
              {a.detail}
              {Math.abs(a.seconds) >= 0.05 &&
                ` ${a.seconds > 0 ? "+" : "−"}${Math.abs(a.seconds).toFixed(1)} s`}
            </span>
          </li>
        ))}
      <li className="flex items-center gap-3">
        <button type="button" className="tool shrink-0" onClick={onRegenerate}>
          Regenerate
        </button>
        <span className="text-soft">Plans this part again and shows you the plan first.</span>
      </li>
    </ul>
  );
}

// --- history --------------------------------------------------------------------------------

export function HistoryPanel() {
  const { versions, headId } = useEditor();
  const [comparison, setComparison] = useState<{ id: string; data: Comparison } | null>(null);
  const [error, setError] = useState("");
  const [branching, setBranching] = useState<string | null>(null);
  const [name, setName] = useState("");
  const several = new Set(versions.map((v) => v.branch)).size > 1;

  async function compare(id: string) {
    setError("");
    try {
      setComparison({ id, data: await api<Comparison>(`/edls/${id}/compare/${headId}`) });
    } catch (e) {
      setError((e as Error).message);
    }
  }

  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      {error && <p role="alert" className="mb-2 text-off">{error}</p>}
      <ol className="divide-y divide-line">
        {[...versions].reverse().map((v) => {
          const parent = versions.find((p) => p.id === v.parentId);
          const skipped = parent && parent.version !== v.version - 1;
          return (
            <li key={v.id} aria-current={v.id === headId} className="py-2.5 pr-2 pl-3 aria-current:bg-bench">
              <p className="font-medium break-words">
                {v.version}. {v.label}
              </p>
              <p className="text-sm text-soft">
                {v.author === "ai" ? "Offcut" : "You"},{" "}
                {new Date(v.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                {several && `, ${v.branch}`}
                {skipped && `, from version ${parent.version}`}
                {v.rendered && ", exported"}
              </p>
              {v.id === headId ? (
                <p className="mt-1 text-sm font-medium text-keep">Open now</p>
              ) : (
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  <button type="button" className="tool" onClick={() => openVersion(v.id)}>
                    Open
                  </button>
                  <button type="button" className="tool" onClick={() => void compare(v.id)}>
                    Compare
                  </button>
                </div>
              )}
              {branching === v.id ? (
                <form
                  className="mt-1.5 flex gap-1.5"
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (name.trim()) startBranch(v.id, name.trim());
                    setBranching(null);
                    setName("");
                  }}
                >
                  <input
                    autoFocus
                    aria-label="Branch name"
                    placeholder="Branch name"
                    maxLength={60}
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    className="min-w-0 rounded-md border border-line bg-white px-2 py-1 text-sm"
                  />
                  <button type="submit" className="tool">Create</button>
                </form>
              ) : (
                <button type="button" className="tool mt-1.5" onClick={() => setBranching(v.id)}>
                  New branch from here
                </button>
              )}
              {comparison?.id === v.id && v.id !== headId && (
                <p className="mt-2 text-sm">
                  Since this version: {comparison.data.added.length} added,{" "}
                  {comparison.data.changed.length} changed, {comparison.data.removed.length} deleted.
                  Length {clock(comparison.data.secondsBefore)} to{" "}
                  {clock(comparison.data.secondsAfter)}.
                </p>
              )}
            </li>
          );
        })}
      </ol>
    </div>
  );
}
