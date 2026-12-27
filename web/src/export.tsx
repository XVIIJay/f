"use client";

import { useEffect, useState } from "react";
import { api, megabytes, type EdlView, type Fidelity, type Job } from "./api";
import { SHAPES } from "./edit/framing.ts";
import type { Aspect } from "./edit/model.ts";
import { Choice, Tick, useMenu } from "./fields";
import { saved, useEditor } from "./store";

const CODECS = {
  h264: "H.264, plays everywhere", hevc: "HEVC, smaller", av1: "AV1, smallest and slow to make",
  prores: "ProRes, for further editing",
}; // prettier-ignore
const FORM: Record<string, string> = { h264: "H.264", hevc: "HEVC", av1: "AV1", prores: "ProRes" };
const nameOf = (a: string) => SHAPES.find(([id]) => id === a)?.[1] ?? a;

/** Finished videos in any shape and format, and projects for other editors. */
export function ExportMenu(props: {
  headId: string;
  pending: number;
  working: Job | undefined;
  reload: () => Promise<void>;
}) {
  const { headId, pending, working, reload } = props;
  const own = useEditor((s) => s.edl.aspect) ?? "source";
  const { open, setOpen, box } = useMenu();
  const [view, setView] = useState<EdlView | null>(null);
  const [codec, setCodec] = useState("h264");
  const [shapes, setShapes] = useState<Aspect[] | null>(null);
  const [error, setError] = useState("");
  const wanted = shapes ?? [own];

  useEffect(() => setShapes(null), [own, headId]);
  useEffect(() => {
    let current = true;
    setView(null);
    if (!headId || pending) return;
    api<EdlView>(`/edls/${headId}`).then(
      (v) => current && setView(v),
      (e: Error) => current && setError(e.message),
    );
    return () => {
      current = false;
    };
  }, [headId, pending, working?.id]);

  const start = async (path: string, body: unknown) => {
    setError("");
    await saved();
    try {
      await api(`/edls/${useEditor.getState().headId}/${path}`, body);
      await reload();
    } catch (e) {
      setError((e as Error).message);
    }
  };
  const renders = view?.renders?.filter((r) => r.downloadUrl) ?? [];

  return (
    <div ref={box} className="relative">
      <button type="button" className="btn py-2!" aria-expanded={open} onClick={() => setOpen(!open)}>
        {working ? "Working" : renders.length ? "Download" : "Export"}
      </button>
      {open && (
        <div className="absolute right-0 z-10 mt-2 max-h-[75vh] w-[min(27rem,90vw)] space-y-4 overflow-y-auto rounded-xl border border-line bg-sheet p-4 text-sm shadow-lg">
          <section className="space-y-3">
            <h2 className="font-display text-base font-semibold">Video</h2>
            {renders.length > 0 && (
              <ul className="space-y-2">
                {renders.map((r) => {
                  const bad = r.report?.checks.filter((c) => !c.passed) ?? [];
                  return (
                    <li key={r.id} className="flex items-center justify-between gap-3">
                      <span className="min-w-0">
                        <span className="font-medium">{nameOf(r.aspect)}</span>, {FORM[r.codec]}
                        <span className="block text-soft">
                          {bad.length
                            ? `Check: ${bad.map((c) => `${c.name}, ${c.detail}`).join("; ")}`
                            : `${r.report?.checks.length} checks passed`}
                        </span>
                      </span>
                      <a className="tool shrink-0" href={r.downloadUrl!}>
                        Download {megabytes(r.report?.sizeBytes ?? 0)}
                      </a>
                    </li>
                  );
                })}
              </ul>
            )}
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Shapes">
              {SHAPES.map(([id, name]) => (
                <button
                  key={id}
                  type="button"
                  className="tool px-2! py-1!"
                  aria-pressed={wanted.includes(id)}
                  onClick={() =>
                    setShapes(wanted.includes(id) ? wanted.filter((x) => x !== id) : [...wanted, id])
                  }
                >
                  {name}
                </button>
              ))}
            </div>
            <Choice label="Format" value={codec} options={CODECS} onChange={setCodec} />
            <button
              type="button"
              className="btn py-2!"
              disabled={Boolean(working) || !wanted.length}
              onClick={() => void start("render", { codec, aspects: wanted })}
            >
              Export {wanted.length > 1 ? `${wanted.length} videos` : "video"}
            </button>
          </section>
          <Project view={view} working={working} onStart={(media) => void start("export", { media })} />
          {error && <p role="alert" className="text-off">{error}</p>}
        </div>
      )}
    </div>
  );
}

const WORDS: Record<string, string> = {
  editable: "Editable", approximated: "Approximate", baked: "Finished clip", "left out": "Left out",
}; // prettier-ignore

function Project(props: { view: EdlView | null; working: Job | undefined; onStart: (media: boolean) => void }) {
  const { view, working, onStart } = props;
  const [rows, setRows] = useState<Fidelity[] | null>(null);
  const [media, setMedia] = useState(true);
  const [error, setError] = useState("");
  const id = view?.id;
  useEffect(() => {
    if (!id) return;
    let current = true;
    api<Fidelity[]>(`/edls/${id}/fidelity`).then(
      (r) => current && setRows(r),
      (e: Error) => current && setError(e.message),
    );
    return () => {
      current = false;
    };
  }, [id]);
  const done = view?.exports?.filter((x) => x.downloadUrl) ?? [];
  return (
    <section className="space-y-3 border-t border-line pt-4">
      <h2 className="font-display text-base font-semibold">Premiere Pro, DaVinci Resolve and OTIO</h2>
      <p className="text-soft">One ZIP with a project for each, and every file they need.</p>
      {done.map((x) => (
        <div key={x.id} className="flex items-center justify-between gap-3">
          <span className="min-w-0">
            <span className="font-medium">{x.media ? "With the recording" : "Without the recording"}</span>
            <span className="block text-soft">
              Read back and compared with this edit: {x.report?.checks.length} projects match
            </span>
          </span>
          <a className="tool shrink-0" href={x.downloadUrl!}>
            Download {megabytes(x.report?.sizeBytes ?? 0)}
          </a>
        </div>
      ))}
      {error && <p role="alert" className="text-off">{error}</p>}
      {rows && rows.length > 0 && (
        <table className="w-full text-left">
          <caption className="mb-1 text-left font-medium">What becomes of this edit</caption>
          <thead className="text-soft">
            <tr>
              <th className="py-1 font-normal">Edit</th>
              <th className="py-1 font-normal">Premiere, Resolve</th>
              <th className="py-1 font-normal">OTIO</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.name} className="border-t border-line align-top">
                <td className="py-1 pr-2">
                  {r.name} <span className="text-soft">{r.count}</span>
                  {[r.premiere, r.resolve, r.otio].some((x) => x !== "editable") && (
                    <span className="block text-soft">{r.detail}</span>
                  )}
                </td>
                <td className="py-1 pr-2">
                  {WORDS[r.premiere]}
                  {r.resolve !== r.premiere && `, ${WORDS[r.resolve]}`}
                </td>
                <td className={`py-1 ${r.otio === "left out" ? "text-off" : ""}`}>{WORDS[r.otio]}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <Tick label="Include the recording" value={media} onChange={setMedia} />
      <button type="button" className="btn py-2!" disabled={Boolean(working) || !view} onClick={() => onStart(media)}>
        Export project
      </button>
    </section>
  );
}
