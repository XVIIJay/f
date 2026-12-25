"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  api,
  megabytes,
  type EdlView,
  type Job,
  type Licences,
  type Media,
  type Pacing,
  type Project,
  type Render,
  type Source,
  type Transcript,
} from "./api";
import {
  cutRange,
  isRemoved,
  restoreRange,
  type Span,
} from "./edit/model.ts";
import type { Kind } from "./edit/kinds.ts";
import { compile } from "./edit/plan.ts";
import { AskPanel } from "./ask";
import { EditsPanel } from "./edits";
import { LibraryPanel } from "./library";
import { HistoryPanel, TranscriptPanel } from "./panels";
import { Player } from "./player/player.ts";
import { commit, geometry, redo, removeOps, saved, undo, useEditor } from "./store";
import { CaptionsPanel } from "./style";
import { Timeline } from "./timeline";

const TABS = ["Ask", "Transcript", "Edits", "Captions", "Library", "History"] as const;
const SHORTCUTS = [
  ["Space or K", "Play or pause"],
  ["J / L", "Play backwards / forwards; press L again for double speed"],
  ["← →", "One frame; with Shift, ten"],
  ["↑ ↓", "Previous or next edit"],
  ["I / O", "Mark the start or end of a range; Esc clears it"],
  ["Delete", "Remove the marked range, the selected clip or the open edit"],
  ["R", "Restore the marked range or the selected removed piece"],
  ["S or Ctrl/⌘ K", "Split at the playhead"],
  ["M", "Add or remove a marker"],
  ["Ctrl/⌘ Z", "Undo; with Shift, redo"],
  ["Alt + drag", "Slip a clip; on a clip edge, trim without snapping"],
] as const;

export function Editor(props: {
  project: Project;
  source: Source;
  proxyProgress: number | null;
  reload: () => Promise<void>;
}) {
  const { project, source, proxyProgress, reload } = props;
  const edl = useEditor((s) => s.edl);
  const draft = useEditor((s) => s.draft);
  const { headId, versions, redo: redoList, pending, error, original } = useEditor();
  const rate = useEditor((s) => s.playhead.rate);
  const waiting = useEditor((s) => s.playhead.waiting);
  const shown = draft ?? edl;
  const { tpf, fps, total } = useMemo(() => geometry(edl), [edl]);
  const picking = useEditor((s) => s.picking);
  const openOp = useEditor((s) => s.openOp);

  const canvas = useRef<HTMLCanvasElement>(null);
  const player = useRef<Player | null>(null);
  const [media, setMedia] = useState<Media>({});
  const [transcript, setTranscript] = useState<Transcript | null>(null);
  const [peaks, setPeaks] = useState<Record<number, Uint8Array>>({});
  const [tab, setTab] = useState<(typeof TABS)[number]>("Ask");
  const [problem, setProblem] = useState("");
  const [help, setHelp] = useState(false);

  const tracks = useMemo(
    () =>
      (edl.sources[0]?.outputAudioTracks ?? []).map((index) => {
        const title = source.probe?.audio_tracks.find((t) => t.index === index)?.title;
        return { index, title: title || (index === 0 ? "Audio" : `Audio ${index + 1}`) };
      }),
    [edl.sources, source.probe],
  );
  const trackKey = tracks.map((t) => t.index).join();
  const proxyReady = proxyProgress === null;

  useEffect(() => {
    api<Transcript>(`/sources/${source.id}/transcript`).then(setTranscript, () =>
      setTranscript({ language: "und", words: [], speech: [], speechLevel: -20 }),
    );
  }, [source.id]);

  useEffect(() => {
    let current = true;
    void (async () => {
      const found = await api<Media>(`/sources/${source.id}/media`);
      if (!current) return;
      setMedia(found);
      for (const index of trackKey ? trackKey.split(",").map(Number) : []) {
        const link = found[`peaks${index}`]?.url;
        if (!link) continue;
        const data = new Uint8Array(await (await fetch(link)).arrayBuffer());
        if (current) setPeaks((p) => ({ ...p, [index]: data }));
      }
    })().catch((e: Error) => current && setProblem(e.message));
    return () => {
      current = false;
    };
  }, [source.id, trackKey, proxyReady]);

  // --- preview ------------------------------------------------------------------------------

  useEffect(() => {
    if (!proxyReady) return;
    if (!("VideoDecoder" in window) || !("AudioDecoder" in window)) {
      setProblem("This browser cannot play the preview. Try a current version of Chrome, Edge, Firefox or Safari.");
      return;
    }
    const p = new Player(canvas.current!, total, tpf, fps, async (id) => {
      return (await api<{ url: string }>(`/assets/${encodeURIComponent(id)}/media`)).url;
    });
    p.onProblem = setProblem;
    p.state = {
      frame: useEditor.getState().playhead.frame,
      out: -1,
      rate: 0,
      waiting: false,
    };
    p.onState = (playhead) => useEditor.setState({ playhead });
    p.onError = (e) => setProblem(e.message);
    player.current = p;
    let links: Promise<Media> | null = null;
    const url = async (kind: string, fresh: boolean) => {
      if (!links || fresh) links = api<Media>(`/sources/${source.id}/media`);
      const link = (await links)[kind]?.url;
      if (!link) throw new Error("The preview copy is missing.");
      return link;
    };
    p.load(url, trackKey ? trackKey.split(",").map(Number) : []).catch((e: Error) =>
      setProblem(e.message),
    );
    return () => {
      player.current = null;
      p.close();
    };
  }, [proxyReady, source.id, total, tpf, fps, trackKey]);

  const voice = useMemo(
    () => ({ speech: transcript?.speech ?? [], level: transcript?.speechLevel ?? -20 }),
    [transcript],
  );
  const muted = edl.mutedAudioTracks;
  useEffect(() => {
    const audible = tracks.map((t) => t.index).filter((i) => !(muted ?? []).includes(i));
    player.current?.setEdit(
      compile(shown, original),
      original ? [] : (shown.assets ?? []),
      audible,
      voice,
    );
  }, [shown, original, muted, tracks, voice, proxyReady]);

  // Something opened on the timeline is explained in the list.
  useEffect(() => {
    if (openOp) setTab("Edits");
  }, [openOp]);

  const show = useCallback((frame: number) => {
    if (player.current) player.current.show(frame);
    else useEditor.setState({ playhead: { frame, out: -1, rate: 0, waiting: false } });
  }, []);

  const playAround = useCallback(
    ([a, b]: Span) => {
      useEditor.setState({ selection: { start: a, end: b, kept: false } });
      show(Math.max(0, a - Math.round(1.5 * fps)));
      void player.current?.play(1);
    },
    [show, fps],
  );

  // --- editing ------------------------------------------------------------------------------

  const act = useCallback(
    (name: string) => {
      const s = useEditor.getState();
      const { ops } = s.edl;
      const { frame } = s.playhead;
      const g = geometry(s.edl);
      const marked: Span | null =
        s.range.in !== null || s.range.out !== null
          ? [s.range.in ?? 0, s.range.out ?? g.total]
          : null;
      const chosen: Span | null = marked ?? (s.selection && [s.selection.start, s.selection.end]);
      const clear = { selection: null, range: { in: null, out: null } };
      const opened = ops.find((o) => o.id === s.openOp && o.enabled !== false);
      if (name === "delete" && !chosen && opened) {
        removeOps("Removed an edit", [opened]);
      } else if (name === "delete" && chosen && (marked || s.selection!.kept)) {
        const next = cutRange(ops, ...chosen, g.tpf);
        if (compile({ ...s.edl, ops: next }).length === 0) {
          useEditor.setState({ error: "That would remove the whole video." });
          return;
        }
        commit(marked ? "Removed a range" : "Removed a clip", { ops: next });
        useEditor.setState(clear);
        show(Math.min(chosen[1], g.total - 1));
      } else if (name === "restore" && chosen && (marked || !s.selection!.kept)) {
        commit("Restored footage", { ops: restoreRange(ops, ...chosen, g.tpf) });
        useEditor.setState(clear);
        show(chosen[0]);
      } else if (name === "split" && frame > 0 && !isRemoved(g.removed, frame)) {
        const splits = s.edl.splits ?? [];
        if (!splits.includes(frame * g.tpf))
          commit("Split a clip", { splits: [...splits, frame * g.tpf].sort((a, b) => a - b) });
      } else if (name === "marker") {
        const tick = frame * g.tpf;
        const markers = s.edl.markers ?? [];
        const rest = markers.filter((m) => m.tick !== tick);
        if (rest.length < markers.length) commit("Removed a marker", { markers: rest });
        else
          commit("Added a marker", {
            markers: [...markers, { id: crypto.randomUUID(), tick, label: "" }],
          });
      } else if (name === "in" || name === "out") {
        const range = { ...s.range, [name]: frame };
        if (range.in !== null && range.out !== null && range.in >= range.out)
          range[name === "in" ? "out" : "in"] = null;
        useEditor.setState({ range });
      }
    },
    [show],
  );

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      if (target.closest("input:not([type=checkbox], [type=range]), select, textarea")) return;
      // A slider keeps the keys that move it; everything else still works after using one.
      if (target.closest("[type=range]") && /^(Arrow|Page|Home|End)/.test(e.key)) return;
      const command = e.metaKey || e.ctrlKey;
      const p = player.current;
      const s = useEditor.getState();
      const now = s.playhead;
      const k = e.key.toLowerCase();
      if (command) {
        if (k === "z") (e.shiftKey ? redo : undo)();
        else if (k === "k") act("split");
        else return;
        e.preventDefault();
        return;
      }
      if (e.altKey) return;
      // Space and Enter keep working on a focused button.
      if ((k === " " || k === "enter") && target.closest("button, a, summary")) return;
      const step = (by: number) => {
        // Stepping follows the edit, so it jumps over removed footage.
        if (p) p.showOut((now.out >= 0 ? now.out : p.toOutput(now.frame)) + by);
      };
      const g = geometry(s.edl);
      const edges = [0, ...g.removed.map((r) => r[1]), ...(s.edl.splits ?? []).map((t) => t / g.tpf)]
        .filter((f) => f < g.total)
        .sort((a, b) => a - b);
      if (k === " ") now.rate ? p?.pause() : void p?.play(1);
      else if (k === "k") p?.pause();
      else if (k === "l") void p?.play(now.rate === 1 ? 2 : 1);
      else if (k === "j") void p?.play(now.rate === -1 ? -2 : -1);
      else if (k === "arrowleft") step(e.shiftKey ? -10 : -1);
      else if (k === "arrowright") step(e.shiftKey ? 10 : 1);
      else if (k === "arrowup") show(edges.filter((f) => f < now.frame).at(-1) ?? 0);
      else if (k === "arrowdown") show(edges.find((f) => f > now.frame) ?? g.total - 1);
      else if (k === "home") show(edges.find((f) => !isRemoved(g.removed, f)) ?? 0);
      else if (k === "end") show(g.total - 1);
      else if (k === "i") act("in");
      else if (k === "o") act("out");
      else if (k === "delete" || k === "backspace") act("delete");
      else if (k === "r") act("restore");
      else if (k === "s") act("split");
      else if (k === "m") act("marker");
      else if (k === "escape")
        useEditor.setState({
          selection: null,
          openOp: null,
          picking: null,
          range: { in: null, out: null },
        });
      else return;
      e.preventDefault();
    };
    // A button clicked with a pointer gives up focus, so Space plays instead of pressing it again.
    const click = (e: MouseEvent) => {
      if (e.detail) (e.target as HTMLElement).closest("button")?.blur();
    };
    window.addEventListener("keydown", key);
    window.addEventListener("click", click);
    return () => {
      window.removeEventListener("keydown", key);
      window.removeEventListener("click", click);
    };
  }, [act, show]);

  // --- jobs ---------------------------------------------------------------------------------

  const working = project.jobs.find((j) => j.status === "running" && (j.kind === "edit" || j.kind === "render"));
  const recut = async (pacing: Pacing) => {
    await saved();
    try {
      await api(`/projects/${project.id}/edits`, { sourceId: source.id, pacing });
      await reload();
    } catch (e) {
      setProblem((e as Error).message);
    }
  };

  /** Ask for a different version of one edit, with a second of room on each side. */
  const regenerate = async ([a, b]: Span, kind: Kind) => {
    await saved();
    const room = Math.round(fps);
    const ranges = [
      { startTick: Math.max(0, a - room) * tpf, endTick: Math.min(total, b + room) * tpf },
    ];
    try {
      await api(`/projects/${project.id}/plan`, {
        sourceId: source.id,
        request:
          kind.id === "cut" ? "Cut this part differently" : `Do the ${kind.name.toLowerCase()} here differently`,
        mode: kind.mode,
        target: { kind: "ranges", ranges },
        avoid: true,
      });
      setTab("Ask");
      await reload();
    } catch (e) {
      setProblem((e as Error).message);
    }
  };

  const canUndo = Boolean(versions.find((v) => v.id === headId)?.parentId);
  const message = problem || error;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
        <h1 className="font-display text-2xl font-bold tracking-tight break-words">
          {project.name}
        </h1>
        <span className="text-sm text-soft" aria-live="polite">
          {pending ? "Saving" : "All changes saved"}
        </span>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <button type="button" className="tool" disabled={!canUndo} onClick={undo}>
            Undo
          </button>
          <button type="button" className="tool" disabled={!redoList.length} onClick={redo}>
            Redo
          </button>
          <button type="button" className="tool" onClick={() => setHelp(!help)} aria-expanded={help}>
            Shortcuts
          </button>
          <Files headId={headId} pending={pending} />
          <Export headId={headId} pending={pending} working={working} reload={reload} />
        </div>
      </div>
      {help && (
        <dl className="grid gap-x-8 gap-y-1 rounded-xl bg-sheet p-4 text-sm sm:grid-cols-2">
          {SHORTCUTS.map(([keys, what]) => (
            <div key={keys} className="flex gap-3">
              <dt className="w-32 shrink-0 font-medium">{keys}</dt>
              <dd className="text-soft">{what}</dd>
            </div>
          ))}
        </dl>
      )}
      {message && (
        <p role="alert" className="flex justify-between gap-4 rounded-xl bg-sheet p-4 text-off">
          {message}
          <button
            type="button"
            className="tool shrink-0"
            onClick={() => {
              setProblem("");
              useEditor.setState({ error: "" });
            }}
          >
            Dismiss
          </button>
        </p>
      )}

      <div className="grid gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(20rem,2fr)]">
        <section aria-label="Preview">
          <div className="relative flex aspect-video max-h-[56vh] w-full items-center justify-center overflow-hidden rounded-xl bg-ink">
            <canvas
              ref={canvas}
              className={`max-h-full max-w-full ${picking ? "cursor-crosshair" : ""}`}
              onClick={(e) => {
                const box = e.currentTarget.getBoundingClientRect();
                const share = (v: number) => Math.round(Math.min(Math.max(v, 0), 1) * 1e4) / 1e4;
                picking?.(
                  share((e.clientX - box.left) / box.width),
                  share((e.clientY - box.top) / box.height),
                );
              }}
            />
            {proxyProgress !== null && (
              <p className="absolute max-w-xs text-center text-white">
                The preview copy is {Math.floor(proxyProgress * 100)}% ready. You can already edit
                with the transcript.
              </p>
            )}
            {waiting && <p className="absolute right-3 bottom-3 text-sm text-white">Loading</p>}
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <button
              type="button"
              className="btn w-24 py-2!"
              disabled={!proxyReady}
              onClick={() => (rate ? player.current?.pause() : void player.current?.play(1))}
            >
              {rate ? "Pause" : "Play"}
            </button>
            <div className="flex" role="group" aria-label="Which version to watch">
              {[false, true].map((o) => (
                <button
                  key={String(o)}
                  type="button"
                  className="tool first:rounded-r-none last:rounded-l-none"
                  aria-pressed={original === o}
                  onClick={() => useEditor.setState({ original: o })}
                >
                  {o ? "Original" : "Edited"}
                </button>
              ))}
            </div>
            <span className="mx-1 h-6 w-px bg-line" />
            <button type="button" className="tool" onClick={() => act("split")}>Split</button>
            <button type="button" className="tool" onClick={() => act("delete")}>Remove</button>
            <button type="button" className="tool" onClick={() => act("restore")}>Restore</button>
            <button type="button" className="tool" onClick={() => act("marker")}>Marker</button>
          </div>
        </section>

        <section className="flex h-[28rem] flex-col rounded-xl bg-sheet p-4 lg:h-0 lg:min-h-full">
          <div role="tablist" aria-label="Editing panels" className="mb-3 flex overflow-x-auto border-b border-line">
            {TABS.map((t) => (
              <button
                key={t}
                type="button"
                role="tab"
                aria-selected={tab === t}
                onClick={() => setTab(t)}
                className="-mb-px cursor-pointer border-b-2 border-transparent px-2.5 py-2 text-soft aria-selected:border-keep aria-selected:font-medium aria-selected:text-ink"
              >
                {t}
              </button>
            ))}
          </div>
          <div role="tabpanel" className="flex min-h-0 flex-1 flex-col">
            {/* Stays mounted, so a half-written request survives a look at another tab. */}
            <div className={tab === "Ask" ? "flex min-h-0 flex-1 flex-col" : "hidden"}>
              <AskPanel project={project} source={source} reload={reload} onShow={show} />
            </div>
            {tab === "Transcript" && (
              <TranscriptPanel transcript={transcript} peaks={peaks[0] ?? null} onShow={show} />
            )}
            {tab === "Edits" && (
              <EditsPanel
                sourceId={source.id}
                onShow={show}
                onLibrary={() => setTab("Library")}
                onPlayAround={playAround}
                onRecut={recut}
                onRegenerate={regenerate}
                busy={Boolean(working)}
              />
            )}
            {tab === "Captions" && <CaptionsPanel />}
            {tab === "Library" && <LibraryPanel />}
            {tab === "History" && <HistoryPanel />}
          </div>
        </section>
      </div>

      <Timeline media={media} peaks={peaks} tracks={tracks} onShow={show} />
    </div>
  );
}

/** Export the open version, or download it if that has been done. */
function Export(props: {
  headId: string;
  pending: number;
  working: Job | undefined;
  reload: () => Promise<void>;
}) {
  const { headId, pending, working, reload } = props;
  const [render, setRender] = useState<Render | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let current = true;
    setRender(null);
    setError("");
    if (!headId) return;
    api<EdlView>(`/edls/${headId}`).then(
      (v) => current && setRender(v.renders?.find((r) => r.status === "succeeded") ?? null),
      () => undefined,
    );
    return () => {
      current = false;
    };
  }, [headId, working?.id]);

  if (render?.downloadUrl && !pending) {
    const bad = render.report?.checks.filter((c) => !c.passed) ?? [];
    return (
      <>
        <span className="text-sm text-soft">
          {bad.length
            ? `Check: ${bad.map((c) => `${c.name}, ${c.detail}`).join("; ")}`
            : `${render.report?.checks.length} checks passed`}
        </span>
        <a className="btn py-2!" href={render.downloadUrl}>
          Download MP4 ({megabytes(render.report?.sizeBytes ?? 0)})
        </a>
      </>
    );
  }
  return (
    <>
      {error && <span role="alert" className="text-sm text-off">{error}</span>}
      <button
        type="button"
        className="btn py-2!"
        disabled={Boolean(working)}
        onClick={async () => {
          setError("");
          await saved();
          try {
            await api(`/edls/${useEditor.getState().headId}/render`, {});
            await reload();
          } catch (e) {
            setError((e as Error).message);
          }
        }}
      >
        {working ? "Working" : "Export MP4"}
      </button>
    </>
  );
}

/** Subtitle files and the credits that music and sounds need. */
function Files({ headId, pending }: { headId: string; pending: number }) {
  const [open, setOpen] = useState(false);
  const [credits, setCredits] = useState<Licences | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    if (!open || pending) return;
    let current = true;
    api<Licences>(`/edls/${headId}/licences`).then(
      (d) => current && setCredits(d),
      (e: Error) => current && setError(e.message),
    );
    return () => {
      current = false;
    };
  }, [open, headId, pending]);
  return (
    <div className="relative">
      <button type="button" className="tool" aria-expanded={open} onClick={() => setOpen(!open)}>
        Subtitles and credits
      </button>
      {open && (
        <div className="absolute right-0 z-10 mt-2 w-80 space-y-3 rounded-xl border border-line bg-sheet p-4 text-sm shadow-lg">
          <p className="flex flex-wrap gap-2">
            {["srt", "vtt", "txt"].map((form) => (
              <a key={form} className="tool" href={`/api/edls/${headId}/captions.${form}`} download>
                Captions .{form}
              </a>
            ))}
          </p>
          {error && <p role="alert" className="text-off">{error}</p>}
          {credits && !credits.items.length && !credits.missing.length && (
            <p className="text-soft">Nothing in this edit was made by somebody else.</p>
          )}
          {credits && credits.items.length > 0 && (
            <ul className="max-h-48 space-y-1.5 overflow-y-auto">
              {credits.items.map((i) => (
                <li key={i.id}>
                  <span className="font-medium">{i.asset.name}</span>
                  <span className="block text-soft">
                    {i.author}, {i.licence}
                  </span>
                </li>
              ))}
            </ul>
          )}
          {credits?.missing.length ? (
            <p className="text-off">No longer in the library: {credits.missing.join(", ")}</p>
          ) : null}
          {credits?.credits && (
            <>
              <p>Put this text in your video description:</p>
              <textarea
                readOnly
                aria-label="Credits"
                rows={5}
                value={credits.credits}
                onFocus={(e) => e.currentTarget.select()}
                className="w-full rounded-md border border-line bg-white p-2"
              />
            </>
          )}
        </div>
      )}
    </div>
  );
}
